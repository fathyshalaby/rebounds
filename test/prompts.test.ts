import { describe, expect, it } from "vitest";

import {
  buildClusterPrompt,
  DIAGNOSIS_PROMPT_VERSION,
  DIAGNOSIS_SYSTEM_PROMPT,
  draftProblems,
  finalizeDraft,
  redact,
  retryMessage,
  type ClusterShape,
} from "../src/prompts.js";

const cluster: ClusterShape = {
  label: "cluster_ab12",
  account_count: 4,
  first_seen: "2026-09-01",
  last_seen: "2026-12-01",
  confidence: 0.9,
  lifetime_credits: 420,
  signal_summary: "4 accounts over 3 months on 1 device, none of them has paid",
  activity_window: "weekday mornings",
  evidence: ["same device on 4 of 4 accounts"],
  inferred_plan: "Standard monthly",
};
const pricing = { monthly: 24, annual: 230, costPerFreeUser: 0.9 };

describe("diagnosis prompt", () => {
  it("carries the group's shape, the prices and the product context", () => {
    const prompt = buildClusterPrompt(cluster, pricing, {
      company: "Acme",
      product: "Invoicr",
      summary: "Invoicing for freelancers, free for up to 3 clients.",
      sender: "Anna",
    });
    expect(prompt).toContain("Product: Invoicr by Acme");
    expect(prompt).toContain("What it does: Invoicing for freelancers");
    expect(prompt).toContain("4 free accounts");
    expect(prompt).toContain("same device on 4 of 4 accounts");
    expect(prompt).toContain("24 EUR per month");
    expect(prompt).not.toContain("Anna");
  });

  it("uses the install's currency", () => {
    expect(buildClusterPrompt(cluster, { ...pricing, currency: "USD" })).toContain("24 USD per month or 230 USD per year");
  });

  it("works without product details", () => {
    const prompt = buildClusterPrompt(cluster, pricing);
    expect(prompt).not.toContain("Product:");
    expect(prompt.split("\n")[0]).toMatch(/^Group: 4 free accounts/);
  });

  it("never passes on emails, keys or browser tags, even if free text holds them", () => {
    const leaky = {
      ...cluster,
      signal_summary: "anna.smith+trial2@gmail.com used dev_9f8e7d6c5b4a39281706f5e4d3c2b1a0 a lot",
      evidence: ["seen with rb_pub_0123456789abcdef0123456789abcdef"],
    };
    const prompt = buildClusterPrompt(leaky, pricing, {
      company: "Acme",
      product: null,
      summary: "Ask me at founder@acme.com",
      sender: null,
    });
    expect(prompt).not.toMatch(/@/);
    expect(prompt).not.toMatch(/dev_[a-f0-9]{8}/);
    expect(prompt).not.toMatch(/rb_pub_/);
    expect(prompt).toContain("[email removed]");
  });

  it("redact keeps ordinary text and caps the length", () => {
    expect(redact("Team of five, busy on Mondays")).toBe("Team of five, busy on Mondays");
    expect(redact("x".repeat(900), 300)).toHaveLength(300);
    expect(redact(null)).toBe("");
  });

  it("states the rules the offer must follow, and has a version", () => {
    expect(DIAGNOSIS_PROMPT_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}/);
    expect(DIAGNOSIS_SYSTEM_PROMPT).toMatch(/NEVER say or hint that anything was noticed/);
    expect(DIAGNOSIS_SYSTEM_PROMPT).toContain("{{sender}}");
    expect(DIAGNOSIS_SYSTEM_PROMPT).toMatch(/"do nothing" is a valid/);
    expect(DIAGNOSIS_SYSTEM_PROMPT).toMatch(/never receive personal data/);
  });
});

describe("checks on the drafted offer", () => {
  it("flags words that would tell the person they were noticed", () => {
    expect(draftProblems("We noticed you made several accounts. Here's a deal.")).toEqual(
      expect.arrayContaining(["accounts", "noticed"]),
    );
    expect(draftProblems("Signing up again? Try our team plan.")).toContain("again");
    expect(draftProblems("Your sign-up was tracked on this device")).toEqual(
      expect.arrayContaining(["sign-up", "tracked", "device"]),
    );
  });

  it("passes a good offer", () => {
    const good =
      "Hi there, it looks like Invoicr has become part of how you work. Our Solo plan covers unlimited clients for 9 EUR a month, and the first month is on us. Want me to switch it on for you?\n— {{sender}}";
    expect(draftProblems(good)).toEqual([]);
  });

  it("signs the draft with the sender, or the team", () => {
    expect(finalizeDraft("Thanks\n— {{sender}}", "Anna from Acme")).toBe(
      "Thanks\n— Anna from Acme",
    );
    expect(finalizeDraft("Thanks\n— {{ sender }}", "")).toBe("Thanks\n— The team");
  });

  it("asks for a rewrite naming the words to avoid", () => {
    expect(retryMessage(["accounts", "again"])).toContain('"accounts", "again"');
  });
});
