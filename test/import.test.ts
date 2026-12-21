import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../src/app.js";
import type { Sql } from "../src/db.js";
import { decodeList, IMPORT_BATCH, parseAccountList } from "../src/import.js";
import { purgeExpired } from "../src/store.js";
import { TEST_DATABASE_URL, testConfig, testDb } from "./support.js";

describe("reading a list of existing users", () => {
  it("takes the account id and email and names the columns it leaves out", () => {
    const list = parseAccountList('User ID;E-Mail;Name\nu1;ada@example.com;"Ada; L."\nu2;;Bob\nu1;twice@example.com;X\n');
    expect(list.problem).toBeNull();
    expect(list.accounts).toEqual([{ account_id: "u1", email: "ada@example.com" }, { account_id: "u2" }]);
    expect(list.skipped).toBe(1);
    expect(list.ignoredColumns).toEqual(["Name"]);
  });

  it("reads two columns without headings, and refuses a list it can't be sure about", () => {
    expect(parseAccountList("u1,ada@example.com").accounts).toEqual([{ account_id: "u1", email: "ada@example.com" }]);
    expect(parseAccountList("u1,Ada,ada@example.com").problem).toMatch(/account_id/);
    expect(parseAccountList("").problem).toMatch(/empty/);
  });

  it("takes the real id column even when a name column comes first", () => {
    const list = parseAccountList("User,Account ID,Email\nAda Lovelace,u1,ada@x.com\n");
    expect(list.accounts).toEqual([{ account_id: "u1", email: "ada@x.com" }]);
    expect(list.ignoredColumns).toEqual(["User"]);
    expect(parseAccountList("Account,User ID,Email\nAcme,u1,a@x.com\nAcme,u2,b@x.com\n").accounts).toHaveLength(2);
  });

  it("skips the line some spreadsheets add to name the separator", () => {
    expect(parseAccountList("sep=;\r\nid;email\r\nu1;ada@x.com\r\n").accounts).toEqual([{ account_id: "u1", email: "ada@x.com" }]);
  });

  it("keeps the email when only a repeated line has it", () => {
    expect(parseAccountList("id,email\nu1,\nu1,ada@x.com\n").accounts).toEqual([{ account_id: "u1", email: "ada@x.com" }]);
  });

  it("reads a spreadsheet's Unicode text, and refuses a file that isn't text", () => {
    const text = "id\temail\nu1\tada@x.com\n";
    const utf16 = new Uint8Array(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]));
    expect(parseAccountList(decodeList(utf16)).accounts).toEqual([{ account_id: "u1", email: "ada@x.com" }]);
    expect(parseAccountList("id,email\nu\u00001,ada@x.com").problem).toMatch(/CSV/);
  });
});

