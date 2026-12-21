import { readFileSync } from "node:fs";

import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { csrf } from "hono/csrf";
import { secureHeaders } from "hono/secure-headers";

import { getConnInfo } from "@hono/node-server/conninfo";

import { adminPage, productsPage, teamPage } from "./admin.js";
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

export function createApp(sql: Sql, config: Config) {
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
    const product = await resolvePublicKey(sql, config, key).catch(() => undefined);
    if (product === undefined) return fail(c, "signup", "key lookup failed");
    if (!product) return c.json({ error: "Unknown key." }, 404);
    const root = email ? emailRoot(email) : null;
    // The address and the browser settings are cut down, then fingerprinted: neither is kept.
    const network = networkOf(clientIp(c.req.raw.headers, socketAddress(c), config.trustProxy));
    const settings = browserSetup(c.req.header("user-agent"), setup);
    const masked = (email ? maskEmail(email) : null) ?? "hidden";
    try {
      await recordSignup(sql, {
        productId: product.productId,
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
    try {
      const product = await resolvePublicKey(sql, config, parsed.data.key);
      if (!product) return c.json({ error: "Unknown key." }, 404);
      await recordFeatureUse(sql, product.productId, fingerprint(config.secret, "device", parsed.data.device), parsed.data.feature);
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

  admin.get("/", async (c) => {
    const status = c.req.query("status");
    const filter = GROUP_STATUSES.includes(status as GroupStatus) ? (status as GroupStatus) : undefined;
    const products = await listProducts(sql);
    const product = productChoice(c.req.query("product"), products);
    const productId = productIdOf(product);
    const [groups, counts] = await Promise.all([listGroups(sql, { status: filter, productId }), totals(sql, productId)]);
    const forgotten = c.req.query("forgotten");
    return c.html(
      adminPage({
        who: c.get("who"),
        groups,
        counts,
        filter,
        product,
        products,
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
    const back = new URLSearchParams({ saved: "1" });
    if (typeof form.back === "string" && GROUP_STATUSES.includes(form.back as GroupStatus)) back.set("status", form.back);
    if (typeof form.product === "string" && (form.product === "main" || UUID.test(form.product))) back.set("product", form.product);
    return c.redirect(`/admin?${back.toString()}#g-${id}`, 303);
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
  app.route("/admin", admin);

  return app;
}
