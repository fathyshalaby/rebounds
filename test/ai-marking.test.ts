import { describe, expect, it } from "vitest";

import { AI_WRITTEN } from "../src/ai-marking.js";
import { createStripePlan } from "../src/stripe.js";

describe("marking AI-written text", () => {
  it("goes with a plan the AI wrote to Stripe, and with no other plan", async () => {
    const bodies: string[] = [];
    const stripe = (async (url: string, init: RequestInit) => {
      if (String(url).endsWith("/products")) bodies.push(decodeURIComponent(String(init.body)));
      return new Response(JSON.stringify({ id: "x", livemode: false, default_price: "price_1", url: "https://buy.stripe.com/x" }));
    }) as unknown as typeof fetch;
    const plan = { name: "Lite", description: "", features: ["exports"], monthly_price: 9, currency: "eur", featureLabels: ["Exports"] };
    await createStripePlan("sk_test_x", { ...plan, ai_written: true }, "k1", stripe);
    await createStripePlan("sk_test_x", { ...plan, ai_written: false }, "k2", stripe);
    expect(bodies[0]).toContain("metadata[ai_generated]=true");
    expect(bodies[0]).toContain(AI_WRITTEN);
    expect(bodies[1]).not.toContain("ai_generated");
  });
});
