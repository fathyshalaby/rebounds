import { describe, expect, it } from "vitest";

import { buildProposals, measure, type ClusterLike } from "../src/experiments.js";

const group = (id: string, cause: string | null, plan: string | null = null): ClusterLike => ({
  id,
  label: id,
  account_count: 3,
  recoverable_mrr: 24,
  inferred_plan: plan,
  non_conversion_cause: cause,
  signal_summary: "",
});

describe("price test proposals", () => {
  it("proposes a cheaper starter step for price-sensitive groups", () => {
    const [p] = buildProposals([group("a", "price-sensitive"), group("b", "price-sensitive")], 24);
    expect(p).toMatchObject({ key: "starter-step", tier_price: 10, clusters: 2, accounts: 6, mrr: 48 });
  });

  it("proposes a team plan and a single-feature tier from their own groups", () => {
    const keys = buildProposals([group("t", "wrong plan shape", "Team"), group("s", "single-feature user")], 24).map((p) => p.key);
    expect(keys.sort()).toEqual(["single-feature", "team-plan"]);
  });

  it("proposes nothing without explained groups", () => {
    expect(buildProposals([group("x", null)], 24)).toEqual([]);
  });
});

describe("measuring a price test", () => {
  it("compares the conversion rate of treatment and control", () => {
    const m = measure([
      { variant: "treatment", converted: true, recovered_mrr: 10 },
      { variant: "treatment", converted: false, recovered_mrr: 0 },
      { variant: "control", converted: false, recovered_mrr: 0 },
    ]);
    expect(m).toMatchObject({ treatment: 2, control: 1, treatmentRate: 0.5, controlRate: 0, lift: 0.5, recovered: 10, exposed: 3 });
  });

  it("is zero, not NaN, with nobody enrolled", () => {
    expect(measure([])).toMatchObject({ treatmentRate: 0, controlRate: 0, lift: 0, recovered: 0 });
  });
});
