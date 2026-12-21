/**
 * The few Stripe calls the plan builder makes, with the customer's own key.
 * The key stays on your server: it never reaches a browser.
 */
import { AI_METADATA } from "./ai-marking.js";
import { stripeForm, toMinorUnits, type CreatePlanInput } from "./plans.js";

const API = "https://api.stripe.com/v1";

type StripeError = { error?: { message?: string; type?: string; code?: string } };

async function call<T>(
  key: string,
  method: "GET" | "POST",
  path: string,
  params?: Record<string, unknown>,
  idempotencyKey?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${key}` };
  if (method === "POST") headers["Content-Type"] = "application/x-www-form-urlencoded";
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  let res: Response;
  try {
    res = await fetchImpl(`${API}${path}`, {
      method,
      headers,
      body: method === "POST" && params ? stripeForm(params) : null,
    });
  } catch {
    throw new Error("Couldn't reach Stripe. Try again in a moment.");
  }
  const body = (await res.json().catch(() => ({}))) as T & StripeError;
  if (!res.ok) throw new Error(stripeMessage(res.status, body));
  return body;
}

/** A plain-language reason for a failed Stripe call. */
export function stripeMessage(status: number, body: StripeError): string {
  if (status === 401) return "Stripe didn't accept that key. Check it and try again.";
  if (status === 403)
    return "This key can't do that. Give your restricted key write access to Products, Prices and Payment Links.";
  if (status === 429) return "Stripe is busy right now. Try again in a moment.";
  const detail = body.error?.message;
  return detail ? `Stripe said: ${detail}` : `Stripe returned an error (HTTP ${status}).`;
}

/** Checks that a key works and can read products. */
export async function verifyStripeKey(key: string, fetchImpl?: typeof fetch) {
  await call(key, "GET", "/products?limit=1", undefined, undefined, fetchImpl);
}

export type CreatedStripePlan = {
  productId: string;
  priceId: string;
  checkoutUrl: string | null;
  livemode: boolean;
};

/**
 * Creates the product with a monthly price, then a payment link for it. The payment link
 * is a bonus: if the key can't create one, the plan still counts as created.
 */
export async function createStripePlan(
  key: string,
  plan: Omit<CreatePlanInput, "ai_written"> & { ai_written?: boolean; currency: string; featureLabels: string[] },
  idempotencyKey: string,
  fetchImpl?: typeof fetch,
): Promise<CreatedStripePlan> {
  const description =
    plan.description || `Includes ${plan.featureLabels.join(", ")}.`.slice(0, 500);
  const product = await call<{
    id: string;
    livemode: boolean;
    default_price: { id: string } | string | null;
  }>(
    key,
    "POST",
    "/products",
    {
      name: plan.name,
      description,
      metadata: {
        created_by: "rebound",
        features: plan.features.join(",").slice(0, 500),
        ...(plan.ai_written && AI_METADATA),
      },
      default_price_data: {
        currency: plan.currency,
        unit_amount: toMinorUnits(plan.monthly_price, plan.currency),
        recurring: { interval: "month" },
      },
      expand: ["default_price"],
    },
    `${idempotencyKey}-product`,
    fetchImpl,
  );
  const priceId =
    typeof product.default_price === "string" ? product.default_price : product.default_price?.id;
  if (!priceId) throw new Error("Stripe created the product but returned no price.");

  let checkoutUrl: string | null = null;
  try {
    const link = await call<{ url: string }>(
      key,
      "POST",
      "/payment_links",
      { line_items: [{ price: priceId, quantity: 1 }], metadata: { created_by: "rebound" } },
      `${idempotencyKey}-link`,
      fetchImpl,
    );
    checkoutUrl = link.url?.startsWith("https://") ? link.url : null;
  } catch {
    checkoutUrl = null;
  }
  return { productId: product.id, priceId, checkoutUrl, livemode: product.livemode };
}
