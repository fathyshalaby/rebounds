import { readFileSync } from "node:fs";

import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { csrf } from "hono/csrf";
import { secureHeaders } from "hono/secure-headers";

import { getConnInfo } from "@hono/node-server/conninfo";

import { adminPage, experimentsPage, groupPage, plansPage, productsPage, settingsPage, teamPage } from "./admin.js";
import {
  getDiagnosis,
  getOffer,
  getSettings,
  groupShape,
  liveOfferGroups,
  offerBlocked,
  offerCounts,
  offerForBrowser,
  pricingOf,
  productContextOf,
  recordAccept,
  saveDiagnosis,
  saveOffer,
  saveSettings,
  settingsSchema,
} from "./advice.js";
import { randomUUID } from "node:crypto";

import { AiError, diagnoseGroup } from "./ai.js";
import { buildProposals } from "./experiments.js";
import { createPlanSchema, featureLabel, featureStats, stripeKeyMode, suggestPlans } from "./plans.js";
import { refinePlans, type RefinedPlan } from "./plans-ai.js";
import {
  concludeExperiment,
  createExperiment,
  deleteExperiment,
  listExperiments,
  listPlans,
  planGroups,
  planRequestSeen,
  runningTestOf,
  savePlan,
  testableGroups,
} from "./pricing.js";
import { createStripePlan } from "./stripe.js";
import { inAppOfferSchema, suggestInAppOffer } from "./offers.js";
import { browserSetup, clientIp, networkOf } from "./clues.js";
import type { Config } from "./config.js";
import type { Sql } from "./db.js";
import { decodeList, emailClues, IMPORT_BATCH, importSchema, parseAccountList, UPLOAD_MAX, type AccountList, type ImportAccount } from "./import.js";
import { privacyPackHtml } from "./privacy-pack.js";
import {
  fingerprint,
  forgetSchema,
  groupUpdateSchema,
  GROUP_STATUSES,
  paidSchema,
  signupSchema,
  usageSchema,
  type GroupStatus,
} from "./signals.js";
import {
  forgetAccount,
  importAccounts,
  keepApart,
  listGroups,
  purgeExpired,
  recordFeatureUse,
  recordPaid,
  recordSignup,
  totals,
  updateGroup,
  type ImportCounts,
  type ProductId,
} from "./store.js";
import {
  addUser,
  allowed,
  createProduct,
  deleteProduct,
  listProducts,
  listUsers,
  MAX_PRODUCTS,
  productSchema,
  removeUser,
  resetPassword,
  resolvePublicKey,
  resolveServerKey,
  rotateProductKeys,
  setRole,
  signIn,
  userRole,
  userSchema,
  type Role,
  type SignedIn,
} from "./team.js";

const SNIPPET = readFileSync(new URL("../public/rebound.js", import.meta.url), "utf8");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function body(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}

/** The connection's own address, when running on Node; null in tests and other runtimes. */
function socketAddress(c: Context): string | null {
  try {
    return getConnInfo(c).remote.address ?? null;
  } catch {
    return null;
  }
}

