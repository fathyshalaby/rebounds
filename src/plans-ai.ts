/**
 * AI polish for suggested plans, through the same OpenAI-compatible endpoint as
 * explanations (REBOUND_AI_*). The model sees only feature names, counts and prices:
 * never accounts, emails or anything a person typed. It may rename and reprice a plan and
 * explain it; it can't add or remove features.
 */
import { AiError, chatJson, type AiSettings } from "./ai.js";
import { charmPrice, featureLabel, type FeatureStat, type PlanSuggestion } from "./plans.js";

export type RefinedPlan = PlanSuggestion & { description: string; rationale: string };

const SYSTEM_PROMPT = `You help a software company's finance and revenue leaders turn free users who keep making new accounts into paying customers.

You get the company's current price, how many groups of free accounts use each feature, and a list of candidate plans, each with the features it includes, how many groups it fits and a starting price.

For each candidate, in the same order:
- name: a short, plain plan name a customer would understand (max 24 characters, no emoji, not "Pro" or "Premium" if a cheaper plan is implied).
- monthly_price: a fair monthly price in the same currency. Usually below the current price because the plan has fewer features. Use everyday price points like 9, 12, 19, 29.
- description: one sentence a customer would read on a pricing page.
- rationale: two or three short sentences for a CFO in plain words: who this is for, why they haven't paid yet, and why this price. No jargon, no hype, no talk of fraud, abuse or detection.`;

export function buildPlanPrompt(
  suggestions: PlanSuggestion[],
  stats: FeatureStat[],
  currentMonthly: number,
  currency: string,
) {
  const lines = [
    `Current plan: ${currentMonthly} ${currency.toUpperCase()} per month, all features included.`,
    `Feature use across groups of free accounts:`,
    ...stats.map(
      (s) => `- ${featureLabel(s.feature)}: used by ${s.groups} groups, ${s.uses} times`,
    ),
    `Candidates:`,
    ...suggestions.map(
      (s, i) =>
        `${i + 1}. features: ${s.features.map(featureLabel).join(", ")}; fits ${s.groupIds.length} groups; starting price ${s.monthlyPrice}`,
    ),
  ];
  return lines.join("\n");
}

type AiPlan = { name: string; monthly_price: number; description: string; rationale: string };

/** Applies the model's answer, keeping the features and fitting groups we computed. */
export function mergeRefinement(
  suggestions: PlanSuggestion[],
  plans: AiPlan[],
  currentMonthly: number,
): RefinedPlan[] {
  const ceiling = Math.max(5, currentMonthly * 3);
  return suggestions.map((s, i) => {
    const ai = plans[i];
    const price =
      ai && Number.isFinite(ai.monthly_price) && ai.monthly_price > 0
        ? Math.min(ceiling, Math.round(ai.monthly_price * 100) / 100)
        : charmPrice(s.monthlyPrice);
    const name = ai?.name?.trim().slice(0, 40) || s.name;
    return {
      ...s,
      name,
      monthlyPrice: price,
      estimatedMonthly: s.groupIds.length * price,
      description: ai?.description?.trim().slice(0, 300) ?? "",
      rationale: ai?.rationale?.trim().slice(0, 800) ?? "",
    };
  });
}

const RESPONSE_FORMAT = {
  type: "json_schema",
  json_schema: {
    name: "plan_suggestions",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        plans: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            properties: {
              name: { type: "string" },
              monthly_price: { type: "number" },
              description: { type: "string" },
              rationale: { type: "string" },
            },
            required: ["name", "monthly_price", "description", "rationale"],
          },
        },
      },
      required: ["plans"],
    },
  },
} as const;

export async function refinePlans(
  ai: AiSettings,
  suggestions: PlanSuggestion[],
  stats: FeatureStat[],
  currentMonthly: number,
  currency: string,
): Promise<RefinedPlan[]> {
  if (suggestions.length === 0) return [];
  const raw = await chatJson(
    ai,
    [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildPlanPrompt(suggestions, stats, currentMonthly, currency) },
    ],
    RESPONSE_FORMAT,
  );
  let parsed: { plans?: AiPlan[] };
  try {
    parsed = JSON.parse(raw) as { plans?: AiPlan[] };
  } catch {
    throw new AiError("The AI's answer wasn't in the expected form. Try again, or choose a model that supports structured answers.");
  }
  return mergeRefinement(suggestions, Array.isArray(parsed.plans) ? parsed.plans : [], currentMonthly);
}
