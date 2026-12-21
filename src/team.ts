import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";

import { z } from "zod";

import type { Config } from "./config.js";
import type { Sql } from "./db.js";
import { sameSecret } from "./signals.js";
import type { ProductId } from "./store.js";

/** The owner signs in as "admin" with REBOUND_ADMIN_PASSWORD; teammates are admins or members. */
export type Role = "owner" | "admin" | "member";
export type TeamRole = Exclude<Role, "owner">;
export const TEAM_ROLES: readonly TeamRole[] = ["admin", "member"];

export type SignedIn = { name: string; role: Role };

/** Owners and admins manage settings, keys, the team and deletion requests. Only the owner hands out roles. */
export function allowed(who: SignedIn, needs: Role): boolean {
  if (needs === "owner") return who.role === "owner";
  if (needs === "admin") return who.role !== "member";
  return true;
}

export const userSchema = z.object({
  name: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9._-]{1,39}$/)
    .refine((name) => name !== "admin"),
  role: z.enum(["admin", "member"]),
});

export const productSchema = z.object({ name: z.string().trim().min(1).max(80) });

// scrypt's defaults (N=16384, r=8, p=1) take tens of milliseconds: slow enough to make
// guessing expensive, fast enough for a sign-in on every admin page.
function scrypt(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCallback(password, salt, 32, (error, key) => (error ? reject(error) : resolve(key))),
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("hex")}$${(await scrypt(password, salt)).toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = await scrypt(password, Buffer.from(salt, "hex"));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** A password for a new teammate, shown once. */
export function newPassword(): string {
  return randomBytes(15).toString("base64url");
}

// Checked against when the name is unknown, so a wrong name takes as long as a wrong password.
const DECOY = `scrypt$${"0".repeat(32)}$${"0".repeat(64)}`;

export async function signIn(sql: Sql, config: Config, name: string, password: string): Promise<SignedIn | null> {
  if (name === "admin") return sameSecret(password, config.adminPassword) ? { name, role: "owner" } : null;
  const [user] = await sql`select name, password_hash, role from users where name = ${name}`;
  const ok = await verifyPassword(password, (user?.password_hash as string | undefined) ?? DECOY);
  return ok && user ? { name: user.name as string, role: user.role as TeamRole } : null;
}

export type TeamMember = { id: string; name: string; role: TeamRole; createdAt: Date };

export async function listUsers(sql: Sql): Promise<TeamMember[]> {
  const rows = await sql`select id, name, role, created_at from users order by created_at`;
  return rows.map((r) => ({ id: r.id as string, name: r.name as string, role: r.role as TeamRole, createdAt: r.created_at as Date }));
}

/** Adds a teammate. Returns their password, shown once, or "taken" when the name is in use. */
export async function addUser(sql: Sql, name: string, role: TeamRole): Promise<{ password: string } | "taken"> {
  const password = newPassword();
  const rows = await sql`
    insert into users (name, password_hash, role) values (${name}, ${await hashPassword(password)}, ${role})
    on conflict (name) do nothing returning id`;
  return rows.length > 0 ? { password } : "taken";
}

export async function userRole(sql: Sql, id: string): Promise<TeamRole | null> {
  const [row] = await sql`select role from users where id = ${id}`;
  return (row?.role as TeamRole | undefined) ?? null;
}

export async function setRole(sql: Sql, id: string, role: TeamRole): Promise<boolean> {
  return (await sql`update users set role = ${role} where id = ${id} returning id`).length > 0;
}

export async function removeUser(sql: Sql, id: string): Promise<boolean> {
  return (await sql`delete from users where id = ${id} returning id`).length > 0;
}

/** Gives a teammate a new password, shown once. */
export async function resetPassword(sql: Sql, id: string): Promise<{ name: string; password: string } | null> {
  const password = newPassword();
  const [row] = await sql`update users set password_hash = ${await hashPassword(password)} where id = ${id} returning name`;
  return row ? { name: row.name as string, password } : null;
}

// Products

export const MAX_PRODUCTS = 20;

export type Product = { id: string; name: string; publicKey: string; createdAt: Date };
export type ProductKeys = { publicKey: string; serverKey: string };

/** Server keys are kept only as a SHA-256 fingerprint: they are long and random, so no salt is needed. */
export function keyHash(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

function productKeys(): ProductKeys {
  return {
    publicKey: `rb_pub_${randomBytes(16).toString("hex")}`,
    serverKey: `rb_sec_${randomBytes(32).toString("hex")}`,
  };
}

export async function listProducts(sql: Sql): Promise<Product[]> {
  const rows = await sql`select id, name, public_key, created_at from products order by created_at`;
  return rows.map((r) => ({ id: r.id as string, name: r.name as string, publicKey: r.public_key as string, createdAt: r.created_at as Date }));
}

/** Adds a product with fresh keys, shown once. Returns "limit" when 20 already exist. */
export async function createProduct(sql: Sql, name: string): Promise<(ProductKeys & { id: string }) | "limit"> {
  const keys = productKeys();
  try {
    const [row] = await sql`
      insert into products (name, public_key, server_key_hash) values (${name}, ${keys.publicKey}, ${keyHash(keys.serverKey)})
      returning id`;
    return { id: row!.id as string, ...keys };
  } catch (error) {
    if ((error as { code?: string }).code === "23514") return "limit";
    throw error;
  }
}

/** Replaces both of a product's keys. The old ones stop working at once. */
export async function rotateProductKeys(sql: Sql, id: string): Promise<(ProductKeys & { name: string }) | null> {
  const keys = productKeys();
  const [row] = await sql`
    update products set public_key = ${keys.publicKey}, server_key_hash = ${keyHash(keys.serverKey)}
    where id = ${id} returning name`;
  return row ? { name: row.name as string, ...keys } : null;
}

/** Deletes a product with all its sign-ups and groups. */
export async function deleteProduct(sql: Sql, id: string): Promise<boolean> {
  return (await sql`delete from products where id = ${id} returning id`).length > 0;
}

/** Which product a public key belongs to, or null when it's no product's key. */
export async function resolvePublicKey(sql: Sql, config: Config, key: string): Promise<{ productId: ProductId } | null> {
  if (sameSecret(key, config.publicKey)) return { productId: null };
  if (!key.startsWith("rb_pub_")) return null;
  const [row] = await sql`select id from products where public_key = ${key}`;
  return row ? { productId: row.id as string } : null;
}

/** Which product a server key belongs to, or null when it's no product's key. */
export async function resolveServerKey(sql: Sql, config: Config, key: string): Promise<{ productId: ProductId } | null> {
  if (!key) return null;
  if (sameSecret(key, config.serverKey)) return { productId: null };
  if (!key.startsWith("rb_sec_")) return null;
  const [row] = await sql`select id from products where server_key_hash = ${keyHash(key)}`;
  return row ? { productId: row.id as string } : null;
}
