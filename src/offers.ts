import { z } from "zod";

/**
 * Offers shown inside your product to one group's browsers. Copy only: an offer never carries
 * anything about the group, because the person it is shown to can read it.
 */

/** Price steps relative to the standard monthly plan, shared with price tests. */
export const TIER_FACTORS = { starter: 0.4, team: 2.5, creditPack: 0.75, focus: 0.3 } as const;

export const OFFER_PERIODS = ["monthly", "annual", "one-off"] as const;
export type OfferPeriod = (typeof OFFER_PERIODS)[number];

export type InAppOffer = {
  headline: string;
  body: string;
  price: number;
  period: OfferPeriod;
  cta: string;
};

const round = (n: number) => Math.max(1, Math.round(n));

/**
 * Starting point for the offer shown inside the customer's product, from the
 * diagnosis recommendation. Returns null when no offer should be shown.
 * Copy never refers to detection, accounts, devices or limits being worked around.
 */
export function suggestInAppOffer(
  offerType: string,
  pricing: { monthly: number; annual: number },
): InAppOffer | null {
  const monthly = pricing.monthly > 0 ? pricing.monthly : 24;
  switch (offerType) {
    case "annual discount": {
      const annual = pricing.annual > 0 ? pricing.annual : monthly * 12;
      return {
        headline: "Stay on for the year and pay less",
        body: "You clearly get a lot out of this. Pay yearly and keep everything you use today at a lower rate.",
        price: round(annual),
        period: "annual",
        cta: "Switch to yearly",
      };
    }
    case "usage-based tier":
      return {
        headline: "Top up when you need it",
        body: "No subscription. Buy a pack of credits for the busy weeks and use them whenever you like.",
        price: round(monthly * TIER_FACTORS.creditPack),
        period: "one-off",
        cta: "Get a credit pack",
      };
    case "student/solo pricing":
      return {
        headline: "A smaller plan, made for one",
        body: "More room than the free plan, without paying for seats and extras you don't need.",
        price: round(monthly * TIER_FACTORS.starter),
        period: "monthly",
        cta: "Start the solo plan",
      };
    case "team plan":
      return {
        headline: "Bring the whole team in",
        body: "One shared workspace for up to five people, priced below separate seats.",
        price: round(monthly * TIER_FACTORS.team),
        period: "monthly",
        cta: "Start a team plan",
      };
    case "feature unlock":
      return {
        headline: "Just the part you use",
        body: "Unlock the one feature you keep coming back to, without the full plan.",
        price: round(monthly * TIER_FACTORS.focus),
        period: "monthly",
        cta: "Unlock it",
      };
    default:
      return null;
  }
}

function isHttps(value: string) {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

export const inAppOfferSchema = z
  .object({
    group_id: z.string().uuid(),
    headline: z.string().trim().min(1, "Add a headline.").max(120),
    body: z.string().trim().min(1, "Add a short message.").max(600),
    price: z.number().min(0).max(1_000_000),
    period: z.enum(OFFER_PERIODS),
    cta: z.string().trim().min(1, "Add a button label.").max(40),
    checkout_url: z.string().trim().max(2000),
    live: z.boolean(),
  })
  .superRefine((value, ctx) => {
    if (value.checkout_url && !isHttps(value.checkout_url)) {
      ctx.addIssue({
        code: "custom",
        path: ["checkout_url"],
        message: "The checkout link must start with https://",
      });
    }
    if (value.live && !value.checkout_url) {
      ctx.addIssue({
        code: "custom",
        path: ["checkout_url"],
        message: "Add a checkout link before switching the offer on.",
      });
    }
  });

export type InAppOfferInput = z.infer<typeof inAppOfferSchema>;