describe.skipIf(!TEST_DATABASE_URL)("bringing in accounts from your own system", () => {
  const config = testConfig();
  let db: Awaited<ReturnType<typeof testDb>>;
  let sql: Sql;
  let app: ReturnType<typeof createApp>;
  const server = { Authorization: `Bearer ${config.serverKey}` };
  const owner = { Authorization: `Basic ${Buffer.from(`admin:${config.adminPassword}`).toString("base64")}` };

  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    app.request(path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  const bring = async (accounts: unknown[], existing = true) =>
    (await post("/api/public/import", { existing, accounts }, server)).json();
  const signup = (account_id: string, device: string, email?: string) =>
    post("/api/public/signup", { key: config.publicKey, account_id, device, ...(email ? { email } : {}) });
  const row = async (id: string) => (await sql`select * from signups where account_id = ${id}`)[0]!;
  const upload = (text: string, headers: Record<string, string> = owner) => {
    const form = new FormData();
    form.set("list", new File([text], "users.csv", { type: "text/csv" }));
    return app.request("http://rebound.test/admin/import", { method: "POST", headers: { Origin: "http://rebound.test", ...headers }, body: form });
  };

  beforeAll(async () => {
    db = await testDb("import");
    sql = db.sql;
    app = createApp(sql, config);
  });
  beforeEach(async () => {
    await sql`truncate signups, groups cascade`;
  });
  afterAll(async () => {
    await db?.drop();
  });

  it("groups variations of one address and leaves everyone else alone", async () => {
    expect(
      await bring([
        { account_id: "a", email: "max.muster@gmail.com" },
        { account_id: "b", email: "maxmuster+trial@gmail.com" },
        { account_id: "c", email: "someone@else.com" },
        { account_id: "d" },
        { account_id: "e" },
      ]),
    ).toEqual({ ok: true, added: 5, known: 0, linked: 1 });
    expect((await row("a")).group_id).not.toBeNull();
    expect((await row("b")).group_id).toBe((await row("a")).group_id);
    for (const lone of ["c", "d", "e"]) expect((await row(lone)).group_id).toBeNull();
  });

  it("never says two accounts share a browser when neither has one", async () => {
    await bring([
      { account_id: "a", email: "sam@gmail.com" },
      { account_id: "b", email: "s.am@gmail.com" },
    ]);
    const res = await app.request("/api/groups", { headers: server });
    const { groups } = (await res.json()) as { groups: Array<{ confidence: number; members: Array<{ reasons: string[] }> }> };
    expect(groups[0]!.members.map((m) => m.reasons)).toEqual([["same mailbox"], ["same mailbox"]]);
    expect(groups[0]!.confidence).toBe(0.8);
  });

  it("keeps accounts without a browser apart when their group is rebuilt", async () => {
    await bring([
      { account_id: "a", email: "sam@gmail.com" },
      { account_id: "b", email: "s.am@gmail.com" },
      { account_id: "c", email: "kim@gmail.com" },
      { account_id: "d", email: "k.im@gmail.com" },
    ]);
    // One new browser joins both pairs; deleting it must take them apart again.
    await signup("a", "d1");
    await signup("x", "d1", "k.i.m@gmail.com");
    expect((await row("c")).group_id).toBe((await row("a")).group_id);
    await post("/api/public/forget", { account_id: "x" }, server);
    expect((await row("a")).group_id).toBe((await row("b")).group_id);
    expect((await row("c")).group_id).toBe((await row("d")).group_id);
    expect((await row("c")).group_id).not.toBe((await row("a")).group_id);
  });

  it("never stores the address, and has nothing from a browser", async () => {
    await bring([{ account_id: "a", email: "Private.Person@gmail.com" }]);
    const stored = await row("a");
    expect(JSON.stringify(stored).toLowerCase()).not.toMatch(/private\.?person/);
    expect(stored).toMatchObject({ email_masked: "p•••@gmail.com", device_hash: null, network_hash: null, setup_hash: null });
    expect(stored.imported_at).not.toBeNull();
  });

  it("can be sent again without adding anyone twice or keeping records alive", async () => {
    await bring([{ account_id: "a" }]);
    await sql`update signups set last_seen_at = now() - interval '14 months'`;
    expect(await bring([{ account_id: "a", email: "x@y.com" }, { account_id: "a" }])).toMatchObject({ added: 0, known: 2 });
    // A missing address is filled in.
    expect((await row("a")).email_masked).toBe("x•••@y.com");
    expect(await purgeExpired(sql, 13)).toBe(1);
  });

  it("links a new account made on an existing user's browser", async () => {
    await bring([{ account_id: "old", email: "o@x.com" }]);
    await signup("old", "d1", "o@x.com");
    await signup("again", "d1", "z@w.com");
    expect((await row("again")).group_id).toBe((await row("old")).group_id);
    expect((await row("again")).group_id).not.toBeNull();
  });

  it("doesn't link two existing users who share a computer", async () => {
    await bring([
      { account_id: "her", email: "her@x.com" },
      { account_id: "him", email: "him@y.com" },
    ]);
    await signup("her", "family");
    await signup("him", "family");
    await signup("third", "family", "t@z.com");
    expect(await row("him")).toMatchObject({ group_id: null, kept_apart: "in_use_together" });
    expect((await row("third")).group_id).toBe((await row("her")).group_id);
  });

  it("treats a new account your server reports like any sign-up once its browser reports", async () => {
    await signup("first", "d1", "one@x.com");
    await bring([{ account_id: "second", email: "two@y.com" }], false);
    expect(await row("second")).toMatchObject({ imported_at: null, group_id: null });
    await signup("second", "d1", "two@y.com");
    expect((await row("second")).group_id).toBe((await row("first")).group_id);
    expect(await row("second")).toMatchObject({ kept_apart: null });
  });

  it("uses the browser's network clue for an account your server sent first", async () => {
    const visit = (account_id: string, device: string, email: string) =>
      post(
        "/api/public/signup",
        { key: config.publicKey, account_id, device, email, setup: { tz: "Europe/Vienna", lang: "de", screen: "1440x900" } },
        { "X-Forwarded-For": "203.0.113.7", "User-Agent": "Mozilla/5.0 (Macintosh) Chrome/140" },
      );
    await visit("first", "d1", "one@gmail.com");
    await bring([{ account_id: "second", email: "two@gmail.com" }], false);
    await visit("second", "d2", "two@gmail.com");
    expect((await row("second")).group_id).not.toBeNull();
    expect((await row("second")).group_id).toBe((await row("first")).group_id);
  });

  it("links an existing user whose second account came before their own first visit", async () => {
    await bring([{ account_id: "old", email: "o@x.com" }]);
    await signup("again", "d1", "z@w.com");
    await signup("old", "d1");
    expect(await row("old")).toMatchObject({ kept_apart: null });
    expect((await row("old")).group_id).not.toBeNull();
    expect((await row("again")).group_id).toBe((await row("old")).group_id);
  });

  it("doesn't call two accounts with one mailbox two people", async () => {
    await bring([
      { account_id: "a", email: "sam@gmail.com" },
      { account_id: "b", email: "s.am@gmail.com" },
    ]);
    await signup("a", "d1");
    await signup("b", "d1");
    await signup("c", "d1", "new@y.com");
    expect(await row("b")).toMatchObject({ kept_apart: null });
    await post("/api/public/forget", { account_id: "a" }, server);
    expect((await row("b")).group_id).not.toBeNull();
    expect((await row("c")).group_id).toBe((await row("b")).group_id);
  });

  it("uses the email the browser sends for an account that came without one", async () => {
    await signup("first", "d1", "sam@gmail.com");
    await bring([{ account_id: "second" }], false);
    await signup("second", "d2", "s.am@gmail.com");
    expect((await row("second")).email_masked).toBe("s•••@gmail.com");
    expect((await row("second")).group_id).not.toBeNull();
    expect((await row("second")).group_id).toBe((await row("first")).group_id);
  });

  it("doesn't group colleagues by network when only the server sent the email", async () => {
    const visit = (account_id: string, device: string, email?: string) =>
      post(
        "/api/public/signup",
        { key: config.publicKey, account_id, device, email, setup: { tz: "Europe/Vienna", lang: "de", screen: "1440x900" } },
        { "X-Forwarded-For": "203.0.113.7", "User-Agent": "Mozilla/5.0 (Macintosh) Chrome/140" },
      );
    await visit("anna", "d1", "anna@northpixel.com");
    await bring([{ account_id: "ben", email: "ben@northpixel.com" }], false);
    await visit("ben", "d2");
    expect((await row("ben")).group_id).toBeNull();
  });

  it("keeps an earlier network link when a missing email arrives", async () => {
    const visit = (account_id: string, device: string, email?: string) =>
      post(
        "/api/public/signup",
        { key: config.publicKey, account_id, device, email, setup: { tz: "Europe/Vienna", lang: "de", screen: "1440x900" } },
        { "X-Forwarded-For": "203.0.113.7", "User-Agent": "Mozilla/5.0 (Macintosh) Chrome/140" },
      );
    await visit("m1", "d1", "m1@gmail.com");
    await visit("s", "d2");
    const link = (await row("s")).matched_signup;
    expect(link).toBe((await row("m1")).id);
    await visit("m2", "d3", "m2@gmail.com");
    await bring([{ account_id: "e", email: "sam@gmail.com" }]);
    await bring([{ account_id: "s", email: "s.am@gmail.com" }]);
    expect((await row("s")).matched_signup).toBe(link);
  });

  it("counts sending a new account again as use, but not sending an existing user's again", async () => {
    await bring([{ account_id: "new" }], false);
    await bring([{ account_id: "old" }]);
    await sql`update signups set last_seen_at = now() - interval '10 months'`;
    await bring([{ account_id: "new" }], false);
    await bring([{ account_id: "old" }]);
    const days = await sql`select account_id, (now()::date - last_seen_at::date) as days from signups order by account_id`;
    expect(days[0]!.days).toBe(0);
    expect(days[1]!.days).toBeGreaterThan(200);
  });

  it("deletes one account on request", async () => {
    await bring([
      { account_id: "a", email: "sam@gmail.com" },
      { account_id: "b", email: "s.am@gmail.com" },
    ]);
    expect(await (await post("/api/public/forget", { account_id: "a" }, server)).json()).toEqual({ ok: true, removed: 1 });
    expect((await row("b")).group_id).toBeNull();
  });

  it("needs the server key and refuses anything but an account id and email", async () => {
    const one = { existing: true, accounts: [{ account_id: "a" }] };
    expect((await post("/api/public/import", one)).status).toBe(401);
    expect((await post("/api/public/import", one, { Authorization: `Bearer ${config.publicKey}` })).status).toBe(401);
    const extra = { existing: true, accounts: [{ account_id: "a", name: "Ada" }] };
    expect((await post("/api/public/import", extra, server)).status).toBe(400);
    const many = Array.from({ length: IMPORT_BATCH + 1 }, (_, i) => ({ account_id: `u${i}` }));
    expect((await post("/api/public/import", { existing: true, accounts: many }, server)).status).toBe(400);
    const odd = { existing: true, accounts: [{ account_id: "a\u0000b" }] };
    expect((await post("/api/public/import", odd, server)).status).toBe(400);
    expect(await sql`select 1 from signups`).toHaveLength(0);
  });

  it("takes a full batch, though browser calls stay small", async () => {
    const full = Array.from({ length: IMPORT_BATCH }, (_, i) => ({ account_id: `user-${i}`, email: `person-${i}@example.com` }));
    expect(await bring(full)).toEqual({ ok: true, added: IMPORT_BATCH, known: 0, linked: 0 });
    const big = await post("/api/public/signup", { key: config.publicKey, account_id: "x".repeat(9000), device: "d" });
    expect(big.status).toBe(413);
  });

  it("reads an uploaded list on the admin screen", async () => {
    const res = await upload("id,email,name\nu1,sam@gmail.com,Sam Secret\nu2,s.am@gmail.com,Sam Secret\n");
    expect(res.status).toBe(200);
    const page = await res.text();
    expect(page).toContain("2 accounts added");
    expect(page).toContain("name");
    expect(page).not.toContain("Secret");
    expect((await row("u2")).group_id).toBe((await row("u1")).group_id);
    expect(page).toContain("belongs with another account");
    // The same list again: nothing new, and no claim that there are no repeats.
    const again = await (await upload("id,email\nu1,sam@gmail.com\nu2,s.am@gmail.com\n")).text();
    expect(again).toContain("2 already here");
    expect(again).not.toContain("No repeats among them");
  });

  it("explains a list it can't read, and lets only the owner and admins upload", async () => {
    const res = await upload("a,b,c\n1,2,3");
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("account_id");
    expect((await upload("id\nu1", { Origin: "https://elsewhere.test", ...owner, "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
    const added = await app.request("http://rebound.test/admin/team", {
      method: "POST",
      headers: { Origin: "http://rebound.test", "Content-Type": "application/x-www-form-urlencoded", ...owner },
      body: "name=sam&role=member",
    });
    const password = /<code[^>]*>([^<]{12,})<\/code>/.exec(await added.text())![1]!;
    const member = { Authorization: `Basic ${Buffer.from(`sam:${password}`).toString("base64")}` };
    expect((await upload("id\nu1", member)).status).toBe(403);
  });
});
