import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../src/app.js";
import type { Sql } from "../src/db.js";
import { DIAGNOSIS_PROMPT_VERSION } from "../src/prompts.js";
import { purgeExpired } from "../src/store.js";
import { TEST_DATABASE_URL, testConfig, testDb } from "./support.js";

type Answer = { status?: number; content?: Record<string, string> };
type Seen = { auth: string | undefined; body: { model: string; messages: Array<{ role: string; content: string }>; response_format: { type: string } } };

const CLEAN = {
  diagnosis: "This looks like one freelancer who relies on exports every week.",
  category: "price-sensitive",
  offer_type: "student/solo pricing",
  offer_draft: "Hi, a smaller plan made for one person is now open: more room, a lower price. Want it?\n— {{sender}}",
  confidence_note: "Fairly sure; a team address would change my mind.",
};

/** A stand-in for an OpenAI-compatible endpoint: answers from a queue and records what it was sent. */
async function stubAi() {
  const queue: Answer[] = [];
  const seen: Seen[] = [];
  const server: Server = createServer((req, res) => {
    let text = "";
    req.on("data", (chunk) => (text += chunk));
    req.on("end", () => {
      seen.push({ auth: req.headers.authorization, body: JSON.parse(text) });
      const answer: Answer = queue.shift() ?? { content: CLEAN };
      res.writeHead(answer.status ?? 200, { "Content-Type": "application/json" });
      res.end(
        answer.status && answer.status >= 400
          ? JSON.stringify({ error: { message: "upstream broke" } })
          : JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer.content) } }] }),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/v1`, queue, seen, close: () => new Promise((r) => server.close(r)) };
}

describe.skipIf(!TEST_DATABASE_URL)("AI explanations and offers", () => {
  let ai: Awaited<ReturnType<typeof stubAi>>;
  let db: Awaited<ReturnType<typeof testDb>>;
  let sql: Sql;
  let config: ReturnType<typeof testConfig>;
  let app: ReturnType<typeof createApp>;
  const auth = (user: string, password: string) => ({
    Authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`,
  });
  let owner: Record<string, string>;
  const post = (path: string, who: Record<string, string>, fields: Record<string, string> = {}, target = app) =>
    target.request(`http://localhost${path}`, {
      method: "POST",
      headers: { ...who, "Content-Type": "application/x-www-form-urlencoded", Origin: "http://localhost" },
      body: new URLSearchParams(fields).toString(),
    });
  const get = (path: string, who: Record<string, string>, target = app) =>
    target.request(`http://localhost${path}`, { headers: who });
  const signup = (account_id: string, device: string, email?: string, key = config.publicKey) =>
    app.request("/api/public/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, account_id, device, ...(email ? { email } : {}) }),
    });
  const offerFor = async (device: string, key = config.publicKey) =>
    (await (await app.request(`/api/public/offer?key=${encodeURIComponent(key)}&device=${encodeURIComponent(device)}`)).json()) as {
      offer: Record<string, unknown> | null;
    };
  const LIVE_OFFER = {
    headline: "A smaller plan, made for one",
    body: "More room than the free plan.",
    price: "10",
    period: "monthly",
    cta: "Start the solo plan",
    checkout_url: "https://pay.example.com/solo",
    live: "on",
  };

  /** Two accounts from one browser: one group. Returns its id. */
  async function makeGroup() {
    await signup("acct_lena_first", "device-9f8e7d6c5b4a", "lena.smith@gmail.com");
    await signup("acct_lena_second", "device-9f8e7d6c5b4a", "lena.h.writes@outlook.com");
    await app.request("/api/public/usage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: config.publicKey, device: "device-9f8e7d6c5b4a", feature: "exports" }),
    });
    const [g] = await sql`select id from groups`;
    return g!.id as string;
  }

  beforeAll(async () => {
    ai = await stubAi();
    config = testConfig({ aiUrl: ai.url, aiKey: "test-ai-key", aiModel: "test-model" });
    owner = auth("admin", config.adminPassword);
    db = await testDb("ai");
    sql = db.sql;
    app = createApp(sql, config);
  });
  beforeEach(async () => {
    await sql`truncate signups, groups, users, products, offer_events cascade`;
    await sql`update settings set sender_name = 'Anna from Acme', product_name = 'Invoicr', company = 'Acme'`;
    ai.queue.length = 0;
    ai.seen.length = 0;
  });
  afterAll(async () => {
    await db?.drop();
    await ai?.close();
  });

  describe("explanations", () => {
    it("sends the group's shape, never its emails, account ids or browser ids", async () => {
      const id = await makeGroup();
      const res = await post(`/admin/groups/${id}/explain`, owner);
      expect(res.status).toBe(303);

      expect(ai.seen).toHaveLength(1);
      const { auth: key, body } = ai.seen[0]!;
      expect(key).toBe("Bearer test-ai-key");
      expect(body.model).toBe("test-model");
      expect(body.response_format.type).toBe("json_schema");
      const sent = JSON.stringify(body.messages);
      expect(sent).toContain("2 free accounts");
      expect(sent).toContain("exports");
      expect(sent).toContain("Invoicr");
      for (const secret of ["@", "lena", "acct_", "device-9f8e", "•••", "Anna"]) expect(sent).not.toContain(secret);

      const [d] = await sql`select * from diagnoses where group_id = ${id}`;
      expect(d!.prompt_version).toBe(DIAGNOSIS_PROMPT_VERSION);
      expect(d!.offer_draft).toMatch(/— Anna from Acme$/);

      const page = await (await get(`/admin/groups/${id}`, owner)).text();
      expect(page).toContain("one freelancer who relies on exports");
      expect(page).toContain("A smaller plan, made for one");
      // People can see that the AI wrote it, and so can software.
      expect(page).toContain("Written by AI");
      expect(page).toMatch(/<div class="draft" data-ai-generated="true" data-digital-source-type="[^"]+trainedAlgorithmicMedia">/);
    });

    it("asks once more when the draft would tell the person they were noticed", async () => {
      const id = await makeGroup();
      ai.queue.push({ content: { ...CLEAN, offer_draft: "We noticed your accounts. Here is a deal.\n— {{sender}}" } }, { content: CLEAN });
      await post(`/admin/groups/${id}/explain`, owner);
      expect(ai.seen).toHaveLength(2);
      expect(ai.seen[1]!.body.messages.at(-1)!.content).toContain('"noticed"');
      const [d] = await sql`select offer_draft, confidence_note from diagnoses where group_id = ${id}`;
      expect(d!.offer_draft).not.toMatch(/noticed|accounts/);
    });

    it("keeps the draft but warns when the second answer still gives the person away", async () => {
      const id = await makeGroup();
      const leaky = { content: { ...CLEAN, offer_draft: "Signing up again? Try this.\n— {{sender}}" } };
      ai.queue.push(leaky, leaky);
      await post(`/admin/groups/${id}/explain`, owner);
      const [d] = await sql`select confidence_note from diagnoses where group_id = ${id}`;
      expect(d!.confidence_note).toContain('Check the draft before sending: it mentions "again"');
    });

    it("keeps the admin screen working and says what happened when the AI fails", async () => {
      const id = await makeGroup();
      ai.queue.push({ status: 500 });
      const res = await post(`/admin/groups/${id}/explain`, owner);
      expect(res.status).toBe(502);
      expect(await res.text()).toMatch(/The AI couldn(&#39;|')t answer/);
      expect((await get("/admin", owner)).status).toBe(200);
      expect((await get(`/admin/groups/${id}`, owner)).status).toBe(200);
    });

    it("explains in plain words how to turn explanations on when no AI key is set", async () => {
      const bare = createApp(sql, { ...config, aiKey: "" });
      const id = await makeGroup();
      const page = await (await get(`/admin/groups/${id}`, owner, bare)).text();
      expect(page).toContain("REBOUND_AI_KEY");
      expect(page).not.toContain(`action="/admin/groups/${id}/explain"`);
      const res = await post(`/admin/groups/${id}/explain`, owner, {}, bare);
      expect(res.status).toBe(400);
      expect(ai.seen).toHaveLength(0);
    });

    it("lets a member explain a group but not change offers or settings", async () => {
      const added = await (await post("/admin/team", owner, { name: "sam", role: "member" })).text();
      const sam = auth("sam", /id="new-password">([^<]+)</.exec(added)![1]!);
      const id = await makeGroup();
      expect((await post(`/admin/groups/${id}/explain`, sam)).status).toBe(303);
      expect((await post(`/admin/groups/${id}/offer`, sam, LIVE_OFFER)).status).toBe(403);
      expect((await get("/admin/settings", sam)).status).toBe(403);
    });
  });

  describe("offers", () => {
    it("shows a live offer to the group's browsers, with copy only", async () => {
      const id = await makeGroup();
      expect((await post(`/admin/groups/${id}/offer`, owner, LIVE_OFFER)).status).toBe(303);
      const { offer } = await offerFor("device-9f8e7d6c5b4a");
      expect(Object.keys(offer!).sort()).toEqual(["body", "checkout_url", "cta", "headline", "period", "price"]);
      expect(offer).toMatchObject({ headline: LIVE_OFFER.headline, price: 10, checkout_url: LIVE_OFFER.checkout_url });

      await offerFor("device-9f8e7d6c5b4a");
      await app.request("/api/public/offer-accepted", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: config.publicKey, device: "device-9f8e7d6c5b4a" }),
      });
      const events = await sql`select kind, count(*)::int as n from offer_events group by kind order by kind`;
      expect(events.map((e) => [e.kind, e.n])).toEqual([["accept", 1], ["view", 1]]);
      const page = await (await get(`/admin/groups/${id}`, owner)).text();
      expect(page).toMatch(/1 view/);
      expect(page).toMatch(/1 accepted/);
    });

    it("shows nothing to a browser outside the group or through another product's key", async () => {
      const id = await makeGroup();
      await post(`/admin/groups/${id}/offer`, owner, LIVE_OFFER);
      expect((await offerFor("device-someone-else")).offer).toBeNull();
      const created = await (await post("/admin/products", owner, { name: "Second app" })).text();
      const secondKey = /id="new-public-key">([^<]+)</.exec(created)![1]!;
      expect((await offerFor("device-9f8e7d6c5b4a", secondKey)).offer).toBeNull();
    });

    it("never shows an offer to a group marked real shared use or converted", async () => {
      const id = await makeGroup();
      await post(`/admin/groups/${id}/offer`, owner, LIVE_OFFER);
      await post(`/admin/groups/${id}`, owner, { status: "legitimate" });
      expect((await offerFor("device-9f8e7d6c5b4a")).offer).toBeNull();
      const [o] = await sql`select live from offers where group_id = ${id}`;
      expect(o!.live).toBe(false);
      // Not even when written to the database directly.
      await expect(sql`update offers set live = true where group_id = ${id}`).rejects.toThrow();
      expect((await post(`/admin/groups/${id}/offer`, owner, LIVE_OFFER)).status).toBe(400);
    });

    it("keeps the owner's real-shared-use decision when a new sign-up joins two groups", async () => {
      const offered = await makeGroup();
      await post(`/admin/groups/${offered}/offer`, owner, LIVE_OFFER);
      await post(`/admin/groups/${offered}`, owner, { status: "contacted" });
      await signup("acct_team_one", "device-team-laptop", "one@studio-north.io");
      await signup("acct_team_two", "device-team-laptop", "two@studio-north.io");
      const [shared] = await sql`select id from groups where id <> ${offered}`;
      await post(`/admin/groups/${shared!.id as string}`, owner, { status: "legitimate" });

      await signup("acct_bridge", "device-team-laptop", "lena.smith@gmail.com");
      const merged = await sql`select status from groups`;
      expect(merged.map((g) => g.status)).toEqual(["legitimate"]);
      expect((await offerFor("device-team-laptop")).offer).toBeNull();
      expect((await offerFor("device-9f8e7d6c5b4a")).offer).toBeNull();
    });

    it("forgets a person's offer views when they ask to be deleted, and old views after the retention period", async () => {
      const id = await makeGroup();
      await signup("acct_lena_third", "device-lena-phone", "lena.smith@gmail.com");
      await post(`/admin/groups/${id}/offer`, owner, LIVE_OFFER);
      await offerFor("device-lena-phone");
      await offerFor("device-9f8e7d6c5b4a");
      expect((await sql`select count(*)::int as n from offer_events`)[0]!.n).toBe(2);

      const res = await app.request("/api/public/forget", {
        method: "POST",
        headers: { Authorization: `Bearer ${config.serverKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ account_id: "acct_lena_third" }),
      });
      expect(await res.json()).toEqual({ ok: true, removed: 1 });
      expect((await sql`select count(*)::int as n from groups`)[0]!.n).toBe(1);
      expect((await sql`select count(*)::int as n from offer_events`)[0]!.n).toBe(1);

      await sql`update offer_events set day = current_date - 500`;
      await purgeExpired(sql, 13);
      expect((await sql`select count(*)::int as n from offer_events`)[0]!.n).toBe(0);
      expect((await sql`select count(*)::int as n from groups`)[0]!.n).toBe(1);
    });

    it("stops the offer once the group pays", async () => {
      const id = await makeGroup();
      await post(`/admin/groups/${id}/offer`, owner, LIVE_OFFER);
      await app.request("/api/public/paid", {
        method: "POST",
        headers: { Authorization: `Bearer ${config.serverKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ account_id: "acct_lena_first" }),
      });
      expect((await offerFor("device-9f8e7d6c5b4a")).offer).toBeNull();
    });

    it("refuses to switch an offer on without a secure checkout link", async () => {
      const id = await makeGroup();
      expect((await post(`/admin/groups/${id}/offer`, owner, { ...LIVE_OFFER, checkout_url: "http://pay.example.com" })).status).toBe(400);
      expect((await post(`/admin/groups/${id}/offer`, owner, { ...LIVE_OFFER, checkout_url: "" })).status).toBe(400);
      await expect(
        sql`insert into offers (group_id, headline, body, price, period, cta, checkout_url, live)
            values (${id}, 'h', 'b', 1, 'monthly', 'c', 'http://pay.example.com', true)`,
      ).rejects.toThrow();
      // Saved switched off, it's fine.
      const { live: _live, ...off } = LIVE_OFFER;
      expect((await post(`/admin/groups/${id}/offer`, owner, { ...off, checkout_url: "" })).status).toBe(303);
      expect((await offerFor("device-9f8e7d6c5b4a")).offer).toBeNull();
    });

    it("refuses an offer when the explanation recommends doing nothing", async () => {
      const id = await makeGroup();
      ai.queue.push({ content: { ...CLEAN, offer_type: "do nothing", offer_draft: "No message: this is a family sharing a laptop." } });
      await post(`/admin/groups/${id}/explain`, owner);
      expect((await post(`/admin/groups/${id}/offer`, owner, LIVE_OFFER)).status).toBe(400);
      expect((await offerFor("device-9f8e7d6c5b4a")).offer).toBeNull();
    });

    it("answers the same shape for unknown and known browsers", async () => {
      const res = await app.request(`/api/public/offer?key=${config.publicKey}&device=nobody`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ offer: null });
      const accepted = await app.request("/api/public/offer-accepted", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: config.publicKey, device: "nobody" }),
      });
      expect(await accepted.json()).toEqual({ ok: true });
    });
  });

  describe("settings", () => {
    it("saves prices and the product description used in explanations", async () => {
      const res = await post("/admin/settings", owner, {
        price_monthly: "19",
        price_annual: "190",
        cost_per_free_user: "1.5",
        currency: "USD",
        company: "Acme",
        product_name: "Invoicr",
        product_summary: "Invoicing for freelancers.",
        sender_name: "Anna",
      });
      expect(res.status).toBe(303);
      const id = await makeGroup();
      await post(`/admin/groups/${id}/explain`, owner);
      const sent = JSON.stringify(ai.seen[0]!.body.messages);
      expect(sent).toContain("19 USD per month or 190 USD per year");
      expect(sent).toContain("Invoicing for freelancers.");
    });

    it("refuses prices that aren't numbers", async () => {
      expect((await post("/admin/settings", owner, { price_monthly: "lots", price_annual: "1", cost_per_free_user: "1", currency: "EUR" })).status).toBe(400);
    });
  });
});
