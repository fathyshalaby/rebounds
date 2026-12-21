import { TIER_FACTORS } from "./offers.js";

export type ExperimentStatus = "draft" | "running" | "concluded";

export const STATUS_LABELS: Record<ExperimentStatus, string> = {
  draft: "Draft",
  running: "Running",
  concluded: "Concluded",
};

export type ClusterLike = {
  id: string;
  label: string;
  account_count: number;
  recoverable_mrr: number | string;
  inferred_plan: string | null;
  non_conversion_cause: string | null;
  signal_summary: string;
};

export type Proposal = {
  key: string;
  name: string;
  hypothesis: string;
  tier_name: string;
  tier_price: number;
  billing_period: "monthly" | "annual" | "one-off";
  targets_cause: string;
  clusterIds: string[];
  clusters: number;
  accounts: number;
  mrr: number;
};

/**
 * Candidate price tests worked out from the current groups. Each one targets one
 * recurring reason groups don't pay. (Field names say "cluster": a cluster is a group.)
 */
export function buildProposals(clusters: ClusterLike[], monthlyPrice: number): Proposal[] {
  const price = monthlyPrice > 0 ? monthlyPrice : 24;
  const round = (n: number) => Math.max(1, Math.round(n));

  const ceiling = clusters.filter((c) => c.signal_summary.toLowerCase().includes("ceiling"));
  const teams = clusters.filter((c) => (c.inferred_plan ?? "").toLowerCase().startsWith("team"));
  const bursty = clusters.filter((c) => (c.inferred_plan ?? "").toLowerCase().includes("usage"));
  const priceSensitive = clusters.filter((c) => c.non_conversion_cause === "price-sensitive");
  const singleFeature = clusters.filter((c) => c.non_conversion_cause === "single-feature user");

  const candidates: Array<Omit<Proposal, "clusters" | "accounts" | "mrr" | "clusterIds"> & {
    source: ClusterLike[];
  }> = [
    {
      key: "starter-step",
      name: "Starter step below the ceiling",
      hypothesis:
        "These groups start new accounts soon after reaching the free limit, because the next plan is too big a jump. A smaller paid step turns that demand into revenue instead of more free accounts.",
      tier_name: "Starter",
      tier_price: round(price * TIER_FACTORS.starter),
      billing_period: "monthly",
      targets_cause: "price-sensitive",
      source: ceiling.length ? ceiling : priceSensitive,
    },
    {
      key: "team-plan",
      name: "Team plan priced under the sum of seats",
      hypothesis:
        "Groups with several people working side by side are sharing free accounts instead of paying per seat. A team plan priced below three seats turns them into one paying customer.",
      tier_name: "Team (up to 5)",
      tier_price: round(price * TIER_FACTORS.team),
      billing_period: "monthly",
      targets_cause: "wrong plan shape",
      source: teams,
    },
    {
      key: "credit-pack",
      name: "Credit pack for bursty demand",
      hypothesis:
        "Groups with busy and quiet weeks won't pay a monthly fee for a quiet month. A one-off pack matches how they work and charges for the busy weeks.",
      tier_name: "Credit pack",
      tier_price: round(price * TIER_FACTORS.creditPack),
      billing_period: "one-off",
      targets_cause: "wrong plan shape",
      source: bursty,
    },
    {
      key: "single-feature",
      name: "Single-feature tier",
      hypothesis:
        "Groups that use one feature over and over would be paying full price for things they don't use. A plan with just that feature wins them without discounting the full plan.",
      tier_name: "Focus",
      tier_price: round(price * TIER_FACTORS.focus),
      billing_period: "monthly",
      targets_cause: "single-feature user",
      source: singleFeature,
    },
  ];

  return candidates
    .map(({ source, ...rest }) => ({
      ...rest,
      clusterIds: source.map((c) => c.id),
      clusters: source.length,
      accounts: source.reduce((s, c) => s + c.account_count, 0),
      mrr: source.reduce((s, c) => s + Number(c.recoverable_mrr), 0),
    }))
    .filter((p) => p.clusters > 0)
    .sort((a, b) => b.mrr - a.mrr);
}

export type Enrollment = {
  variant: string;
  converted: boolean;
  recovered_mrr: number | string;
};

export type Measurement = {
  treatment: number;
  control: number;
  treatmentConverted: number;
  controlConverted: number;
  treatmentRate: number;
  controlRate: number;
  lift: number;
  recovered: number;
  exposed: number;
};

export function measure(enrollments: Enrollment[]): Measurement {
  const t = enrollments.filter((e) => e.variant === "treatment");
  const c = enrollments.filter((e) => e.variant === "control");
  const tc = t.filter((e) => e.converted).length;
  const cc = c.filter((e) => e.converted).length;
  const treatmentRate = t.length ? tc / t.length : 0;
  const controlRate = c.length ? cc / c.length : 0;
  return {
    treatment: t.length,
    control: c.length,
    treatmentConverted: tc,
    controlConverted: cc,
    treatmentRate,
    controlRate,
    lift: treatmentRate - controlRate,
    recovered: enrollments.reduce((s, e) => s + (e.converted ? Number(e.recovered_mrr) : 0), 0),
    exposed: enrollments.length,
  };
}

export function pct(value: number) {
  return `${Math.round(value * 100)}%`;
}

export function billingLabel(period: string) {
  if (period === "one-off") return "one-off";
  if (period === "annual") return "per year";
  return "per month";
}
