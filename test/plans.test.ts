import { describe, expect, it, vi } from "vitest";

import {
  charmPrice,
  connectStripeSchema,
  coreFeatures,
  createPlanSchema,
  featureLabel,
  featureStats,
  groupsFitting,
  stripeForm,
  stripeKeyMode,
  suggestPlans,
  toMinorUnits,
  usageMap,
  type PlanGroup,
} from "../src/plans.js";
import { mergeRefinement } from "../src/plans-ai.js";
import { usageSchema } from "../src/signals.js";
import { createStripePlan, stripeMessage } from "../src/stripe.js";

// The demo groups seeded by the plan-builder migration.
const DEMO: PlanGroup[] = [
  {
    id: "a3f",
    non_conversion_cause: "price-sensitive",
    feature_usage: { upscale: 210, exports: 120, templates: 60 },
  },
  {
    id: "7bd",
    non_conversion_cause: "wrong plan shape",
    feature_usage: { team_workspace: 300, exports: 220, brand_kits: 140, templates: 90 },
  },
  {
    id: "c19",
    non_conversion_cause: "price-sensitive",
    feature_usage: { upscale: 90, background_removal: 70, exports: 50 },
  },
  { id: "e42", non_conversion_cause: "single-feature user", feature_usage: { upscale: 940 } },
  {
    id: "9aa",
    non_conversion_cause: "zero willingness-to-pay",
    feature_usage: { upscale: 400, background_removal: 380, exports: 300, api: 200 },
  },
  {
    id: "5f0",
    non_conversion_cause: "legitimate shared use",
    feature_usage: { team_workspace: 200, exports: 160, brand_kits: 150, api: 40 },
  },
  {
    id: "2d8",
    non_conversion_cause: "price-sensitive",
    feature_usage: { upscale: 150, exports: 110, templates: 80 },
  },
  {
    id: "b71",
    non_conversion_cause: "wrong plan shape",
    feature_usage: { upscale: 300, api: 260, exports: 90 },
  },
];

describe("feature names", () => {
  it("reads like plain words", () => {
    expect(featureLabel("background_removal")).toBe("Background removal");
    expect(featureLabel("api")).toBe("API");
    expect(featureLabel("csv-export")).toBe("CSV export");
  });

  it("drops malformed usage entries", () => {
    expect(usageMap({ exports: 3, "Bad Name": 2, api: "4", zero: 0, neg: -1 })).toEqual({
      exports: 3,
      api: 4,
    });
    expect(usageMap(null)).toEqual({});
    expect(usageMap([1, 2])).toEqual({});
  });

  it("accepts short lowercase names from the browser and rejects anything else", () => {
    const key = `rb_pub_${"a".repeat(32)}`;
    expect(usageSchema.parse({ key, device: "d", feature: "  Exports " }).feature).toBe("exports");
    expect(usageSchema.safeParse({ key, device: "d", feature: "<script>" }).success).toBe(false);
    expect(usageSchema.safeParse({ key, device: "d", feature: "x".repeat(49) }).success).toBe(
      false,
    );
  });
});

describe("coreFeatures", () => {
  it("keeps the features that make up most of the use", () => {
    expect(coreFeatures({ upscale: 210, exports: 120, templates: 60 })).toEqual([
      "exports",
      "upscale",
    ]);
    expect(coreFeatures({ upscale: 940 })).toEqual(["upscale"]);
    expect(coreFeatures({})).toEqual([]);
  });

  it("stops at four features", () => {
    expect(coreFeatures({ a: 1, b: 1, c: 1, d: 1, e: 1, f: 1 })).toHaveLength(4);
  });
});

describe("charmPrice", () => {
  it("rounds to everyday price points", () => {
    expect(charmPrice(10.3)).toBe(9);
    expect(charmPrice(21)).toBe(19);
    expect(charmPrice(0)).toBe(5);
    expect(charmPrice(Number.NaN)).toBe(5);
  });
});

describe("suggestPlans", () => {
  const plans = suggestPlans(DEMO, 24);

  it("suggests smaller plans built from what groups actually use", () => {
    expect(plans.length).toBeGreaterThan(0);
    expect(plans.length).toBeLessThanOrEqual(3);
    for (const p of plans) {
      expect(p.features.length).toBeLessThan(featureStats(DEMO).length);
      expect(p.monthlyPrice).toBeLessThan(24);
      expect(p.estimatedMonthly).toBe(p.groupIds.length * p.monthlyPrice);
    }
    expect(plans[0]!.name).toBe("Essentials");
  });

  it("ranks the plan that could bring in the most first", () => {
    const totals = plans.map((p) => p.estimatedMonthly);
    expect([...totals].sort((a, b) => b - a)).toEqual(totals);
  });

  it("never counts groups that won't pay at any price", () => {
    for (const p of plans) expect(p.groupIds).not.toContain("9aa");
    expect(
      groupsFitting(DEMO, ["upscale", "background_removal", "exports", "api"]).map((g) => g.id),
    ).not.toContain("9aa");
  });

  it("includes the single-feature group in a plan built around that feature", () => {
    expect(plans.some((p) => p.features.includes("upscale") && p.groupIds.includes("e42"))).toBe(
      true,
    );
  });

  it("has nothing to suggest without usage", () => {
    expect(suggestPlans([{ id: "x", non_conversion_cause: null, feature_usage: {} }], 24)).toEqual(
      [],
    );
  });
});

