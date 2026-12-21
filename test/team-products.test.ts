import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../src/app.js";
import type { Sql } from "../src/db.js";
import { TEST_DATABASE_URL, testConfig, testDb } from "./support.js";

type Group = { id: string; accounts: number; members: Array<{ accountId: string }> };

const basic = (user: string, password: string) => ({
  Authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`,
});

describe.skipIf(!TEST_DATABASE_URL)("teams and products", () => {
  const config = testConfig();
  let db: Awaited<ReturnType<typeof testDb>>;
  let sql: Sql;
  let app: ReturnType<typeof createApp>;
  const owner = basic("admin", config.adminPassword);
  // Form posts must look like they come from the admin screen itself (csrf).
  const form = (auth: Record<string, string>, fields: Record<string, string>) => ({
    method: "POST",
    headers: { ...auth, "Content-Type": "application/x-www-form-urlencoded", Origin: "http://localhost" },
    body: new URLSearchParams(fields).toString(),
  });
  const post = (path: string, auth: Record<string, string>, fields: Record<string, string> = {}) =>
    app.request(`http://localhost${path}`, form(auth, fields));
  const get = (path: string, auth: Record<string, string>) => app.request(`http://localhost${path}`, { headers: auth });

  const signup = (key: string, account_id: string, device: string, email?: string) =>
    app.request("/api/public/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, account_id, device, ...(email ? { email } : {}) }),
    });
  const server = (key: string) => ({ Authorization: `Bearer ${key}`, "Content-Type": "application/json" });
  const groups = async (key: string) => {
    const res = await app.request("/api/groups", { headers: server(key) });
    expect(res.status).toBe(200);
    return ((await res.json()) as { groups: Group[] }).groups;
  };

  /** Adds a teammate as the owner and returns the password shown once. */
  async function addUser(name: string, role: "admin" | "member") {
    const res = await post("/admin/team", owner, { name, role });
    expect(res.status).toBe(200);
    const page = await res.text();
    const password = /id="new-password">([^<]+)</.exec(page)?.[1];
    expect(password).toBeTruthy();
    return password!;
  }

  /** Creates a product as the owner and returns its keys, shown once. */
  async function addProduct(name: string) {
    const res = await post("/admin/products", owner, { name });
    expect(res.status).toBe(200);
    const page = await res.text();
    const publicKey = /id="new-public-key">([^<]+)</.exec(page)?.[1];
    const serverKey = /id="new-server-key">([^<]+)</.exec(page)?.[1];
    expect(publicKey).toMatch(/^rb_pub_/);
    expect(serverKey).toMatch(/^rb_sec_/);
    const [row] = await sql`select id from products where public_key = ${publicKey!}`;
    return { id: row!.id as string, publicKey: publicKey!, serverKey: serverKey! };
  }

  beforeAll(async () => {
    db = await testDb("team");
    sql = db.sql;
    app = createApp(sql, config);
  });
  beforeEach(async () => {
    await sql`truncate signups, groups, users, products cascade`;
  });
  afterAll(async () => {
    await db?.drop();
  });

  describe("team", () => {
    it("lets a member work on groups but not reach the team, products or deletion", async () => {
      const password = await addUser("sam", "member");
      const sam = basic("sam", password);
      await signup(config.publicKey, "a1", "browser-1");
      await signup(config.publicKey, "a2", "browser-1");
      const [g] = await groups(config.serverKey);

      expect((await get("/admin", sam)).status).toBe(200);
      expect((await post(`/admin/groups/${g!.id}`, sam, { status: "contacted" })).status).toBe(303);
      expect((await get("/admin/team", sam)).status).toBe(403);
      expect((await get("/admin/products", sam)).status).toBe(403);
      expect((await post("/admin/team", sam, { name: "eve", role: "admin" })).status).toBe(403);
      expect((await post("/admin/forget", sam, { account_id: "a1" })).status).toBe(403);
      expect((await groups(config.serverKey))[0]!.accounts).toBe(2);
    });

    it("refuses a wrong password and a removed teammate", async () => {
      const password = await addUser("sam", "member");
      expect((await get("/admin", basic("sam", `${password}x`))).status).toBe(401);
      expect((await get("/admin", basic("nobody", password))).status).toBe(401);
      expect((await get("/admin", basic("admin", "wrong-password-123"))).status).toBe(401);

      const [row] = await sql`select id from users where name = 'sam'`;
      expect((await post(`/admin/team/${row!.id as string}/remove`, owner)).status).toBe(303);
      expect((await get("/admin", basic("sam", password))).status).toBe(401);
    });

    it("stores passwords only as a slow hash", async () => {
      const password = await addUser("sam", "member");
      const [row] = await sql`select password_hash from users where name = 'sam'`;
      expect(row!.password_hash).toMatch(/^scrypt\$/);
      expect(row!.password_hash).not.toContain(password);
    });

    it("lets an admin manage members, but only the owner hands out or changes roles", async () => {
      const password = await addUser("ada", "admin");
      const ada = basic("ada", password);
      expect((await get("/admin/team", ada)).status).toBe(200);
      expect((await get("/admin/products", ada)).status).toBe(200);
      expect((await post("/admin/team", ada, { name: "sam", role: "member" })).status).toBe(200);
      expect((await post("/admin/team", ada, { name: "eve", role: "admin" })).status).toBe(403);

      const [sam] = await sql`select id from users where name = 'sam'`;
      const samId = sam!.id as string;
      expect((await post(`/admin/team/${samId}/role`, ada, { role: "admin" })).status).toBe(403);
      expect((await post(`/admin/team/${samId}/role`, owner, { role: "admin" })).status).toBe(303);
      const [after] = await sql`select role from users where id = ${samId}`;
      expect(after!.role).toBe("admin");
      // Ada can't remove another admin either.
      expect((await post(`/admin/team/${samId}/remove`, ada)).status).toBe(403);
    });

    it("refuses the owner's own name and a name already taken", async () => {
      expect((await post("/admin/team", owner, { name: "admin", role: "member" })).status).toBe(400);
      await addUser("sam", "member");
      expect((await post("/admin/team", owner, { name: "sam", role: "member" })).status).toBe(400);
    });
  });

  describe("products", () => {
    it("keeps linking inside one product", async () => {
      const second = await addProduct("Second app");
      // One browser and mailbox sign up to both products: each product sees only its own sign-ups.
      await signup(config.publicKey, "a1", "browser-1", "lena@gmail.com");
      await signup(second.publicKey, "b1", "browser-1", "lena@gmail.com");
      expect(await groups(config.serverKey)).toEqual([]);
      expect(await groups(second.serverKey)).toEqual([]);

      await signup(second.publicKey, "b2", "browser-1");
      const [g] = await groups(second.serverKey);
      expect(g!.members.map((m) => m.accountId).sort()).toEqual(["b1", "b2"]);
      expect(await groups(config.serverKey)).toEqual([]);
    });

    it("lets two products use the same account id", async () => {
      const second = await addProduct("Second app");
      expect((await signup(config.publicKey, "user_1", "browser-1")).status).toBe(200);
      expect((await signup(second.publicKey, "user_1", "browser-2")).status).toBe(200);
      const [n] = await sql`select count(*)::int as n from signups where account_id = 'user_1'`;
      expect(n!.n).toBe(2);
    });

    it("keeps payments, deletion requests and feature use inside one product", async () => {
      const second = await addProduct("Second app");
      await signup(config.publicKey, "user_1", "browser-1");
      await signup(config.publicKey, "user_2", "browser-1");
      await signup(second.publicKey, "user_1", "browser-1");
      await signup(second.publicKey, "user_2", "browser-1");

      const paid = await app.request("/api/public/paid", {
        method: "POST",
        headers: server(second.serverKey),
        body: JSON.stringify({ account_id: "user_1", amount: 49 }),
      });
      expect(await paid.json()).toEqual({ ok: true, in_group: true });
      const [main] = await sql`select paid_at from signups where account_id = 'user_1' and product_id is null`;
      expect(main!.paid_at).toBeNull();

      await app.request("/api/public/usage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: second.publicKey, device: "browser-1", feature: "exports" }),
      });
      const usage = await sql`select product_id, feature_usage from groups order by product_id nulls first`;
      expect(usage.map((r) => r.feature_usage)).toEqual([{}, { exports: 1 }]);

      const forget = await app.request("/api/public/forget", {
        method: "POST",
        headers: server(second.serverKey),
        body: JSON.stringify({ account_id: "user_2" }),
      });
      expect(await forget.json()).toEqual({ ok: true, removed: 1 });
      const left = await sql`select account_id, product_id from signups order by product_id nulls first, account_id`;
      expect(left.map((r) => [r.account_id, r.product_id === null ? "main" : "second"])).toEqual([
        ["user_1", "main"],
        ["user_2", "main"],
        ["user_1", "second"],
      ]);
    });

    it("refuses one product's server key for another product's data", async () => {
      const second = await addProduct("Second app");
      await signup(config.publicKey, "user_1", "browser-1");
      const res = await app.request("/api/public/paid", {
        method: "POST",
        headers: server(second.serverKey),
        body: JSON.stringify({ account_id: "user_1" }),
      });
      expect(res.status).toBe(404);
      expect((await app.request("/api/groups", { headers: server("rb_sec_not-a-key") })).status).toBe(401);
    });

    it("deletes a product's sign-ups and groups with it", async () => {
      const second = await addProduct("Second app");
      await signup(config.publicKey, "a1", "browser-1");
      await signup(config.publicKey, "a2", "browser-1");
      await signup(second.publicKey, "b1", "browser-9");
      await signup(second.publicKey, "b2", "browser-9");
      expect((await post(`/admin/products/${second.id}/delete`, owner, { confirm: "Second" })).status).toBe(400);
      expect((await post(`/admin/products/${second.id}/delete`, owner, { confirm: "Second app" })).status).toBe(303);

      const [counts] = await sql`
        select (select count(*) from signups)::int as signups, (select count(*) from groups)::int as groups,
               (select count(*) from products)::int as products`;
      expect(counts).toEqual({ signups: 2, groups: 1, products: 0 });
      expect((await signup(second.publicKey, "b3", "browser-9")).status).toBe(404);
    });

    it("gives a product new keys and stops the old ones", async () => {
      const second = await addProduct("Second app");
      const res = await post(`/admin/products/${second.id}/rotate`, owner);
      expect(res.status).toBe(200);
      const page = await res.text();
      const publicKey = /id="new-public-key">([^<]+)</.exec(page)?.[1];
      expect(publicKey).toMatch(/^rb_pub_/);
      expect((await signup(second.publicKey, "b1", "browser-1")).status).toBe(404);
      expect((await signup(publicKey!, "b1", "browser-1")).status).toBe(200);
      expect((await app.request("/api/groups", { headers: server(second.serverKey) })).status).toBe(401);
    });

    it("stores only a fingerprint of a product's server key", async () => {
      const second = await addProduct("Second app");
      const [row] = await sql`select * from products where id = ${second.id}`;
      expect(JSON.stringify(row)).not.toContain(second.serverKey);
    });

    it("holds up to 20 further products", async () => {
      for (let i = 1; i <= 20; i++) await addProduct(`App ${i}`);
      const res = await post("/admin/products", owner, { name: "One too many" });
      expect(res.status).toBe(400);
      expect(await res.text()).toContain("20");
    });

    it("filters the groups page by product", async () => {
      const second = await addProduct("Second app");
      await signup(config.publicKey, "a1", "browser-1", "main@gmail.com");
      await signup(config.publicKey, "a2", "browser-1");
      await signup(second.publicKey, "b1", "browser-9", "other@gmail.com");
      await signup(second.publicKey, "b2", "browser-9");
      const all = await (await get("/admin", owner)).text();
      expect(all).toContain("m•••@gmail.com");
      expect(all).toContain("o•••@gmail.com");
      const only = await (await get(`/admin?product=${second.id}`, owner)).text();
      expect(only).not.toContain("m•••@gmail.com");
      expect(only).toContain("o•••@gmail.com");
      const main = await (await get("/admin?product=main", owner)).text();
      expect(main).toContain("m•••@gmail.com");
      expect(main).not.toContain("o•••@gmail.com");
    });
  });
});
