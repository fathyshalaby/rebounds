import { describe, expect, it } from "vitest";

import { inAppOfferSchema, suggestInAppOffer } from "../src/offers.js";

const pricing = { monthly: 24, annual: 230 };
const base = {
  group_id: "11111111-1111-4111-8111-111111111111",
  headline: "A smaller plan, made for one",
  body: "More room than the free plan.",
  price: 10,
  period: "monthly" as const,
  cta: "Start",
  checkout_url: "",
  live: false,
};

describe("in-app offers", () => {
  it("shows no offer to groups that should be throttled or left alone", () => {
    expect(suggestInAppOffer("throttle", pricing)).toBeNull();
    expect(suggestInAppOffer("do nothing", pricing)).toBeNull();
  });

  it("prices a bridge offer below the standard plan for a solo user", () => {
    const offer = suggestInAppOffer("student/solo pricing", pricing);
    expect(offer?.price).toBe(10);
    expect(offer?.period).toBe("monthly");
  });

  it("never mentions detection in suggested copy", () => {
    const types = ["annual discount", "usage-based tier", "student/solo pricing", "team plan", "feature unlock"];
    for (const type of types) {
      const offer = suggestInAppOffer(type, pricing);
      expect(`${offer?.headline} ${offer?.body}`).not.toMatch(/account|device|detect|limit|trial|reset/i);
    }
  });

  it("cannot be switched on without a secure checkout link", () => {
    expect(inAppOfferSchema.safeParse({ ...base, live: true }).success).toBe(false);
    expect(
      inAppOfferSchema.safeParse({ ...base, live: true, checkout_url: "http://pay.example.com" }).success,
    ).toBe(false);
    expect(
      inAppOfferSchema.safeParse({ ...base, live: true, checkout_url: "https://pay.example.com/solo" }).success,
    ).toBe(true);
    expect(inAppOfferSchema.safeParse(base).success).toBe(true);
  });
});
