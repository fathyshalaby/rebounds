import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { z } from "zod";

/** Mail providers that ignore dots in the part before the @. */
const DOT_INSENSITIVE = new Set(["gmail.com", "googlemail.com"]);

/**
 * The address a mailbox really belongs to: lower-cased, without a "+tag" and,
 * for Gmail, without dots. "M.ax+trial2@Gmail.com" and "max@gmail.com" share one root.
 */
export function emailRoot(email: string): string | null {
  const value = email.trim().toLowerCase();
  const at = value.lastIndexOf("@");
  if (at <= 0 || at === value.length - 1) return null;
  let local = value.slice(0, at).split("+")[0] ?? "";
  let domain = value.slice(at + 1);
  if (DOT_INSENSITIVE.has(domain)) {
    local = local.replaceAll(".", "");
    domain = "gmail.com";
  }
  return local ? `${local}@${domain}` : null;
}

/** What the admin screen shows instead of an address: first letter and domain only. */
export function maskEmail(email: string): string | null {
  const value = email.trim().toLowerCase();
  const at = value.lastIndexOf("@");
  if (at <= 0 || at === value.length - 1) return null;
  return `${value.charAt(0)}•••@${value.slice(at + 1)}`;
}

/**
 * A salted, one-way fingerprint. Emails and browser ids are stored only in this form,
 * so the database can tell two sign-ups match without holding the address itself.
 */
export function fingerprint(secret: string, kind: "email" | "device" | "network" | "setup", value: string): string {
  return createHmac("sha256", secret).update(`${kind}:${value}`).digest("hex");
}

/** Compares two secrets without leaking how much of them matched. */
export function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const FEATURE_NAME = /^[a-z0-9][a-z0-9_.-]{0,47}$/;
export const GROUP_STATUSES = ["open", "contacted", "legitimate", "converted"] as const;
export type GroupStatus = (typeof GROUP_STATUSES)[number];

const key = z.string().trim().min(1).max(200);
const device = z.string().trim().min(1).max(128);

/** Coarse browser settings the snippet sends with a sign-up; never stored as they are. */
const setupSchema = z.object({
  tz: z.string().trim().max(64).optional(),
  lang: z.string().trim().max(35).optional(),
  screen: z.string().trim().regex(/^\d{2,5}x\d{2,5}$/).optional(),
});

export const signupSchema = z.object({
  key,
  account_id: z.string().trim().min(1).max(200),
  device,
  email: z.string().trim().max(320).optional(),
  setup: setupSchema.optional(),
});

export const forgetSchema = z.object({ account_id: z.string().trim().min(1).max(200) });

export const usageSchema = z.object({
  key,
  device,
  feature: z.string().trim().toLowerCase().regex(FEATURE_NAME),
});

export const paidSchema = z.object({
  account_id: z.string().trim().min(1).max(200),
  amount: z.number().min(0).max(1_000_000).optional(),
});

export const groupUpdateSchema = z.object({
  status: z.enum(GROUP_STATUSES),
  note: z.string().max(1000).optional(),
});

/** Fresh values for the four keys an install needs. */
export function newKeys() {
  return {
    REBOUND_PUBLIC_KEY: `rb_pub_${randomBytes(16).toString("hex")}`,
    REBOUND_SERVER_KEY: `rb_sec_${randomBytes(32).toString("hex")}`,
    REBOUND_ADMIN_PASSWORD: randomBytes(18).toString("base64url"),
    REBOUND_SECRET: randomBytes(32).toString("hex"),
  };
}
