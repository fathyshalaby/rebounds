import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../src/app.js";
import type { Config } from "../src/config.js";
import { connect, migrate, type Sql } from "../src/db.js";
import { newKeys } from "../src/signals.js";

// Runs against a real, throwaway Postgres database: set TEST_DATABASE_URL to one.
// Every table in it is dropped first.
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("Rebound core against Postgres", () => {
  const keys = newKeys();
  const config: Config = {
    databaseUrl: url ?? "",
    port: 0,
    publicKey: keys.REBOUND_PUBLIC_KEY,
    serverKey: keys.REBOUND_SERVER_KEY,
    adminPassword: keys.REBOUND_ADMIN_PASSWORD,
    secret: keys.REBOUND_SECRET,
  };
  let sql: Sql;
  let app: ReturnType<typeof createApp>;
  const admin = { Authorization: `Basic ${Buffer.from(`admin:${config.adminPassword}`).toString("base64")}` };

  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    app.request(path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  const signup = (account_id: string, device: string, email?: string) =>
    post("/api/public/signup", { key: config.publicKey, account_id, device, ...(email ? { email } : {}) });
  const use = (device: string, feature: string) => post("/api/public/usage", { key: config.publicKey, device, feature });
  const groups = async () => {
    const res = await app.request("/api/groups", { headers: { Authorization: `Bearer ${config.serverKey}` } });
    return ((await res.json()) as { groups: Array<{ id: string; accounts: number; status: string; featureUsage: Record<string, number>; emails: string[] }> }).groups;
  };

  beforeAll(async () => {
    sql = connect(url!);
    await sql`drop table if exists signups, groups, rebound_migrations cascade`;
    expect(await migrate(sql)).toEqual(["001_core.sql"]);
    expect(await migrate(sql)).toEqual([]);
    app = createApp(sql, config);
  });
  beforeEach(async () => {
    await sql`truncate signups, groups`;
  });
  afterAll(async () => {
    await sql?.end();
  });

  it("groups sign-ups that share a browser", async () => {
    expect(await (await signup("a1", "browser-1", "maria@example.com")).json()).toEqual({ ok: true });
    expect((await groups())).toHaveLength(0);
    const res = await signup("a2", "browser-1", "other@example.com");
    // The answer is the same whether or not the account was linked.
    expect(await res.json()).toEqual({ ok: true });
    const [g] = await groups();
    expect(g?.accounts).toBe(2);
    expect(g?.emails.sort()).toEqual(["m•••@example.com", "o•••@example.com"]);
  });

  it("groups sign-ups that share a mailbox, ignoring Gmail dots and plus tags", async () => {
    await signup("a1", "browser-1", "max.power@gmail.com");
    await signup("a2", "browser-2", "maxpower+trial2@googlemail.com");
    expect((await groups())[0]?.accounts).toBe(2);
  });

  it("never stores the email address or browser id itself", async () => {
    await signup("a1", "browser-1", "maria@example.com");
    const [row] = await sql`select device_hash, email_hash, email_masked from signups`;
    expect(JSON.stringify(row)).not.toContain("maria");
    expect(JSON.stringify(row)).not.toContain("browser-1");
    expect(row?.email_masked).toBe("m•••@example.com");
  });

  it("merges two groups when a new sign-up connects them, keeping the furthest status and all feature use", async () => {
    await signup("a1", "browser-1", "one@example.com");
    await signup("a2", "browser-1");
    await signup("b1", "browser-2", "two@example.com");
    await signup("b2", "browser-2");
    await use("browser-1", "exports");
    await use("browser-2", "exports");
    await use("browser-2", "api");
    const before = await groups();
    expect(before).toHaveLength(2);
    const second = before.find((g) => g.featureUsage.api === 1)!;
    await app.request(`/admin/groups/${second.id}`, {
      method: "POST",
      headers: { ...admin, Origin: "http://localhost", "Content-Type": "application/x-www-form-urlencoded" },
      body: "status=contacted&note=emailed",
    });

    await signup("c1", "browser-1", "two@example.com");
    const after = await groups();
    expect(after).toHaveLength(1);
    expect(after[0]?.accounts).toBe(5);
    expect(after[0]?.status).toBe("contacted");
    expect(after[0]?.featureUsage).toEqual({ exports: 2, api: 1 });
  });

  it("counts feature use only for browsers in a group, and caps feature names", async () => {
    await signup("a1", "browser-1");
    expect(await (await use("browser-1", "exports")).json()).toEqual({ ok: true });
    expect(await groups()).toHaveLength(0);
    await signup("a2", "browser-1");
    for (let i = 0; i < 55; i++) await use("browser-1", `f${i}`);
    await use("browser-1", "f0");
    const [g] = await groups();
    expect(Object.keys(g!.featureUsage)).toHaveLength(50);
    expect(g!.featureUsage.f0).toBe(2);
  });

  it("checks keys and input on public endpoints", async () => {
    expect((await post("/api/public/signup", { key: "wrong", account_id: "a", device: "d" })).status).toBe(404);
    expect((await post("/api/public/signup", { key: config.publicKey })).status).toBe(400);
    expect((await use("browser-1", "Not Valid!")).status).toBe(400);
    const preflight = await app.request("/api/public/signup", {
      method: "OPTIONS",
      headers: { Origin: "https://customer.example", "Access-Control-Request-Method": "POST" },
    });
    expect(preflight.headers.get("access-control-allow-origin")).toBe("*");
    expect(await (await app.request("/api/public/offer?key=x&device=y")).json()).toEqual({ offer: null });
  });

  it("records payments with the server key and marks the group converted", async () => {
    await signup("a1", "browser-1");
    await signup("a2", "browser-1");
    expect((await post("/api/public/paid", { account_id: "a2" }, { Authorization: `Bearer ${config.publicKey}` })).status).toBe(401);
    expect((await post("/api/public/paid", { account_id: "zzz" }, { Authorization: `Bearer ${config.serverKey}` })).status).toBe(404);
    const res = await post("/api/public/paid", { account_id: "a2", amount: 19 }, { Authorization: `Bearer ${config.serverKey}` });
    expect(await res.json()).toEqual({ ok: true, in_group: true });
    expect((await groups())[0]?.status).toBe("converted");
    expect((await app.request("/api/groups")).status).toBe(401);
  });

  it("protects the admin screen with a password and refuses posts from other sites", async () => {
    await signup("a1", "browser-1", "maria@example.com");
    await signup("a2", "browser-1");
    expect((await app.request("/admin")).status).toBe(401);
    const page = await app.request("/admin", { headers: admin });
    expect(page.status).toBe(200);
    const body = await page.text();
    expect(body).toContain("2 free accounts");
    expect(body).toContain("m•••@example.com");
    // The stylesheet is ours and must reach the browser unescaped.
    expect(body).toContain('nav a[aria-current="page"]');

    const [g] = await groups();
    const forged = await app.request(`/admin/groups/${g!.id}`, {
      method: "POST",
      headers: { ...admin, Origin: "https://evil.example", "Content-Type": "application/x-www-form-urlencoded" },
      body: "status=legitimate",
    });
    expect(forged.status).toBe(403);
    expect((await groups())[0]?.status).toBe("open");

    const ok = await app.request(`/admin/groups/${g!.id}`, {
      method: "POST",
      headers: { ...admin, Origin: "http://localhost", "Content-Type": "application/x-www-form-urlencoded" },
      body: "status=legitimate&back=legitimate",
    });
    expect(ok.status).toBe(303);
    expect(ok.headers.get("location")).toContain("status=legitimate");
    expect((await groups())[0]?.status).toBe("legitimate");
  });

  it("escapes what it shows on the admin screen", async () => {
    await signup("a1", "browser-1", "<script>@example.com");
    await signup("a2", "browser-1");
    const body = await (await app.request("/admin", { headers: admin })).text();
    expect(body).not.toContain("<script>@");
    expect(body).toContain("&lt;•••@example.com");
  });

  it("serves the snippet", async () => {
    const res = await app.request("/rebound.js");
    expect(res.headers.get("content-type")).toContain("javascript");
    expect(await res.text()).toContain("window.Rebound");
  });

  it("serves a public landing page instead of sending visitors to admin", async () => {
    const res = await app.request("/");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("html");
    const body = await res.text();
    expect(body).toContain("Every missed shot is a second chance.");
    expect(body).toContain("Open admin");
    expect(body).toContain("/site.js");
    expect(body).not.toContain("REBOUND_ADMIN_PASSWORD");
    expect((await app.request("/admin")).status).toBe(401);
  });

  it("serves the landing script and brand images", async () => {
    const js = await app.request("/site.js");
    expect(js.headers.get("content-type")).toContain("javascript");
    expect(await js.text()).toContain("group-demo");
    const boards = await app.request("/boards.svg");
    expect(boards.headers.get("content-type")).toContain("image/svg+xml");
    expect(await boards.text()).toContain("Boards, the Rebound mascot");
    const icon = await app.request("/favicon.svg");
    expect(icon.status).toBe(200);
  });
});
