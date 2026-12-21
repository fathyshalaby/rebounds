import { z } from "zod";

import { stripeKeyMode } from "./plans.js";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  REBOUND_PUBLIC_KEY: z.string().min(8, "REBOUND_PUBLIC_KEY must be at least 8 characters."),
  REBOUND_SERVER_KEY: z.string().min(32, "REBOUND_SERVER_KEY must be at least 32 characters."),
  REBOUND_ADMIN_PASSWORD: z.string().min(12, "REBOUND_ADMIN_PASSWORD must be at least 12 characters."),
  REBOUND_SECRET: z.string().min(32, "REBOUND_SECRET must be at least 32 characters."),
  REBOUND_TRUST_PROXY: z.enum(["true", "false", "1", "0", ""]).default("false"),
  REBOUND_AI_URL: z.string().trim().url("REBOUND_AI_URL must be a web address, such as https://api.openai.com/v1.").default("https://api.openai.com/v1"),
  REBOUND_AI_KEY: z.string().trim().default(""),
  REBOUND_AI_MODEL: z.string().trim().min(1).default("gpt-4o-mini"),
  REBOUND_STRIPE_KEY: z
    .string()
    .trim()
    .default("")
    .refine((k) => k === "" || stripeKeyMode(k) !== null, "REBOUND_STRIPE_KEY must be a Stripe secret key (sk_...) or restricted key (rk_...)."),
  REBOUND_RETENTION_MONTHS: z.coerce.number().int().min(1, "REBOUND_RETENTION_MONTHS must be 1 to 120.").max(120, "REBOUND_RETENTION_MONTHS must be 1 to 120.").default(13),
});

export type Config = {
  databaseUrl: string;
  port: number;
  publicKey: string;
  serverKey: string;
  adminPassword: string;
  secret: string;
  /** Read the visitor's address from X-Forwarded-For / X-Real-IP (only behind your own proxy). */
  trustProxy: boolean;
  /** Sign-ups not seen for this many months are deleted. */
  retentionMonths: number;
  /** An OpenAI-compatible endpoint for explanations. With no key, explanations are switched off. */
  aiUrl: string;
  aiKey: string;
  aiModel: string;
  /** Your own Stripe secret or restricted key, for creating plans. Empty: the button explains how to connect. */
  stripeKey: string;
};

/** Reads settings from the environment and says plainly which one is missing or too short. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => {
        const name = String(issue.path[0] ?? "setting");
        return env[name] === undefined || env[name] === "" ? `- ${name} is missing.` : `- ${issue.message}`;
      })
      .join("\n");
    throw new Error(`Rebound can't start:\n${problems}\nRun \`npm run keys\` for fresh keys.`);
  }
  const c = parsed.data;
  if (c.REBOUND_PUBLIC_KEY === c.REBOUND_SERVER_KEY) {
    throw new Error("Rebound can't start: the public and server keys must be different.");
  }
  return {
    databaseUrl: c.DATABASE_URL,
    port: c.PORT,
    publicKey: c.REBOUND_PUBLIC_KEY,
    serverKey: c.REBOUND_SERVER_KEY,
    adminPassword: c.REBOUND_ADMIN_PASSWORD,
    secret: c.REBOUND_SECRET,
    trustProxy: c.REBOUND_TRUST_PROXY === "true" || c.REBOUND_TRUST_PROXY === "1",
    retentionMonths: c.REBOUND_RETENTION_MONTHS,
    aiUrl: c.REBOUND_AI_URL,
    aiKey: c.REBOUND_AI_KEY,
    aiModel: c.REBOUND_AI_MODEL,
    stripeKey: c.REBOUND_STRIPE_KEY,
  };
}
