import { z } from "zod";

/**
 * Plan builder: turns the features each group of free accounts actually uses into
 * suggested plans. Pure functions only.
 */

export const FEATURE_NAME = /^[a-z0-9][a-z0-9_.-]{0,47}$/;

export const featureSchema = z.string().trim().toLowerCase().regex(FEATURE_NAME);

const ACRONYMS = new Set(["api", "sso", "csv", "pdf", "ai", "crm", "seo"]);

/** "background_removal" -> "Background removal", "api" -> "API". */
export function featureLabel(key: string): string {
  const words = key.split(/[_.-]+/).filter(Boolean);
  return words
    .map((w, i) => {
      if (ACRONYMS.has(w)) return w.toUpperCase();
      return i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w;
    })
    .join(" ");
}

/** A feature-usage map from the database, with anything malformed dropped. */
export function usageMap(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const n = typeof v === "number" ? v : Number(v);
    if (FEATURE_NAME.test(k) && Number.isFinite(n) && n > 0) out[k] = n;
  }
  return out;
}

/**
 * The few features that make up most of a group's use: the most-used features until
 * they add up to `share` of all use, at most `max` of them.
 */
export function coreFeatures(usage: Record<string, number>, share = 0.8, max = 4): string[] {
  const entries = Object.entries(usage).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const total = entries.reduce((s, [, n]) => s + n, 0);
  if (total === 0) return [];
  const core: string[] = [];
  let sum = 0;
  for (const [k, n] of entries) {
    core.push(k);
    sum += n;
    if (sum / total >= share || core.length >= max) break;
  }
  return core.sort();
}

const CHARM = [5, 9, 12, 15, 19, 24, 29, 39, 49, 59, 79, 99, 129, 149, 199, 249, 299, 399, 499];

/** The nearest everyday price point: 10.3 -> 9, 21 -> 19. */
export function charmPrice(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return CHARM[0]!;
  let best = CHARM[0]!;
  for (const p of CHARM) if (Math.abs(p - value) < Math.abs(best - value)) best = p;
  return best;
}

export type PlanGroup = {
  id: string;
  feature_usage: unknown;
  non_conversion_cause: string | null;
};

export type FeatureStat = { feature: string; groups: number; uses: number };

/** How many groups use each feature, and how often, most widely used first. */
export function featureStats(groups: PlanGroup[]): FeatureStat[] {
  const map = new Map<string, FeatureStat>();
  for (const g of groups) {
    for (const [feature, uses] of Object.entries(usageMap(g.feature_usage))) {
      const s = map.get(feature) ?? { feature, groups: 0, uses: 0 };
      s.groups += 1;
      s.uses += uses;
      map.set(feature, s);
    }
  }
  return [...map.values()].sort((a, b) => b.groups - a.groups || b.uses - a.uses);
}

export type PlanSuggestion = {
  name: string;
  features: string[];
  monthlyPrice: number;
  /** Ids of the groups whose core features all fit in this plan. */
  groupIds: string[];
  estimatedMonthly: number;
};

/** Groups that will not pay at any price are left out of every suggestion. */
const NEVER_PAYS = "zero willingness-to-pay";

const NAMES = ["Essentials", "Starter", "Lite"];

/** Groups whose core features all fit inside `features`. */
export function groupsFitting(groups: PlanGroup[], features: string[]): PlanGroup[] {
  const set = new Set(features);
  return groups.filter((g) => {
    if (g.non_conversion_cause === NEVER_PAYS) return false;
    const core = coreFeatures(usageMap(g.feature_usage));
    return core.length > 0 && core.every((f) => set.has(f));
  });
}

/**
 * Suggested plans: each distinct set of core features is a candidate, priced by how much
 * of the product it covers, and ranked by the revenue it could bring in. A candidate that
 * covers every feature is the plan you already sell, so it is skipped.
 */