function bearer(c: Context): string {
  return (c.req.header("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
}

/** The name and password from a basic-auth header, or null. */
function credentials(c: Context): { name: string; password: string } | null {
  const match = /^Basic\s+(.+)$/i.exec(c.req.header("authorization") ?? "");
  if (!match) return null;
  const text = Buffer.from(match[1]!, "base64").toString("utf8");
  const colon = text.indexOf(":");
  if (colon < 1) return null;
  return { name: text.slice(0, colon).trim().toLowerCase(), password: text.slice(colon + 1) };
}

type AdminEnv = { Variables: { who: SignedIn } };

/** Things tests swap out: the fetch used for Stripe calls. */
export type AppDeps = { fetch?: typeof fetch };

export function createApp(sql: Sql, config: Config, deps: AppDeps = {}) {
  const app = new Hono();
  const fail = (c: Context, where: string, error: unknown) => {
    console.error(`[${where}]`, error instanceof Error ? error.message : error);
    return c.json({ error: "Service unavailable." }, 503);
  };
  /** The product a server key belongs to; null for no valid key; "error" when the database didn't answer. */
  const serverProduct = async (c: Context): Promise<{ productId: ProductId } | null | "error"> => {
    try {
      return await resolveServerKey(sql, config, bearer(c));
    } catch (error) {
      console.error("[server key]", error instanceof Error ? error.message : error);
      return "error";
    }
  };

  const bringIn = (productId: ProductId, accounts: ImportAccount[], existing: boolean) =>
    importAccounts(
      sql,
      productId,
      accounts.map((a) => ({ accountId: a.account_id, ...emailClues(config.secret, a.email) })),
      existing,
    );

  app.get("/", (c) => c.redirect("/admin"));
  app.get("/health", async (c) => {
    try {
      await sql`select 1`;
      return c.json({ ok: true });
    } catch (error) {
      return fail(c, "health", error);
    }
  });

  app.get("/rebound.js", (c) =>
    c.body(SNIPPET, 200, {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
    }),
  );

  // Called from your product's pages, so any origin may call them. They only take the public
  // key, and their answers never say whether an account was linked: the person signing up can
  // read them.
  const pub = new Hono();
  pub.use("*", cors({ origin: "*", allowMethods: ["GET", "POST", "OPTIONS"], allowHeaders: ["Content-Type"] }));
  const tooLarge = (c: Context) => c.json({ error: "Request too large." }, 413);
  const small = bodyLimit({ maxSize: 8 * 1024, onError: tooLarge });
  const batch = bodyLimit({ maxSize: 1024 * 1024, onError: tooLarge });
  pub.use("*", (c, next) => (c.req.path.endsWith("/import") ? batch(c, next) : small(c, next)));

  pub.post("/signup", async (c) => {
    const parsed = signupSchema.safeParse(await body(c));
    if (!parsed.success) return c.json({ error: "A valid key, account_id and device are required." }, 400);
    const { key, account_id, device, email, setup } = parsed.data;
    const product = await resolvePublicKey(sql, config, key).catch(() => undefined);
    if (product === undefined) return fail(c, "signup", "key lookup failed");
    if (!product) return c.json({ error: "Unknown key." }, 404);
    // The address and the browser settings are cut down, then fingerprinted: neither is kept.
    const network = networkOf(clientIp(c.req.raw.headers, socketAddress(c), config.trustProxy));
    const settings = browserSetup(c.req.header("user-agent"), setup);
    try {
      await recordSignup(sql, {
        productId: product.productId,
        accountId: account_id,
        deviceHash: fingerprint(config.secret, "device", device),
        ...emailClues(config.secret, email),
        networkHash: network ? fingerprint(config.secret, "network", network) : null,
        setupHash: settings ? fingerprint(config.secret, "setup", settings) : null,
      });
      return c.json({ ok: true });
    } catch (error) {
      return fail(c, "signup", error);
    }
  });

  pub.post("/usage", async (c) => {
    const parsed = usageSchema.safeParse(await body(c));
    if (!parsed.success) return c.json({ error: "A valid key, device and feature name are required." }, 400);
    try {
      const product = await resolvePublicKey(sql, config, parsed.data.key);
      if (!product) return c.json({ error: "Unknown key." }, 404);
      await recordFeatureUse(sql, product.productId, fingerprint(config.secret, "device", parsed.data.device), parsed.data.feature);
      return c.json({ ok: true });
    } catch (error) {
      return fail(c, "usage", error);
    }
  });

  // The offer for this browser's group, if one is live. The answer holds the offer's copy and
  // nothing about the group, and is {"offer": null} for anyone else, known or not.
  pub.get("/offer", async (c) => {
    c.header("Cache-Control", "no-store");
    const key = c.req.query("key") ?? "";
    const device = c.req.query("device") ?? "";
    if (!key || !device || key.length > 200 || device.length > 128) return c.json({ offer: null });
    try {
      const product = await resolvePublicKey(sql, config, key);
      if (!product) return c.json({ offer: null });
      return c.json({ offer: await offerForBrowser(sql, product.productId, fingerprint(config.secret, "device", device)) });
    } catch (error) {
      console.error("[offer]", error instanceof Error ? error.message : error);
      return c.json({ offer: null });
    }
  });
  pub.post("/offer-accepted", async (c) => {
    const parsed = (await body(c)) as { key?: unknown; device?: unknown } | null;
    const key = typeof parsed?.key === "string" ? parsed.key : "";
    const device = typeof parsed?.device === "string" ? parsed.device : "";
    if (key && device && key.length <= 200 && device.length <= 128) {
      try {
        const product = await resolvePublicKey(sql, config, key);
        if (product) await recordAccept(sql, product.productId, fingerprint(config.secret, "device", device));
      } catch (error) {
        console.error("[offer-accepted]", error instanceof Error ? error.message : error);
      }
    }
    return c.json({ ok: true });
  });

  // Called from your own server with the private server key.
  pub.post("/paid", async (c) => {
    const product = await serverProduct(c);
    if (product === "error") return fail(c, "paid", "key lookup failed");
    if (!product) return c.json({ error: "A valid server key is required." }, 401);
    const parsed = paidSchema.safeParse(await body(c));
    if (!parsed.success) return c.json({ error: "A valid account_id is required." }, 400);
    try {
      const result = await recordPaid(sql, product.productId, parsed.data.account_id, parsed.data.amount ?? null);
      if (result === "unknown_account") return c.json({ error: "No sign-up with this account_id." }, 404);
      return c.json({ ok: true, in_group: result === "converted" });
    } catch (error) {
      return fail(c, "paid", error);
    }
  });
  // Accounts from your own system, by account id and email: people who already use your
  // product, or new sign-ups your server reports itself.
  pub.post("/import", async (c) => {
    const product = await serverProduct(c);
    if (product === "error") return fail(c, "import", "key lookup failed");
    if (!product) return c.json({ error: "A valid server key is required." }, 401);
    const parsed = importSchema.safeParse(await body(c));
    if (!parsed.success) {
      return c.json(
        {
          error: `Send "existing" (true or false) and 1 to ${IMPORT_BATCH} "accounts", each with an account_id and, if you have it, an email. Nothing else is accepted.`,
        },
        400,
      );
    }
    try {
      return c.json({ ok: true, ...(await bringIn(product.productId, parsed.data.accounts, parsed.data.existing)) });
    } catch (error) {
      return fail(c, "import", error);
    }
  });
  // A deletion request for one account, from your own server.
  pub.post("/forget", async (c) => {
    const product = await serverProduct(c);
    if (product === "error") return fail(c, "forget", "key lookup failed");
    if (!product) return c.json({ error: "A valid server key is required." }, 401);
    const parsed = forgetSchema.safeParse(await body(c));
    if (!parsed.success) return c.json({ error: "A valid account_id is required." }, 400);
    try {
      return c.json({ ok: true, removed: await forgetAccount(sql, product.productId, parsed.data.account_id) });
    } catch (error) {
      return fail(c, "forget", error);
    }
  });
  app.route("/api/public", pub);

  // The daily clean-up also runs inside the server; this lets a scheduler run it too.
  app.post("/api/purge", async (c) => {
    const product = await serverProduct(c);
    if (product === "error") return fail(c, "purge", "key lookup failed");
    if (!product) return c.json({ error: "A valid server key is required." }, 401);
    try {
      return c.json({ ok: true, removed: await purgeExpired(sql, config.retentionMonths) });
    } catch (error) {
      return fail(c, "purge", error);
    }
  });

  app.get("/api/groups", async (c) => {
    const product = await serverProduct(c);
    if (product === "error") return fail(c, "groups", "key lookup failed");
    if (!product) return c.json({ error: "A valid server key is required." }, 401);
    const status = c.req.query("status");
    if (status && !GROUP_STATUSES.includes(status as GroupStatus)) {
      return c.json({ error: `status must be one of: ${GROUP_STATUSES.join(", ")}.` }, 400);
    }
    try {
      return c.json({
        groups: await listGroups(sql, { status: status as GroupStatus | undefined, productId: product.productId }),
      });
    } catch (error) {
      return fail(c, "groups", error);
    }
  });

  // The admin screen. Browsers send basic-auth credentials on their own, so form posts
  // must also come from this site (csrf) to stop another page posting on your behalf.
  const admin = new Hono<AdminEnv>();
  admin.use("*", secureHeaders());
  admin.use("*", async (c, next) => {
    const given = credentials(c);
    const who = given ? await signIn(sql, config, given.name, given.password) : null;
    if (!who) {
      return c.text("Sign in with your name and password. The owner signs in as admin.", 401, {
        "WWW-Authenticate": 'Basic realm="Rebound", charset="UTF-8"',
      });
    }
    c.set("who", who);
    await next();
  });
  admin.use("*", csrf());

  const refuse = (c: Context, needs: Role) =>
    c.text(needs === "owner" ? "Only the owner can do that." : "Only the owner or an admin can do that.", 403);
  /** "main", a product id, or undefined for every product, from a query or form value. */
  const productChoice = (value: unknown, products: Array<{ id: string }>): string | undefined =>
    value === "main" || (typeof value === "string" && products.some((p) => p.id === value)) ? (value as string) : undefined;
  const productIdOf = (choice: string | undefined): ProductId | undefined =>
    choice === undefined ? undefined : choice === "main" ? null : choice;

  type Upload = { problem: string } | { counts: ImportCounts; list: AccountList };
  const showAdmin = async (c: Context<AdminEnv>, upload: Upload | null = null, code: 200 | 400 | 413 | 503 = 200) => {
    const status = c.req.query("status");
    const filter = GROUP_STATUSES.includes(status as GroupStatus) ? (status as GroupStatus) : undefined;
    const products = await listProducts(sql);
    const product = productChoice(c.req.query("product"), products);
    const productId = productIdOf(product);
    const [groups, counts, live] = await Promise.all([
      listGroups(sql, { status: filter, productId }),
      totals(sql, productId),
      liveOfferGroups(sql),
    ]);
    const forgotten = c.req.query("forgotten");
    return c.html(
      adminPage({
        who: c.get("who"),
        groups,
        counts,
        filter,
        product,
        products,
        live,
        saved: c.req.query("saved") === "1",
        forgotten: forgotten === undefined ? null : Number(forgotten) || 0,
        upload,
      }),
      code,
    );
  };
  admin.get("/", (c) => showAdmin(c));

  admin.post(
    "/import",
    bodyLimit({ maxSize: 20 * 1024 * 1024, onError: (c) => c.text("That file is over 20 MB. Send only the account id and email columns.", 413) }),
    async (c) => {
      if (!allowed(c.get("who"), "admin")) return refuse(c, "admin");
      const form = await c.req.parseBody();
      const choice = productChoice(form.product ?? "main", await listProducts(sql));
      if (choice === undefined) return c.text("That product no longer exists.", 400);
      if (!(form.list instanceof File) || form.list.size === 0) return showAdmin(c, { problem: "Choose a file first." }, 400);
      const list = parseAccountList(decodeList(new Uint8Array(await form.list.arrayBuffer())));
      if (list.problem) return showAdmin(c, { problem: list.problem }, 400);
      if (list.accounts.length > UPLOAD_MAX) {
        return showAdmin(c, { problem: `That's more than ${UPLOAD_MAX.toLocaleString("en-US")} accounts. Split the list, or send it from your server.` }, 400);
      }
      const counts: ImportCounts = { added: 0, known: 0, linked: 0 };
      try {
        for (let i = 0; i < list.accounts.length; i += IMPORT_BATCH) {
          const part = await bringIn(productIdOf(choice) ?? null, list.accounts.slice(i, i + IMPORT_BATCH), true);
          counts.added += part.added;
          counts.known += part.known;
          counts.linked += part.linked;
        }
      } catch (error) {
        console.error("admin import:", error);
        return showAdmin(
          c,
          { problem: `Only part of the list was added (${counts.added} accounts). Choose the same file again: accounts already here aren't added twice.` },
          503,
        );
      }
      return showAdmin(c, { counts, list });
    },
  );

  // Your data-protection paperwork, filled in as far as Rebound can.
  admin.get("/privacy-documents", async (c) => {
    if (!allowed(c.get("who"), "admin")) return refuse(c, "admin");
    const settings = await getSettings(sql);
    return c.body(
      privacyPackHtml({
        company: settings.company,
        product: settings.productName,
        retentionMonths: config.retentionMonths,
        aiHost: aiReady ? new URL(config.aiUrl).host : null,
      }),
      200,
      { "Content-Type": "application/msword", "Content-Disposition": 'attachment; filename="rebound-privacy-documents.doc"' },
    );
  });

  admin.post("/groups/:id", async (c) => {
    const id = c.req.param("id");
    const form = await c.req.parseBody();
    const parsed = groupUpdateSchema.safeParse({
      status: form.status,
      note: typeof form.note === "string" ? form.note : undefined,
    });
    if (!UUID.test(id) || !parsed.success) return c.text("That change isn't valid.", 400);
    const found = await updateGroup(sql, id, parsed.data.status, parsed.data.note);
    if (!found) return c.text("That group no longer exists. It may have been merged into another.", 404);
    if (form.return === "group") return c.redirect(`/admin/groups/${id}?saved=1`, 303);
    const back = new URLSearchParams({ saved: "1" });
    if (typeof form.back === "string" && GROUP_STATUSES.includes(form.back as GroupStatus)) back.set("status", form.back);
    if (typeof form.product === "string" && (form.product === "main" || UUID.test(form.product))) back.set("product", form.product);
    return c.redirect(`/admin?${back.toString()}#g-${id}`, 303);
  });
  // One group: its explanation and its offer.
  const aiReady = config.aiKey !== "";
  const showGroup = async (c: Context<AdminEnv>, id: string, error: string | null = null, status: 200 | 400 | 502 = 200) => {
    const [group] = UUID.test(id) ? await listGroups(sql, { id }) : [];
    if (!group) return c.text("That group no longer exists. It may have been merged into another.", 404);
    const [diagnosis, offer, counts, settings, blocked, products, test] = await Promise.all([
      getDiagnosis(sql, id),
      getOffer(sql, id),
      offerCounts(sql, id),
      getSettings(sql),
      offerBlocked(sql, id),
      listProducts(sql),
      runningTestOf(sql, id),
    ]);
    const suggested = diagnosis ? suggestInAppOffer(diagnosis.offer_type, { monthly: settings.priceMonthly, annual: settings.priceAnnual }) : null;
    return c.html(
      groupPage({
        who: c.get("who"),
        group,
        productName: products.length > 0 ? (group.productId === null ? "Main product" : (products.find((p) => p.id === group.productId)?.name ?? null)) : null,
        diagnosis,
        offer,
        suggested,
        counts,
        aiReady,
        blocked,
        error,
        saved: c.req.query("saved") === "1",
        explained: c.req.query("explained") === "1",
        currency: settings.currency,
        test,
      }),
      status,
    );
  };

  admin.get("/groups/:id", (c) => showGroup(c, c.req.param("id")));

  admin.post("/groups/:id/explain", async (c) => {
    const id = c.req.param("id");
    if (!aiReady) {
      return showGroup(c, id, "Explanations need an AI key: set REBOUND_AI_KEY in your settings and restart Rebound.", 400);
    }
    const [group] = UUID.test(id) ? await listGroups(sql, { id }) : [];
    if (!group) return c.text("That group no longer exists. It may have been merged into another.", 404);
    const settings = await getSettings(sql);
    const product = group.productId ? ((await listProducts(sql)).find((p) => p.id === group.productId) ?? null) : null;
    try {
      const result = await diagnoseGroup(
        { url: config.aiUrl, key: config.aiKey, model: config.aiModel },
        groupShape(group),
        pricingOf(settings),
        productContextOf(settings, product),
      );
      await saveDiagnosis(sql, id, result);
    } catch (error) {
      if (error instanceof AiError) return showGroup(c, id, error.message, 502);
      console.error("[explain]", error instanceof Error ? error.message : error);
      return showGroup(c, id, "Something went wrong while explaining this group. Try again.", 502);
    }
    return c.redirect(`/admin/groups/${id}?explained=1`, 303);
  });

  admin.post("/groups/:id/offer", async (c) => {
    if (!allowed(c.get("who"), "admin")) return refuse(c, "admin");
    const id = c.req.param("id");
    if (!UUID.test(id)) return c.text("That group isn't valid.", 400);
    const form = await c.req.parseBody();
    const text = (v: unknown) => (typeof v === "string" ? v : "");
    const parsed = inAppOfferSchema.safeParse({
      group_id: id,
      headline: text(form.headline),
      body: text(form.body),
      price: Number(text(form.price) || "NaN"),
      period: form.period,
      cta: text(form.cta),
      checkout_url: text(form.checkout_url),
      live: form.live === "on",
    });
    if (!parsed.success) return c.text(parsed.error.issues[0]?.message ?? "That offer isn't valid.", 400);
    const o = parsed.data;
    const problem = await saveOffer(sql, id, { ...o, checkoutUrl: o.checkout_url });
    if (problem) return c.text(problem, 400);
    return c.redirect(`/admin/groups/${id}?saved=1`, 303);
  });

  admin.post("/signups/:id/apart", async (c) => {
    const id = c.req.param("id");
    if (!UUID.test(id)) return c.text("That account isn't valid.", 400);
    const found = await keepApart(sql, id);
    if (!found) return c.text("That account no longer exists.", 404);
    return c.redirect("/admin?saved=1", 303);
  });

  admin.post("/forget", async (c) => {
    if (!allowed(c.get("who"), "admin")) return refuse(c, "admin");
    const form = await c.req.parseBody();
    const parsed = forgetSchema.safeParse({ account_id: form.account_id });
    if (!parsed.success) return c.text("Enter the account id from your product.", 400);
    const choice = productChoice(form.product ?? "main", await listProducts(sql));
    if (choice === undefined) return c.text("That product no longer exists.", 400);
    const removed = await forgetAccount(sql, productIdOf(choice) ?? null, parsed.data.account_id);
    return c.redirect(`/admin?forgotten=${removed}`, 303);
  });

  // The team. Owners and admins add members; only the owner hands out or changes roles,
  // and only the owner can remove an admin or give them a new password.
  const showTeam = async (c: Context<AdminEnv>, shown: { name: string; password: string } | null = null) =>
    c.html(teamPage({ who: c.get("who"), users: await listUsers(sql), shown, saved: c.req.query("saved") === "1" }));

  admin.get("/team", async (c) => (allowed(c.get("who"), "admin") ? showTeam(c) : refuse(c, "admin")));
  admin.post("/team", async (c) => {
    if (!allowed(c.get("who"), "admin")) return refuse(c, "admin");
    const form = await c.req.parseBody();
    const parsed = userSchema.safeParse({ name: form.name, role: form.role });
    if (!parsed.success) {
      return c.text("Use 2 to 40 lower-case letters, digits, dots, dashes or underscores for the name. “admin” is the owner's.", 400);
    }
    if (parsed.data.role === "admin" && !allowed(c.get("who"), "owner")) return refuse(c, "owner");
    const added = await addUser(sql, parsed.data.name, parsed.data.role);
    if (added === "taken") return c.text("Someone on the team already has that name.", 400);
    return showTeam(c, { name: parsed.data.name, password: added.password });
  });
  admin.post("/team/:id/role", async (c) => {
    if (!allowed(c.get("who"), "owner")) return refuse(c, "owner");
    const id = c.req.param("id");
    const role = (await c.req.parseBody()).role;
    if (!UUID.test(id) || (role !== "admin" && role !== "member")) return c.text("That change isn't valid.", 400);
    if (!(await setRole(sql, id, role))) return c.text("That person is no longer on the team.", 404);
    return c.redirect("/admin/team?saved=1", 303);
  });
  /** Admins may manage members; admins are managed by the owner. */
  const mayManage = async (c: Context<AdminEnv>, id: string): Promise<Response | null> => {
    if (!allowed(c.get("who"), "admin")) return refuse(c, "admin");
    if (!UUID.test(id)) return c.text("That person isn't valid.", 400);
    const role = await userRole(sql, id);
    if (!role) return c.text("That person is no longer on the team.", 404);
    if (role === "admin" && !allowed(c.get("who"), "owner")) return refuse(c, "owner");
    return null;
  };
  admin.post("/team/:id/remove", async (c) => {
    const id = c.req.param("id");
    const refused = await mayManage(c, id);
    if (refused) return refused;
    await removeUser(sql, id);
    return c.redirect("/admin/team?saved=1", 303);
  });
  admin.post("/team/:id/password", async (c) => {
    const id = c.req.param("id");
    const refused = await mayManage(c, id);
    if (refused) return refused;
    const reset = await resetPassword(sql, id);
    if (!reset) return c.text("That person is no longer on the team.", 404);
    return showTeam(c, reset);
  });

  // Products, each with its own keys. Sign-ups and groups never cross products.
  const showProducts = async (
    c: Context<AdminEnv>,
    shown: { name: string; publicKey: string; serverKey: string } | null = null,
    status: 200 | 400 = 200,
  ) =>
    c.html(
      productsPage({ who: c.get("who"), products: await listProducts(sql), shown, saved: c.req.query("saved") === "1", max: MAX_PRODUCTS }),
      status,
    );

  admin.get("/products", async (c) => (allowed(c.get("who"), "admin") ? showProducts(c) : refuse(c, "admin")));
  admin.post("/products", async (c) => {
    if (!allowed(c.get("who"), "admin")) return refuse(c, "admin");
    const parsed = productSchema.safeParse({ name: (await c.req.parseBody()).name });
    if (!parsed.success) return c.text("Give the product a name of up to 80 characters.", 400);
    const created = await createProduct(sql, parsed.data.name);
    if (created === "limit") return c.text(`Rebound holds up to ${MAX_PRODUCTS} further products. Delete one to add another.`, 400);
    return showProducts(c, { name: parsed.data.name, publicKey: created.publicKey, serverKey: created.serverKey });
  });
  admin.post("/products/:id/rotate", async (c) => {
    if (!allowed(c.get("who"), "admin")) return refuse(c, "admin");
    const id = c.req.param("id");
    const rotated = UUID.test(id) ? await rotateProductKeys(sql, id) : null;
    if (!rotated) return c.text("That product no longer exists.", 404);
    return showProducts(c, rotated);
  });
  admin.post("/products/:id/delete", async (c) => {
    if (!allowed(c.get("who"), "admin")) return refuse(c, "admin");
    const id = c.req.param("id");
    const products = await listProducts(sql);
    const product = products.find((p) => p.id === id);
    if (!product) return c.text("That product no longer exists.", 404);
    const confirm = (await c.req.parseBody()).confirm;
    if (typeof confirm !== "string" || confirm.trim() !== product.name) {
      return c.text(`Type the product's name, “${product.name}”, to delete it with all its sign-ups and groups.`, 400);
    }
    await deleteProduct(sql, id);
    return c.redirect("/admin/products?saved=1", 303);
  });
  // Prices and product description, for explanations and suggested offers.
  admin.get("/settings", async (c) => {
    if (!allowed(c.get("who"), "admin")) return refuse(c, "admin");
    return c.html(
      settingsPage({
        who: c.get("who"),
        settings: await getSettings(sql),
        saved: c.req.query("saved") === "1",
        ai: { ready: aiReady, host: new URL(config.aiUrl).host, model: config.aiModel },
      }),
    );
  });
  admin.post("/settings", async (c) => {
    if (!allowed(c.get("who"), "admin")) return refuse(c, "admin");
    const parsed = settingsSchema.safeParse(await c.req.parseBody());
    if (!parsed.success) return c.text("Prices must be numbers of 0 or more, and the currency a three-letter code such as EUR.", 400);
    await saveSettings(sql, parsed.data);
    return c.redirect("/admin/settings?saved=1", 303);
  });

  // Plan builder: suggestions from feature use, created in Stripe with your own key.
  /** The product a plans or price-test page works on: "main" unless a further product is chosen. */
  const oneProduct = async (value: unknown) => {
    const products = await listProducts(sql);
    const product = productChoice(value, products) ?? "main";
    return { products, product, productId: productIdOf(product) ?? null };
  };
  const showPlans = async (
    c: Context<AdminEnv>,
    choice: unknown,
    opts: { refined?: RefinedPlan[]; error?: string | null; status?: 200 | 400 | 502 } = {},
  ) => {
    const { products, product, productId } = await oneProduct(choice);
    const [groups, settings, plans] = await Promise.all([planGroups(sql, productId), getSettings(sql), listPlans(sql, productId)]);
    const suggestions = opts.refined ?? suggestPlans(groups, settings.priceMonthly);
    return c.html(
      plansPage({
        who: c.get("who"),
        products,
        product,
        stats: featureStats(groups),
        suggestions,
        plans,
        tokens: suggestions.map(() => randomUUID()),
        currency: settings.currency,
        priceMonthly: settings.priceMonthly,
        stripe: stripeKeyMode(config.stripeKey),
        aiReady,
        polished: opts.refined !== undefined,
        created: c.req.query("created") === "1",
        error: opts.error ?? null,
      }),
      opts.status ?? 200,
    );
  };
  admin.get("/plans", async (c) => (allowed(c.get("who"), "admin") ? showPlans(c, c.req.query("product")) : refuse(c, "admin")));
  admin.post("/plans/polish", async (c) => {
    if (!allowed(c.get("who"), "admin")) return refuse(c, "admin");
    const choice = (await c.req.parseBody()).product ?? c.req.query("product");
    if (!aiReady) return showPlans(c, choice, { error: "Polishing needs an AI key: set REBOUND_AI_KEY in your settings and restart Rebound.", status: 400 });
    const { productId } = await oneProduct(choice);
    const [groups, settings] = await Promise.all([planGroups(sql, productId), getSettings(sql)]);
    try {
      const refined = await refinePlans(
        { url: config.aiUrl, key: config.aiKey, model: config.aiModel },
        suggestPlans(groups, settings.priceMonthly),
        featureStats(groups),
        settings.priceMonthly,
        settings.currency,
      );
      return showPlans(c, choice, { refined });
    } catch (error) {
      if (error instanceof AiError) return showPlans(c, choice, { error: error.message, status: 502 });
      console.error("[polish plans]", error instanceof Error ? error.message : error);
      return showPlans(c, choice, { error: "Something went wrong while polishing the plans. Try again.", status: 502 });
    }
  });
  admin.post("/plans", async (c) => {
    if (!allowed(c.get("who"), "admin")) return refuse(c, "admin");
    const form = await c.req.parseBody({ all: true });
    const one = (v: unknown) => (Array.isArray(v) ? v[0] : v);
    const features = form.features === undefined ? [] : Array.isArray(form.features) ? form.features : [form.features];
    const token = one(form.token);
    const parsed = createPlanSchema.safeParse({
      name: one(form.name),
      description: one(form.description) ?? "",
      features,
      monthly_price: Number(one(form.monthly_price)),
      ai_written: one(form.ai_written) === "on",
    });
    if (typeof token !== "string" || !UUID.test(token) || !parsed.success) {
      return c.text("That plan isn't valid: it needs a name, at least one feature and a price of 1 or more.", 400);
    }
    if (stripeKeyMode(config.stripeKey) === null) {
      return c.text("Creating plans needs your Stripe key: set REBOUND_STRIPE_KEY and restart Rebound.", 400);
    }
    const { productId } = await oneProduct(one(form.product));
    const back = productId === null ? "" : `&product=${productId}`;
    if (await planRequestSeen(sql, token)) return c.redirect(`/admin/plans?created=1${back}`, 303);
    const settings = await getSettings(sql);
    const currency = settings.currency.toLowerCase();
    try {
      const created = await createStripePlan(
        config.stripeKey,
        { ...parsed.data, currency, featureLabels: parsed.data.features.map(featureLabel) },
        token,
        deps.fetch,
      );
      await savePlan(sql, productId, {
        requestId: token,
        name: parsed.data.name,
        description: parsed.data.description,
        features: parsed.data.features,
        monthlyPrice: parsed.data.monthly_price,
        currency,
        stripeProductId: created.productId,
        stripePriceId: created.priceId,
        checkoutUrl: created.checkoutUrl,
        livemode: created.livemode,
        createdBy: c.get("who").name,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Stripe didn't answer.";
      return showPlans(c, one(form.product), { error: message, status: 502 });
    }
    return c.redirect(`/admin/plans?created=1${back}`, 303);
  });

  // Price tests: proposals from explained groups, every third group kept for comparison.
  const proposalsFor = async (productId: ProductId) => {
    const settings = await getSettings(sql);
    return { settings, proposals: buildProposals(await testableGroups(sql, productId, settings.priceMonthly), settings.priceMonthly) };
  };
  admin.get("/experiments", async (c) => {
    if (!allowed(c.get("who"), "admin")) return refuse(c, "admin");
    const { products, product, productId } = await oneProduct(c.req.query("product"));
    const [{ settings, proposals }, experiments, live] = await Promise.all([
      proposalsFor(productId),
      listExperiments(sql, productId),
      liveOfferGroups(sql),
    ]);
    return c.html(
      experimentsPage({ who: c.get("who"), products, product, proposals, experiments, live, currency: settings.currency, started: c.req.query("started") === "1" }),
    );
  });
  admin.post("/experiments", async (c) => {
    if (!allowed(c.get("who"), "admin")) return refuse(c, "admin");
    const form = await c.req.parseBody();
    const { productId } = await oneProduct(form.product);
    const { proposals } = await proposalsFor(productId);
    const proposal = proposals.find((p) => p.key === form.proposal);
    if (!proposal) return c.text("That test can't start: its groups have changed or are already in a running test. Reload the page.", 400);
    if ((await createExperiment(sql, productId, proposal)) === null) {
      return c.text("Every group for that test is already in a running test.", 400);
    }
    return c.redirect(`/admin/experiments?started=1${productId === null ? "" : `&product=${productId}`}`, 303);
  });
  admin.post("/experiments/:id/conclude", async (c) => {
    if (!allowed(c.get("who"), "admin")) return refuse(c, "admin");
    const id = c.req.param("id");
    if (!UUID.test(id) || !(await concludeExperiment(sql, id))) return c.text("That test no longer exists.", 404);
    return c.redirect("/admin/experiments", 303);
  });
  admin.post("/experiments/:id/delete", async (c) => {
    if (!allowed(c.get("who"), "admin")) return refuse(c, "admin");
    const id = c.req.param("id");
    if (!UUID.test(id) || !(await deleteExperiment(sql, id))) return c.text("That test no longer exists.", 404);
    return c.redirect("/admin/experiments", 303);
  });

  app.route("/admin", admin);

  return app;
}
