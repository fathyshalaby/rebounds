import { readFileSync } from "node:fs";

import { Hono, type Context } from "hono";
import { basicAuth } from "hono/basic-auth";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { csrf } from "hono/csrf";
import { secureHeaders } from "hono/secure-headers";

import { getConnInfo } from "@hono/node-server/conninfo";

import { adminPage } from "./admin.js";
import { browserSetup, clientIp, isThrowawayEmail, isWorkEmail, networkOf } from "./clues.js";
import type { Config } from "./config.js";
import type { Sql } from "./db.js";
import {
  emailRoot,
  fingerprint,
  forgetSchema,
  groupUpdateSchema,
  GROUP_STATUSES,
  maskEmail,
  paidSchema,
  sameSecret,
  signupSchema,
  usageSchema,
  type GroupStatus,
} from "./signals.js";
import {
  forgetAccount,
  keepApart,
  listGroups,
  purgeExpired,
  recordFeatureUse,
  recordPaid,
  recordSignup,
  totals,
  updateGroup,
} from "./store.js";

const SNIPPET = readFileSync(new URL("../public/rebound.js", import.meta.url), "utf8");
const BOARDS = readFileSync(new URL("../public/boards.svg", import.meta.url));
const FAVICON = readFileSync(new URL("../public/favicon.svg", import.meta.url));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PUBLIC_FILE = {
  "Cache-Control": "public, max-age=300",
} as const;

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