export function suggestPlans(
  groups: PlanGroup[],
  currentMonthlyPrice: number,
  limit = 3,
): PlanSuggestion[] {
  const catalog = featureStats(groups).map((s) => s.feature);
  if (catalog.length === 0) return [];
  const candidates = new Map<string, string[]>();
  for (const g of groups) {
    if (g.non_conversion_cause === NEVER_PAYS) continue;
    const core = coreFeatures(usageMap(g.feature_usage));
    if (core.length === 0 || core.length >= catalog.length) continue;
    candidates.set(core.join(","), core);
  }

  const scored = [...candidates.values()].map((features) => {
    const fitting = groupsFitting(groups, features);
    const coverage = Math.max(0.3, features.length / catalog.length);
    const monthlyPrice = charmPrice(Math.max(1, currentMonthlyPrice) * coverage);
    return {
      features,
      monthlyPrice,
      groupIds: fitting.map((g) => g.id),
      estimatedMonthly: fitting.length * monthlyPrice,
    };
  });

  scored.sort(
    (a, b) =>
      b.estimatedMonthly - a.estimatedMonthly ||
      a.features.length - b.features.length ||
      a.features.join().localeCompare(b.features.join()),
  );

  // Skip a candidate when an earlier one already reaches exactly the same groups.
  const picked: typeof scored = [];
  for (const c of scored) {
    const key = c.groupIds.slice().sort().join();
    if (picked.some((p) => p.groupIds.slice().sort().join() === key)) continue;
    picked.push(c);
    if (picked.length >= limit) break;
  }
  return picked.map((c, i) => ({ ...c, name: NAMES[i] ?? `Plan ${i + 1}` }));
}

/* ---------------------------------------------------------------- Stripe */

/** "test" or "live" for a Stripe secret or restricted key, otherwise null. */
export function stripeKeyMode(key: string): "test" | "live" | null {
  const m = /^(sk|rk)_(test|live)_[A-Za-z0-9]{10,}$/.exec(key.trim());
  return m ? (m[2] as "test" | "live") : null;
}

export const connectStripeSchema = z.object({
  key: z
    .string()
    .trim()
    .max(300)
    .refine(
      (k) => stripeKeyMode(k) !== null,
      "That doesn't look like a Stripe secret or restricted key.",
    ),
});

export const createPlanSchema = z.object({
  name: z.string().trim().min(1, "Give the plan a name.").max(80),
  description: z.string().trim().max(500).default(""),
  features: z.array(featureSchema).min(1).max(20),
  monthly_price: z.number().min(1, "The price must be at least 1.").max(100_000),
  /** The name and price came from the AI, even if a person changed them. */
  ai_written: z.boolean().default(false),
});

export type CreatePlanInput = z.infer<typeof createPlanSchema>;

/** Currencies Stripe counts in whole units: ¥1990 is sent as 1990. */
const ZERO_DECIMAL = new Set(["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "VND", "VUV", "XAF", "XOF", "XPF"]);
/** Currencies Stripe counts in thousandths, whose last digit must be 0. */
const THREE_DECIMAL = new Set(["BHD", "JOD", "KWD", "OMR", "TND"]);
/** Whole units Stripe still takes as hundredths, ending in 00. */
const WHOLE_IN_HUNDREDTHS = new Set(["ISK", "UGX"]);

/** Stripe takes amounts in the currency's smallest unit: €19.90 -> 1990, ¥1990 -> 1990. */
export function toMinorUnits(amount: number, currency: string): number {
  const code = currency.toUpperCase();
  if (ZERO_DECIMAL.has(code)) return Math.round(amount);
  if (WHOLE_IN_HUNDREDTHS.has(code)) return Math.round(amount) * 100;
  if (THREE_DECIMAL.has(code)) return Math.round(Math.round(amount * 1000) / 10) * 10;
  return Math.round(amount * 100);
}

/** Form-encodes nested Stripe parameters: { a: { b: 1 } } -> "a[b]=1". */
export function stripeForm(params: Record<string, unknown>): string {
  const pairs: string[] = [];
  const walk = (prefix: string, value: unknown) => {
    if (value === undefined || value === null) return;
    if (Array.isArray(value)) {
      value.forEach((v, i) => walk(`${prefix}[${i}]`, v));
    } else if (typeof value === "object") {
      for (const [k, v] of Object.entries(value as Record<string, unknown>))
        walk(`${prefix}[${k}]`, v);
    } else {
      pairs.push(`${encodeURIComponent(prefix)}=${encodeURIComponent(String(value))}`);
    }
  };
  for (const [k, v] of Object.entries(params)) walk(k, v);
  return pairs.join("&");
}
