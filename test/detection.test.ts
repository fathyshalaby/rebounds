import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../src/app.js";
import type { Sql } from "../src/db.js";
import { purgeExpired } from "../src/store.js";
import { TEST_DATABASE_URL, testConfig, testDb } from "./support.js";

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const BERLIN = { tz: "Europe/Berlin", lang: "de-DE", screen: "1920x1080" };
const PARIS = { tz: "Europe/Paris", lang: "fr-FR", screen: "1440x900" };

type Seen = { ip?: string; setup?: typeof BERLIN; email?: string };
type Group = { id: string; accounts: number; confidence: number; members: Array<{ accountId: string; reasons: string[] }> };

describe.skipIf(!TEST_DATABASE_URL)("smarter detection", () => {
  const config = testConfig();
  let db: Awaited<ReturnType<typeof testDb>>;
  let sql: Sql;
  let app: ReturnType<typeof createApp>;
  const admin = { Authorization: `Basic ${Buffer.from(`admin:${config.adminPassword}`).toString("base64")}` };
  const server = { Authorization: `Bearer ${config.serverKey}`, "Content-Type": "application/json" };

  const signup = (account_id: string, device: string, seen: Seen = {}) =>
    app.request("/api/public/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": CHROME, ...(seen.ip ? { "X-Forwarded-For": seen.ip } : {}) },
      body: JSON.stringify({ key: config.publicKey, account_id, device, ...(seen.email ? { email: seen.email } : {}), ...(seen.setup ? { setup: seen.setup } : {}) }),
    });
  const groups = async () => {
    const res = await app.request("/api/groups", { headers: server });
    return ((await res.json()) as { groups: Group[] }).groups;
  };
  const accountsIn = (g: Group | undefined) => (g?.members ?? []).map((m) => m.accountId).sort();
  const age = (accountId: string, days: number) =>
    sql`update signups set created_at = now() - make_interval(days => ${days}), last_seen_at = now() - make_interval(days => ${days})
        where account_id = ${accountId}`;

  beforeAll(async () => {
    db = await testDb("detection");
    sql = db.sql;
    app = createApp(sql, config);
  });
  beforeEach(async () => {
    await sql`truncate signups, groups cascade`;
  });
  afterAll(async () => {
    await db?.drop();
  });

  it("links a new browser and address from the same network neighbourhood with the same browser setup", async () => {
    await signup("a1", "browser-1", { ip: "81.2.69.10", setup: BERLIN, email: "lena@gmail.com" });
    await signup("a2", "browser-2", { ip: "81.2.69.77", setup: BERLIN, email: "l.h.writes@outlook.com" });
    const [g] = await groups();
    expect(accountsIn(g)).toEqual(["a1", "a2"]);
    expect(g!.members[0]!.reasons).toEqual(["same network and setup"]);
    expect(g!.confidence).toBeCloseTo(0.6);
  });

  it("does not link by network when the browser setup differs", async () => {
    await signup("a1", "browser-1", { ip: "81.2.69.10", setup: BERLIN, email: "lena@gmail.com" });
    await signup("a2", "browser-2", { ip: "81.2.69.77", setup: PARIS, email: "other@gmail.com" });
    expect(await groups()).toHaveLength(0);
  });

  it("ignores a busy network: ten or more sign-ups in 30 days", async () => {
    for (let i = 0; i < 10; i++) await signup(`x${i}`, `crowd-${i}`, { ip: `81.2.69.${i + 1}`, setup: { ...PARIS, screen: `${1000 + i}x700` } });
    await signup("a1", "browser-1", { ip: "81.2.69.50", setup: BERLIN });
    await signup("a2", "browser-2", { ip: "81.2.69.51", setup: BERLIN });
    expect(await groups()).toHaveLength(0);
  });

  it("never links colleagues on the same company domain by network", async () => {
    await signup("a1", "browser-1", { ip: "81.2.69.10", setup: BERLIN, email: "anna@northpixel.com" });
    await signup("a2", "browser-2", { ip: "81.2.69.11", setup: BERLIN, email: "ben@northpixel.com" });
    expect(await groups()).toHaveLength(0);
    await signup("a3", "browser-3", { ip: "81.2.69.12", setup: BERLIN, email: "anna@gmail.com" });
    expect(accountsIn((await groups())[0])).toEqual(["a2", "a3"]);
  });

  it("never links colleagues through a third, personal address on the same network", async () => {
    await signup("a1", "browser-1", { ip: "81.2.69.10", setup: BERLIN, email: "anna@northpixel.com" });
    await signup("a2", "browser-2", { ip: "81.2.69.11", setup: BERLIN, email: "carl.home@gmail.com" });
    await signup("a3", "browser-3", { ip: "81.2.69.12", setup: BERLIN, email: "ben@northpixel.com" });
    const found = await groups();
    expect(found).toHaveLength(1);
    expect(accountsIn(found[0])).toEqual(["a1", "a2"]);
  });

  it("links throwaway addresses from one network even when the setup differs", async () => {
    await signup("a1", "browser-1", { ip: "81.2.69.10", setup: BERLIN, email: "q1@mailinator.com" });
    await signup("a2", "browser-2", { ip: "81.2.69.11", setup: PARIS, email: "q2@yopmail.com" });
    const [g] = await groups();
    expect(accountsIn(g)).toEqual(["a1", "a2"]);
    expect(g!.members.every((m) => m.reasons.includes("throwaway email"))).toBe(true);
  });

  it("forgets a network link after 60 days", async () => {
    await signup("a1", "browser-1", { ip: "81.2.69.10", setup: BERLIN });
    await age("a1", 61);
    await signup("a2", "browser-2", { ip: "81.2.69.11", setup: BERLIN });
    expect(await groups()).toHaveLength(0);
  });

  it("splits two people on one computer once both keep using their accounts", async () => {
    await signup("a1", "family-pc", { email: "anna.berg@gmail.com" });
    await signup("a2", "family-pc", { email: "leo.berg@gmail.com" });
    expect(await groups()).toHaveLength(1);
    await age("a1", 20);
    await age("a2", 10);
    // The older account is used again more than a week after the newer one appeared.
    await signup("a1", "family-pc", { email: "anna.berg@gmail.com" });
    expect(await groups()).toHaveLength(0);
    const [row] = await sql`select kept_apart from signups where account_id = 'a2'`;
    expect(row?.kept_apart).toBe("in_use_together");
  });

  it("keeps accounts that share a mailbox together even when both are in use", async () => {
    await signup("a1", "pc", { email: "maya@gmail.com" });
    await signup("a2", "pc", { email: "m.aya+2@gmail.com" });
    await age("a1", 20);
    await age("a2", 10);
    await signup("a1", "pc", { email: "maya@gmail.com" });
    expect(accountsIn((await groups())[0])).toEqual(["a1", "a2"]);
  });

  it("lets the owner keep an account apart for good, even from its own mailbox", async () => {
    await signup("a1", "pc", { email: "sam@gmail.com" });
    await signup("a2", "pc", { email: "samwise@gmail.com" });
    await signup("a3", "pc", { email: "sam.wise@gmail.com" });
    const [g] = await groups();
    const [target] = await sql`select id from signups where account_id = 'a3'`;
    const res = await app.request(`/admin/signups/${target!.id}/apart`, {
      method: "POST",
      headers: { ...admin, Origin: "http://localhost", "Content-Type": "application/x-www-form-urlencoded" },
      body: `back=${g!.id}`,
    });
    expect(res.status).toBe(303);
    expect(accountsIn((await groups())[0])).toEqual(["a1", "a2"]);
    await signup("a4", "laptop", { email: "samwise+new@gmail.com" });
    const after = await groups();
    expect(after).toHaveLength(1);
    expect(accountsIn(after[0])).toEqual(["a1", "a2", "a4"]);
  });

  it("deletes one person's data on request and rebuilds the group without them", async () => {
    await signup("a1", "pc-1", { email: "one@gmail.com" });
    await signup("a2", "pc-1", { email: "two@gmail.com" });
    await signup("a3", "pc-2", { email: "two@gmail.com" });
    expect(accountsIn((await groups())[0])).toEqual(["a1", "a2", "a3"]);
    const res = await app.request("/api/public/forget", { method: "POST", headers: server, body: JSON.stringify({ account_id: "a2" }) });
    expect(await res.json()).toEqual({ ok: true, removed: 1 });
    // a1 and a3 were only connected through a2.
    expect(await groups()).toHaveLength(0);
    expect((await sql`select count(*)::int as n from signups`)[0]?.n).toBe(2);
    const wrongKey = await app.request("/api/public/forget", { method: "POST", headers: { ...server, Authorization: `Bearer ${config.publicKey}` }, body: JSON.stringify({ account_id: "a1" }) });
    expect(wrongKey.status).toBe(401);
  });

  it("removes sign-ups past the retention period and wipes network clues after 30 days", async () => {
    await signup("old1", "pc-1", { ip: "81.2.69.10", setup: BERLIN });
    await signup("old2", "pc-1");
    await signup("recent", "pc-2", { ip: "81.2.69.11", setup: BERLIN });
    await age("old1", 500);
    await age("old2", 500);
    await age("recent", 40);
    expect(await purgeExpired(sql, 13)).toBe(2);
    expect(await groups()).toHaveLength(0);
    const rows = await sql`select account_id, network_hash, setup_hash from signups`;
    expect(rows).toEqual([{ account_id: "recent", network_hash: null, setup_hash: null }]);
  });

  it("cleans up any number of expired sign-ups at once, and still wipes network clues", async () => {
    await sql`
      insert into signups (account_id, device_hash, network_hash, created_at, last_seen_at)
      select 'old-' || i, 'device-' || i, 'net', now() - interval '500 days', now() - interval '500 days'
      from generate_series(1, 70000) i`;
    await sql`insert into signups (account_id, device_hash, network_hash, created_at) values ('kept', 'd', 'net', now() - interval '40 days')`;
    expect(await purgeExpired(sql, 13)).toBe(70000);
    expect(await sql`select account_id, network_hash from signups`).toEqual([{ account_id: "kept", network_hash: null }]);
  }, 60_000);

  it("stores the network and setup only scrambled, and only when told to trust the proxy", async () => {
    await signup("a1", "browser-1", { ip: "81.2.69.10", setup: BERLIN });
    const [row] = await sql`select network_hash, setup_hash from signups`;
    expect(row?.network_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(row)).not.toContain("81.2.69");
    expect(JSON.stringify(row)).not.toContain("Berlin");

    const untrusting = createApp(sql, { ...config, trustProxy: false });
    await untrusting.request("/api/public/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "81.2.69.20" },
      body: JSON.stringify({ key: config.publicKey, account_id: "a2", device: "browser-2", setup: BERLIN }),
    });
    const [second] = await sql`select network_hash from signups where account_id = 'a2'`;
    expect(second?.network_hash).toBeNull();
  });

  it("shows on the admin screen why accounts are grouped", async () => {
    await signup("a1", "browser-1", { ip: "81.2.69.10", setup: BERLIN, email: "lena@gmail.com" });
    await signup("a2", "browser-2", { ip: "81.2.69.77", setup: BERLIN });
    const body = await (await app.request("/admin", { headers: admin })).text();
    expect(body).toContain("Same network and browser setup");
    expect(body).toContain("Not the same person");
  });

  it("sends the browser setup from the snippet", async () => {
    const snippet = await (await app.request("/rebound.js")).text();
    expect(snippet).toContain("resolvedOptions().timeZone");
    expect(snippet).toContain("screen.width");
  });
});
