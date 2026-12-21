import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { saveDiagnosis } from "../src/advice.js";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { Sql } from "../src/db.js";
import { listGroups } from "../src/store.js";
import { TEST_DATABASE_URL, testConfig, testDb } from "./support.js";

type StripeCall = { url: string; method: string; body: string; idempotency: string | null; auth: string | null };

/** A stand-in for Stripe's API: records each call and answers like Stripe would. */
function stubStripe() {
  const calls: StripeCall[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    const url = String(input);
    calls.push({
      url,
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? decodeURIComponent(init.body) : "",
      idempotency: headers.get("Idempotency-Key"),
      auth: headers.get("Authorization"),
    });
    const json = url.endsWith("/products")
      ? { id: "prod_123", livemode: false, default_price: { id: "price_456" } }
      : { url: "https://buy.stripe.com/test_abc" };
    return new Response(JSON.stringify(json), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  return { calls, impl };
}

/** A stand-in for an OpenAI-compatible endpoint that polishes plans. */
async function stubAi() {
  const prompts: string[] = [];
  const server: Server = createServer((req, res) => {
    let text = "";
    req.on("data", (chunk) => (text += chunk));
    req.on("end", () => {
      const body = JSON.parse(text) as { messages: Array<{ content: string }> };
      prompts.push(body.messages.map((m) => m.content).join("\n"));
      const plans = [{ name: "Export Pass", monthly_price: 12, description: "Exports and upscaling.", rationale: "For one person who exports every week." }];
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ plans }) } }] }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/v1`, prompts, close: () => new Promise((r) => server.close(r)) };
}

describe("the Stripe setting", () => {
  const base = {
    DATABASE_URL: "postgres://x",
    REBOUND_PUBLIC_KEY: "rb_pub_aaaaaaaaaaaa",
    REBOUND_SERVER_KEY: "rb_sec_" + "b".repeat(40),
    REBOUND_ADMIN_PASSWORD: "c".repeat(16),
    REBOUND_SECRET: "d".repeat(40),
  };
  it("is optional, and must look like a Stripe secret or restricted key when set", () => {
    expect(loadConfig(base).stripeKey).toBe("");
    expect(loadConfig({ ...base, REBOUND_STRIPE_KEY: "rk_test_1234567890abc" }).stripeKey).toBe("rk_test_1234567890abc");
    expect(() => loadConfig({ ...base, REBOUND_STRIPE_KEY: "pk_live_1234567890abc" })).toThrow(/REBOUND_STRIPE_KEY/);
  });
});

describe.skipIf(!TEST_DATABASE_URL)("plan builder and price tests", () => {
  let db: Awaited<ReturnType<typeof testDb>>;
  let sql: Sql;
  let config: ReturnType<typeof testConfig>;
  let stripe: ReturnType<typeof stubStripe>;
  let app: ReturnType<typeof createApp>;
  let owner: Record<string, string>;
  const auth = (user: string, password: string) => ({
    Authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`,
  });
  const post = (path: string, who: Record<string, string>, fields: Record<string, string | string[]> = {}, target = app) => {
    const body = new URLSearchParams();
    for (const [k, v] of Object.entries(fields)) for (const one of Array.isArray(v) ? v : [v]) body.append(k, one);
    return target.request(`http://localhost${path}`, {
      method: "POST",
      headers: { ...who, "Content-Type": "application/x-www-form-urlencoded", Origin: "http://localhost" },
      body: body.toString(),
    });
  };
  const get = (path: string, who: Record<string, string>, target = app) => target.request(`http://localhost${path}`, { headers: who });
  const api = (path: string, payload: unknown, headers: Record<string, string> = {}) =>
    app.request(path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(payload) });

  /** One group of two accounts from one browser, with feature use and an explanation. Returns its id. */
  async function makeGroup(name: string, usage: Record<string, number>, category: string, offerType = "student/solo pricing") {
    const device = `device-${name}-0123456789`;
    await api("/api/public/signup", { key: config.publicKey, account_id: `${name}_1`, device, email: `${name}.one@gmail.com` });
    await api("/api/public/signup", { key: config.publicKey, account_id: `${name}_2`, device, email: `${name}.two@outlook.com` });
    for (const [feature, times] of Object.entries(usage)) {
      for (let i = 0; i < times; i++) await api("/api/public/usage", { key: config.publicKey, device, feature });
    }
    const group = (await listGroups(sql)).find((g) => g.members.some((m) => m.accountId === `${name}_1`))!;
    await saveDiagnosis(sql, group.id, {
      diagnosis: `${name} keeps starting new accounts.`,
      category,
      offer_type: offerType,
      offer_draft: "Hi, a smaller plan is open now.",
      confidence_note: "Fairly sure.",
    });
    return group.id;
  }

  beforeAll(async () => {
    db = await testDb("plans");
    sql = db.sql;
  });
  afterAll(async () => {
    await db?.drop();
  });
  beforeEach(async () => {
    await sql`truncate groups, signups, users, products, diagnoses, offers, offer_events, created_plans, experiments, experiment_groups cascade`;
    config = testConfig({ stripeKey: "sk_test_1234567890abc" });
    stripe = stubStripe();
    app = createApp(sql, config, { fetch: stripe.impl });
    owner = auth("admin", config.adminPassword);
  });

  it("suggests plans from what groups use, for owners and admins only", async () => {
    await makeGroup("ana", { exports: 3, upscale: 2 }, "price-sensitive");
    await makeGroup("ben", { exports: 2, upscale: 2 }, "price-sensitive");
    await makeGroup("cai", { exports: 2, upscale: 1, team_workspace: 4, api: 3 }, "wrong plan shape", "team plan");
    await makeGroup("dee", { exports: 5, api: 5 }, "zero willingness-to-pay", "do nothing");

    const res = await get("/admin/plans", owner);
    expect(res.status).toBe(200);
    const page = await res.text();
    expect(page).toContain("Team workspace");
    expect(page).toContain("Essentials");
    expect(page).toMatch(/fits 2 groups/);
    expect(page).not.toContain("gmail.com");

    const sam = await post("/admin/team", owner, { name: "sam", role: "member" });
    const password = /id="new-password">([^<]+)</.exec(await sam.text())![1]!;
    expect((await get("/admin/plans", auth("sam", password))).status).toBe(403);
    expect((await get("/admin/experiments", auth("sam", password))).status).toBe(403);
  });

  it("creates a plan in Stripe once, with your own key, and lists it", async () => {
    await makeGroup("ana", { exports: 3, upscale: 2 }, "price-sensitive");
    const plan = { name: "Essentials", description: "", features: ["exports", "upscale"], monthly_price: "9", token: "6c1f5e0a-8a6b-4f5e-9b44-2f1b8f7d6a10" };

    const first = await post("/admin/plans", owner, plan);
    expect(first.status).toBe(303);
    expect(first.headers.get("location")).toBe("/admin/plans?created=1");
    expect(stripe.calls.map((c) => [c.method, c.url])).toEqual([
      ["POST", "https://api.stripe.com/v1/products"],
      ["POST", "https://api.stripe.com/v1/payment_links"],
    ]);
    expect(stripe.calls[0]!.auth).toBe("Bearer sk_test_1234567890abc");
    expect(stripe.calls[0]!.body).toContain("default_price_data[unit_amount]=900");
    expect(stripe.calls[0]!.body).toContain("default_price_data[currency]=eur");
    expect(stripe.calls[0]!.idempotency).toBe(`${plan.token}-product`);

    // Pressing the button twice doesn't make a second plan.
    expect((await post("/admin/plans", owner, plan)).status).toBe(303);
    const rows = await sql`select name, monthly_price, checkout_url, stripe_product_id from created_plans`;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "Essentials", checkout_url: "https://buy.stripe.com/test_abc", stripe_product_id: "prod_123" });
    expect(Number(rows[0]!.monthly_price)).toBe(9);

    const page = await (await get("/admin/plans?created=1", owner)).text();
    expect(page).toContain("https://buy.stripe.com/test_abc");
    expect(page).toContain("test mode");
  });

  it("explains how to connect Stripe when there is no key", async () => {
    const cfg = testConfig({ stripeKey: "" });
    const noKey = createApp(sql, cfg, { fetch: stripe.impl });
    const ownerNoKey = auth("admin", cfg.adminPassword);
    expect(await (await get("/admin/plans", ownerNoKey, noKey)).text()).toContain("REBOUND_STRIPE_KEY");
    const res = await post("/admin/plans", ownerNoKey, {
      name: "Essentials",
      features: ["exports"],
      monthly_price: "9",
      token: "6c1f5e0a-8a6b-4f5e-9b44-2f1b8f7d6a12",
    }, noKey);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("REBOUND_STRIPE_KEY");
    expect(stripe.calls).toHaveLength(0);
  });

  it("refuses plans that aren't valid without calling Stripe", async () => {
    const plan = { name: "Essentials", features: ["exports"], monthly_price: "9", token: "6c1f5e0a-8a6b-4f5e-9b44-2f1b8f7d6a11" };
    expect((await post("/admin/plans", owner, { ...plan, monthly_price: "0" })).status).toBe(400);
    expect((await post("/admin/plans", owner, { ...plan, features: ["Not A Feature!"] })).status).toBe(400);
    expect((await post("/admin/plans", owner, { ...plan, token: "nope" })).status).toBe(400);
    expect((await post("/admin/plans", owner, { ...plan, name: "" })).status).toBe(400);
    expect(stripe.calls).toHaveLength(0);
  });

  it("polishes suggestions with your AI, sending only feature names, counts and prices", async () => {
    const ai = await stubAi();
    try {
      await makeGroup("ana", { exports: 3, upscale: 2 }, "price-sensitive");
      await makeGroup("ben", { exports: 2, upscale: 2, api: 1 }, "price-sensitive");
      const smart = createApp(sql, { ...config, aiUrl: ai.url, aiKey: "ai-key" }, { fetch: stripe.impl });
      const res = await post("/admin/plans/polish", owner, {}, smart);
      expect(res.status).toBe(200);
      const page = await res.text();
      expect(page).toContain("Export Pass");
      expect(page).toContain("For one person who exports every week.");
      expect(page).toContain('name="ai_written" value="on"');
      expect(await (await get("/admin/plans", owner, smart)).text()).not.toContain("ai_written");
      expect(ai.prompts).toHaveLength(1);
      expect(ai.prompts[0]).toContain("Exports");
      expect(ai.prompts[0]).not.toMatch(/gmail|outlook|ana_1|device-/);

      const off = await post("/admin/plans/polish", owner);
      expect(off.status).toBe(400);
      expect(await off.text()).toContain("REBOUND_AI_KEY");
    } finally {
      await ai.close();
    }
  });

  it("shows the comparison group no offer while the test runs", async () => {
    const ids = [
      await makeGroup("ana", { exports: 3 }, "price-sensitive"),
      await makeGroup("ben", { exports: 2 }, "price-sensitive"),
      await makeGroup("cai", { exports: 2 }, "price-sensitive"),
    ];
    const offer = { headline: "Solo plan", body: "More room.", price: "10", period: "monthly", cta: "Start", checkout_url: "https://pay.example.com/solo", live: "on" };
    for (const id of ids) expect((await post(`/admin/groups/${id}/offer`, owner, offer)).status).toBe(303);
    expect((await post("/admin/experiments", owner, { proposal: "starter-step" })).status).toBe(303);

    const rows = await sql<{ group_id: string; variant: string }[]>`select group_id, variant from experiment_groups`;
    const control = rows.find((r) => r.variant === "control")!.group_id;
    const shown = rows.find((r) => r.variant === "treatment")!.group_id;
    const deviceOf = (group: string) => `device-${["ana", "ben", "cai"][ids.indexOf(group)]!}-0123456789`;
    const offerFor = async (group: string) => {
      const res = await app.request(`/api/public/offer?key=${config.publicKey}&device=${deviceOf(group)}`);
      return ((await res.json()) as { offer: unknown }).offer;
    };

    expect(await offerFor(shown)).toMatchObject({ headline: "Solo plan" });
    expect(await offerFor(control)).toBeNull();
    await api("/api/public/offer-accepted", { key: config.publicKey, device: deviceOf(control) });
    expect(await sql`select 1 from offer_events where group_id = ${control}`).toHaveLength(0);

    const controlPage = await (await get(`/admin/groups/${control}`, owner)).text();
    expect(controlPage).toContain("Paused by the price test");
    expect(controlPage).not.toContain("Live now.");

    const [experiment] = await sql<{ id: string }[]>`select id from experiments`;
    await post(`/admin/experiments/${experiment!.id}/conclude`, owner);
    expect(await offerFor(control)).toMatchObject({ headline: "Solo plan" });
  });

  it("warns when the new plan isn't being shown and when there are too few groups to tell", async () => {
    await makeGroup("ana", { exports: 3 }, "price-sensitive");
    await makeGroup("ben", { exports: 2 }, "price-sensitive");
    await makeGroup("cai", { exports: 2 }, "price-sensitive");
    await post("/admin/experiments", owner, { proposal: "starter-step" });

    const page = await (await get("/admin/experiments", owner)).text();
    expect(page).toContain("2 groups that should see the new plan have no offer switched on");
    expect(page).toContain("Too few groups to trust");
  });

  it("says that Rebound limits nobody when the explanation suggests limiting", async () => {
    const id = await makeGroup("ana", { exports: 3 }, "zero willingness-to-pay", "throttle");
    const page = await (await get(`/admin/groups/${id}`, owner)).text();
    expect(page).toContain("Rebound doesn't limit or block anyone");
  });

  it("runs a price test: proposes it, splits groups, measures payments and concludes", async () => {
    await makeGroup("ana", { exports: 3 }, "price-sensitive");
    await makeGroup("ben", { exports: 2 }, "price-sensitive");
    await makeGroup("cai", { exports: 2 }, "price-sensitive");

    const page = await (await get("/admin/experiments", owner)).text();
    expect(page).toContain("Starter step below the ceiling");
    expect(page).toMatch(/3 groups/);

    const created = await post("/admin/experiments", owner, { proposal: "starter-step" });
    expect(created.status).toBe(303);
    const [experiment] = await sql<{ id: string; tier_price: string; status: string }[]>`select id, tier_price, status from experiments`;
    expect(experiment).toMatchObject({ status: "running" });
    expect(Number(experiment!.tier_price)).toBe(10);
    const variants = await sql<{ variant: string; n: number }[]>`
      select variant, count(*)::int as n from experiment_groups group by variant order by variant`;
    expect(variants).toEqual([
      { variant: "control", n: 1 },
      { variant: "treatment", n: 2 },
    ]);

    // A group already in a running test isn't proposed or enrolled again.
    expect(await (await get("/admin/experiments", owner)).text()).not.toMatch(/value="starter-step"/);
    expect((await post("/admin/experiments", owner, { proposal: "starter-step" })).status).toBe(400);

    const [account] = await sql<{ account_id: string }[]>`
      select s.account_id from experiment_groups eg join signups s on s.group_id = eg.group_id
      where eg.variant = 'treatment' order by s.account_id limit 1`;
    const paid = await api("/api/public/paid", { account_id: account!.account_id, amount: 10 }, { Authorization: `Bearer ${config.serverKey}` });
    expect(paid.status).toBe(200);

    // Each group's page says which side of the test it is on, and the test lists its groups.
    const [control] = await sql<{ group_id: string }[]>`select group_id from experiment_groups where variant = 'control'`;
    const controlPage = await (await get(`/admin/groups/${control!.group_id}`, owner)).text();
    expect(controlPage).toContain("Kept for comparison");
    expect(controlPage).toContain("Starter step below the ceiling");
    const [shown] = await sql<{ group_id: string }[]>`select group_id from experiment_groups where variant = 'treatment' limit 1`;
    expect(await (await get(`/admin/groups/${shown!.group_id}`, owner)).text()).toContain("Show this group the Starter plan");

    const running = await (await get("/admin/experiments", owner)).text();
    expect(running).toContain(`href="/admin/groups/${control!.group_id}"`);
    expect(running).toContain("1 of 2 paid");
    expect(running).toContain("0 of 1 paid");
    expect(running).toContain("10 EUR a month");

    expect((await post(`/admin/experiments/${experiment!.id}/conclude`, owner)).status).toBe(303);
    expect((await sql`select status from experiments`)[0]!.status).toBe("concluded");
    expect(await (await get("/admin/experiments", owner)).text()).toContain("Concluded");

    expect((await post(`/admin/experiments/${experiment!.id}/delete`, owner)).status).toBe(303);
    expect(await sql`select 1 from experiments`).toHaveLength(0);
    expect(await sql`select 1 from experiment_groups`).toHaveLength(0);
    expect((await post(`/admin/experiments/not-a-uuid/conclude`, owner)).status).toBe(404);
  });
});
