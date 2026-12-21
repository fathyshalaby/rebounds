/**
 * The instructions Rebound gives the AI, and the checks on what comes back. Kept apart from
 * the network call so they can be read, versioned and tested on their own.
 *
 * Privacy rule: a prompt carries the shape of a group (counts, dates, how its accounts are
 * linked), the customer's prices and the customer's own one-line product description.
 * Never emails, names, account IDs or browser tags. redact() is the last line of defence
 * for free text that should not hold any of those but might.
 */

export const DIAGNOSIS_PROMPT_VERSION = "2026-12-20.2";

export type ClusterShape = {
  label: string;
  account_count: number;
  first_seen: string;
  last_seen: string;
  confidence: number;
  lifetime_credits: number;
  signal_summary: string;
  activity_window: string | null;
  evidence: unknown;
  inferred_plan: string | null;
};

export type Pricing = { monthly: number; annual: number; costPerFreeUser: number; currency?: string };

export type ProductContext = {
  company: string | null;
  product: string | null;
  summary: string | null;
  sender: string | null;
};

export const CATEGORIES = [
  "price-sensitive",
  "wrong plan shape",
  "single-feature user",
  "zero willingness-to-pay",
  "legitimate shared use",
] as const;

export const OFFER_TYPES = [
  "annual discount",
  "usage-based tier",
  "student/solo pricing",
  "team plan",
  "feature unlock",
  "throttle",
  "do nothing",
] as const;

export const DIAGNOSIS_SYSTEM_PROMPT = `You are the advisor inside Rebound. Rebound helps software companies turn people who keep opening new free accounts into paying customers. It treats repeat free accounts as a sign that someone values the product but hasn't been offered a plan that fits, not as fraud.

You receive the shape of one group of free accounts that probably belong to one person or one team, the company's prices, and, when given, a one-sentence description of the company's product. You never receive personal data and must never ask for it or guess at it.

Do four things:
1. diagnosis: in two to four short sentences, addressed to the company's founder or revenue lead as "you", explain the most likely reason this group hasn't paid. Use the evidence: number of accounts, how long they kept coming back, how many browsers, how busy they are. Say "this looks like" or "the pattern suggests". Never sound certain when the link confidence is below 0.85.
2. category: exactly one of the listed causes.
3. offer_type: exactly one recommendation. "do nothing" is a valid and sometimes correct answer, for example for legitimate shared use (a family or an office on one computer) or when nobody here will ever pay and an offer would be wasted. "throttle" only when the confidence is at least 0.85 and an offer clearly won't work.
4. offer_draft: the message the company could send in its own name. 60 to 110 words, warm, specific to the product and the plan you recommend, with a concrete next step. It must read as a well-timed offer. It must NEVER say or hint that anything was noticed, tracked or detected, and never mention accounts, sign-ups, browsers, devices, emails, resets, limits being worked around, or "again". Use the product's name if you have it. End with the line "— {{sender}}". If the recommendation is "do nothing", write one or two sentences to the founder explaining why no message should be sent instead.

confidence_note: one sentence on how sure you are and what would change your mind.

Write the diagnosis in plain English for a finance or revenue leader: no jargon, no hype. Write the draft in the language of the product description if it is clearly not English, otherwise English.`;

const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+/g;
const LONG_TOKEN = /\b(?:(?:rb|lt)_(?:pub|sec)_[a-f0-9]+|dev_[a-f0-9]{8,}|[a-f0-9]{24,})\b/gi;

/** Removes anything that looks like an email address, a key or a browser tag from free text. */
export function redact(text: string | null | undefined, max = 500) {
  return (text ?? "")
    .replace(EMAIL, "[email removed]")
    .replace(LONG_TOKEN, "[id removed]")
    .slice(0, max)
    .trim();
}

export function buildClusterPrompt(
  cluster: ClusterShape,
  pricing: Pricing,
  product?: ProductContext,
) {
  const currency = /^[A-Z]{3}$/.test(pricing.currency ?? "") ? pricing.currency : "EUR";
  const evidence = Array.isArray(cluster.evidence)
    ? (cluster.evidence as unknown[]).map((e) => redact(String(e), 200))
    : [];
  const lines = [
    product?.product || product?.company
      ? `Product: ${redact(product.product || product.company, 120)}${product.company && product.product ? ` by ${redact(product.company, 120)}` : ""}`
      : null,
    product?.summary ? `What it does: ${redact(product.summary, 300)}` : null,
    `Group: ${cluster.account_count} free accounts first seen ${cluster.first_seen}, last seen ${cluster.last_seen}.`,
    `Link confidence: ${cluster.confidence}`,
    `Lifetime usage credits consumed: ${cluster.lifetime_credits}`,
    `Activity window: ${redact(cluster.activity_window, 120) || "unknown"}`,
    `How the accounts are linked: ${evidence.join("; ") || "not recorded"}`,
    `Summary: ${redact(cluster.signal_summary, 400)}`,
    `Plan that would fit: ${redact(cluster.inferred_plan, 80) || "unknown"}`,
    `Current pricing: ${pricing.monthly} ${currency} per month or ${pricing.annual} ${currency} per year. A free user costs the company ${pricing.costPerFreeUser} ${currency} per month.`,
  ];
  return lines.filter((l): l is string => l !== null).join("\n");
}

/** Words an offer must not contain: they would tell the person they were noticed. */
const GIVEAWAYS = [
  /\baccounts?\b/i,
  /\bsign[- ]?ups?\b/i,
  /\bdetect(?:ed|ion)?\b/i,
  /\bnoticed\b/i,
  /\btrack(?:ed|ing)?\b/i,
  /\bdevices?\b/i,
  /\bbrowsers?\b/i,
  /\breset(?:s|ting)?\b/i,
  /\blimits?\b/i,
  /\bagain\b/i,
  /\bmultiple\b/i,
];

/** The giveaway words found in a draft, for a retry or a warning. Empty when the draft is fine. */
export function draftProblems(draft: string) {
  return GIVEAWAYS.map((re) => draft.match(re)?.[0]).filter((w): w is string => Boolean(w));
}

/** Puts the sender's name in place of the placeholder. */
export function finalizeDraft(draft: string, sender: string | null | undefined) {
  return draft.replace(/\{\{\s*sender\s*\}\}/g, sender?.trim() || "The team");
}

export function retryMessage(problems: string[]) {
  return `Your offer_draft uses words that would tell the person they were noticed: ${problems
    .map((p) => `"${p}"`)
    .join(
      ", ",
    )}. Rewrite the whole answer with an offer_draft that avoids them. Keep everything else the same.`;
}