function serverKey(c: Context, config: Config): boolean {
  const token = (c.req.header("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return sameSecret(token, config.serverKey);
}

export function createApp(sql: Sql, config: Config) {
  const app = new Hono();
  const fail = (c: Context, where: string, error: unknown) => {
    console.error(`[${where}]`, error instanceof Error ? error.message : error);
    return c.json({ error: "Service unavailable." }, 503);
  };

  app.get("/", (c) => c.redirect("/admin"));
  app.get("/boards.svg", (c) => c.body(BOARDS, 200, { "Content-Type": "image/svg+xml; charset=utf-8", ...PUBLIC_FILE }));
  app.get("/favicon.svg", (c) => c.body(FAVICON, 200, { "Content-Type": "image/svg+xml; charset=utf-8", ...PUBLIC_FILE }));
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
  pub.use("*", bodyLimit({ maxSize: 8 * 1024, onError: (c) => c.json({ error: "Request too large." }, 413) }));

  pub.post("/signup", async (c) => {
    const parsed = signupSchema.safeParse(await body(c));
    if (!parsed.success) return c.json({ error: "A valid key, account_id and device are required." }, 400);
    const { key, account_id, device, email, setup } = parsed.data;
    if (!sameSecret(key, config.publicKey)) return c.json({ error: "Unknown key." }, 404);
    const root = email ? emailRoot(email) : null;
    // The address and the browser settings are cut down, then fingerprinted: neither is kept.
    const network = networkOf(clientIp(c.req.raw.headers, socketAddress(c), config.trustProxy));
    const settings = browserSetup(c.req.header("user-agent"), setup);
    const masked = (email ? maskEmail(email) : null) ?? "hidden";
    try {
      await recordSignup(sql, {
        accountId: account_id,
        deviceHash: fingerprint(config.secret, "device", device),
        emailHash: root ? fingerprint(config.secret, "email", root) : null,
        emailMasked: masked,
        networkHash: network ? fingerprint(config.secret, "network", network) : null,
        setupHash: settings ? fingerprint(config.secret, "setup", settings) : null,
        throwaway: isThrowawayEmail(email),
        workDomain: email && isWorkEmail(email) ? (masked.split("@")[1] ?? null) : null,
      });
      return c.json({ ok: true });
    } catch (error) {
      return fail(c, "signup", error);
    }
  });

  pub.post("/usage", async (c) => {
    const parsed = usageSchema.safeParse(await body(c));
    if (!parsed.success) return c.json({ error: "A valid key, device and feature name are required." }, 400);
    if (!sameSecret(parsed.data.key, config.publicKey)) return c.json({ error: "Unknown key." }, 404);
    try {
      await recordFeatureUse(sql, fingerprint(config.secret, "device", parsed.data.device), parsed.data.feature);
      return c.json({ ok: true });
    } catch (error) {
      return fail(c, "usage", error);
    }
  });

  // Offers are part of Rebound Cloud. These keep the same snippet working on both.
  pub.get("/offer", (c) => c.json({ offer: null }));
  pub.post("/offer-accepted", (c) => c.json({ ok: true }));

  // Called from your own server with the private server key.
  pub.post("/paid", async (c) => {
    if (!serverKey(c, config)) return c.json({ error: "A valid server key is required." }, 401);
    const parsed = paidSchema.safeParse(await body(c));
    if (!parsed.success) return c.json({ error: "A valid account_id is required." }, 400);
    try {
      const result = await recordPaid(sql, parsed.data.account_id, parsed.data.amount ?? null);
      if (result === "unknown_account") return c.json({ error: "No sign-up with this account_id." }, 404);
      return c.json({ ok: true, in_group: result === "converted" });
    } catch (error) {
      return fail(c, "paid", error);
    }
  });
  // A deletion request for one account, from your own server.
  pub.post("/forget", async (c) => {
    if (!serverKey(c, config)) return c.json({ error: "A valid server key is required." }, 401);
    const parsed = forgetSchema.safeParse(await body(c));
    if (!parsed.success) return c.json({ error: "A valid account_id is required." }, 400);
    try {
      return c.json({ ok: true, removed: await forgetAccount(sql, parsed.data.account_id) });
    } catch (error) {
      return fail(c, "forget", error);
    }
  });
  app.route("/api/public", pub);

  // The daily clean-up also runs inside the server; this lets a scheduler run it too.
  app.post("/api/purge", async (c) => {
    if (!serverKey(c, config)) return c.json({ error: "A valid server key is required." }, 401);
    try {
      return c.json({ ok: true, removed: await purgeExpired(sql, config.retentionMonths) });
    } catch (error) {
      return fail(c, "purge", error);
    }
  });

  app.get("/api/groups", async (c) => {
    if (!serverKey(c, config)) return c.json({ error: "A valid server key is required." }, 401);
    const status = c.req.query("status");
    if (status && !GROUP_STATUSES.includes(status as GroupStatus)) {
      return c.json({ error: `status must be one of: ${GROUP_STATUSES.join(", ")}.` }, 400);
    }
    try {
      return c.json({ groups: await listGroups(sql, status as GroupStatus | undefined) });
    } catch (error) {
      return fail(c, "groups", error);
    }
  });

  // The admin screen. Browsers send basic-auth credentials on their own, so form posts
  // must also come from this site (csrf) to stop another page posting on your behalf.
  const admin = new Hono();
  admin.use("*", secureHeaders());
  admin.use("*", basicAuth({ username: "admin", password: config.adminPassword, realm: "Rebound" }));
  admin.use("*", csrf());

  admin.get("/", async (c) => {
    const status = c.req.query("status");
    const filter = GROUP_STATUSES.includes(status as GroupStatus) ? (status as GroupStatus) : undefined;
    const [groups, counts] = await Promise.all([listGroups(sql, filter), totals(sql)]);
    const forgotten = c.req.query("forgotten");
    return c.html(
      adminPage({
        groups,
        counts,
        filter,
        saved: c.req.query("saved") === "1",
        forgotten: forgotten === undefined ? null : Number(forgotten) || 0,
      }),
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
    const back = typeof form.back === "string" && GROUP_STATUSES.includes(form.back as GroupStatus) ? form.back : "";
    return c.redirect(`/admin?saved=1${back ? `&status=${back}` : ""}#g-${id}`, 303);
  });
  admin.post("/signups/:id/apart", async (c) => {
    const id = c.req.param("id");
    if (!UUID.test(id)) return c.text("That account isn't valid.", 400);
    const found = await keepApart(sql, id);
    if (!found) return c.text("That account no longer exists.", 404);
    return c.redirect("/admin?saved=1", 303);
  });

  admin.post("/forget", async (c) => {
    const form = await c.req.parseBody();
    const parsed = forgetSchema.safeParse({ account_id: form.account_id });
    if (!parsed.success) return c.text("Enter the account id from your product.", 400);
    const removed = await forgetAccount(sql, parsed.data.account_id);
    return c.redirect(`/admin?forgotten=${removed}`, 303);
  });
  app.route("/admin", admin);

  return app;
}