describe("AI refinement", () => {
  const base = suggestPlans(DEMO, 24);

  it("keeps our features and groups, takes the name and price", () => {
    const refined = mergeRefinement(
      base,
      [
        {
          name: "Creator",
          monthly_price: 12,
          description: "For solo creators.",
          rationale: "They use three features.",
        },
      ],
      24,
    );
    expect(refined[0]!.name).toBe("Creator");
    expect(refined[0]!.monthlyPrice).toBe(12);
    expect(refined[0]!.features).toEqual(base[0]!.features);
    expect(refined[0]!.estimatedMonthly).toBe(base[0]!.groupIds.length * 12);
  });

  it("caps an absurd price and falls back when the model skips a plan", () => {
    const refined = mergeRefinement(
      base,
      [{ name: "X", monthly_price: 100000, description: "", rationale: "" }],
      24,
    );
    expect(refined[0]!.monthlyPrice).toBe(72);
    if (base[1]) expect(refined[1]!.name).toBe(base[1].name);
  });
});

describe("Stripe helpers", () => {
  it("recognises secret and restricted keys and their mode", () => {
    expect(stripeKeyMode("sk_test_1234567890abc")).toBe("test");
    expect(stripeKeyMode("rk_live_1234567890abc")).toBe("live");
    expect(stripeKeyMode("pk_live_1234567890abc")).toBeNull();
    expect(stripeKeyMode("whsec_123")).toBeNull();
    expect(connectStripeSchema.safeParse({ key: "pk_test_1234567890abc" }).success).toBe(false);
  });

  it("form-encodes nested parameters", () => {
    expect(
      decodeURIComponent(
        stripeForm({
          name: "Essentials",
          default_price_data: { unit_amount: 1900, recurring: { interval: "month" } },
          expand: ["default_price"],
        }),
      ),
    ).toBe(
      "name=Essentials&default_price_data[unit_amount]=1900&default_price_data[recurring][interval]=month&expand[0]=default_price",
    );
  });

  it("converts to cents without float drift", () => {
    expect(toMinorUnits(19.9, "eur")).toBe(1990);
    expect(toMinorUnits(0.29, "EUR")).toBe(29);
  });

  it("uses each currency's smallest unit, so yen and won are not charged a hundred times over", () => {
    expect(toMinorUnits(1990, "JPY")).toBe(1990);
    expect(toMinorUnits(5000.4, "krw")).toBe(5000);
    expect(toMinorUnits(12.345, "KWD")).toBe(12350);
    expect(toMinorUnits(990.5, "ISK")).toBe(99100);
  });

  it("validates a plan before creating it", () => {
    expect(
      createPlanSchema.safeParse({ name: "", features: ["api"], monthly_price: 9 }).success,
    ).toBe(false);
    expect(createPlanSchema.safeParse({ name: "A", features: [], monthly_price: 9 }).success).toBe(
      false,
    );
    expect(
      createPlanSchema.safeParse({ name: "A", features: ["api"], monthly_price: 0 }).success,
    ).toBe(false);
    expect(createPlanSchema.parse({ name: " A ", features: ["API"], monthly_price: 9 })).toEqual({
      name: "A",
      description: "",
      features: ["api"],
      monthly_price: 9,
      ai_written: false,
    });
  });

  it("explains permission problems in plain words", () => {
    expect(stripeMessage(401, {})).toMatch(/didn't accept/);
    expect(stripeMessage(403, {})).toMatch(/Products, Prices and Payment Links/);
    expect(stripeMessage(400, { error: { message: "Bad currency" } })).toBe(
      "Stripe said: Bad currency",
    );
  });

  it("creates the product, price and payment link with idempotency keys", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init! });
      const body = String(url).endsWith("/products")
        ? { id: "prod_1", livemode: false, default_price: { id: "price_1" } }
        : { url: "https://buy.stripe.com/test_1" };
      return new Response(JSON.stringify(body), { status: 200 });
    }) as unknown as typeof fetch;

    const created = await createStripePlan(
      "sk_test_1234567890abc",
      {
        name: "Essentials",
        description: "",
        features: ["exports", "api"],
        monthly_price: 19,
        currency: "eur",
        featureLabels: ["Exports", "API"],
      },
      "rebound-abc",
      fetchImpl,
    );
    expect(created).toEqual({
      productId: "prod_1",
      priceId: "price_1",
      checkoutUrl: "https://buy.stripe.com/test_1",
      livemode: false,
    });
    expect(calls[0]!.url).toBe("https://api.stripe.com/v1/products");
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers["Authorization"]).toBe("Bearer sk_test_1234567890abc");
    expect(headers["Idempotency-Key"]).toBe("rebound-abc-product");
    const form = decodeURIComponent(String(calls[0]!.init.body));
    expect(form).toContain("default_price_data[unit_amount]=1900");
    expect(form).toContain("default_price_data[currency]=eur");
    expect(form).toContain("description=Includes Exports, API.");
    expect(decodeURIComponent(String(calls[1]!.init.body))).toContain(
      "line_items[0][price]=price_1",
    );
  });

  it("still counts the plan as created when the key can't make payment links", async () => {
    const fetchImpl = (async (url: string | URL | Request) =>
      String(url).endsWith("/products")
        ? new Response(JSON.stringify({ id: "prod_1", livemode: true, default_price: "price_1" }), {
            status: 200,
          })
        : new Response(JSON.stringify({ error: { message: "no" } }), {
            status: 403,
          })) as unknown as typeof fetch;
    const created = await createStripePlan(
      "rk_live_1234567890abc",
      {
        name: "A",
        description: "d",
        features: ["api"],
        monthly_price: 9,
        currency: "eur",
        featureLabels: ["API"],
      },
      "k",
      fetchImpl,
    );
    expect(created.checkoutUrl).toBeNull();
    expect(created.priceId).toBe("price_1");
  });
});
