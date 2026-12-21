/**
 * Storage for the plan builder and price tests. Everything stays within one product
 * (product_id IS NOT DISTINCT FROM), like linking and offers.
 */
import type { Sql } from "./db.js";
import { measure, splitGroups, type ClusterLike, type Measurement, type Proposal } from "./experiments.js";
import type { PlanGroup } from "./plans.js";
import type { ProductId } from "./store.js";

/** Groups still worth winning (open or contacted), with what the AI said about them. */
type GroupFacts = {
  id: string;
  label: string;
  feature_usage: unknown;
  accounts: number;
  category: string | null;
  offer_type: string | null;
  diagnosis: string | null;
};

async function groupFacts(sql: Sql, productId: ProductId, excludeRunning: boolean): Promise<GroupFacts[]> {
  return sql<GroupFacts[]>`
    select g.id, g.label, g.feature_usage, d.category, d.offer_type, d.diagnosis,
           (select count(*)::int from signups s where s.group_id = g.id) as accounts
    from groups g
    left join diagnoses d on d.group_id = g.id
    where g.product_id is not distinct from ${productId}
      and g.status in ('open', 'contacted')
      and (${!excludeRunning} or not exists (
        select 1 from experiment_groups eg join experiments e on e.id = eg.experiment_id
        where eg.group_id = g.id and e.status = 'running'))
    order by g.created_at, g.id`;
}

/** The groups the plan builder looks at. */
export async function planGroups(sql: Sql, productId: ProductId): Promise<PlanGroup[]> {
  return (await groupFacts(sql, productId, false)).map((g) => ({ id: g.id, feature_usage: g.feature_usage, non_conversion_cause: g.category }));
}

/** Groups that can join a new price test: explained, still open, and not in a running test. */
export async function testableGroups(sql: Sql, productId: ProductId, monthlyPrice: number): Promise<ClusterLike[]> {
  return (await groupFacts(sql, productId, true))
    .filter((g) => g.category !== null)
    .map((g) => ({
      id: g.id,
      label: g.label,
      account_count: g.accounts,
      recoverable_mrr: monthlyPrice,
      inferred_plan: g.offer_type,
      non_conversion_cause: g.category,
      signal_summary: g.diagnosis ?? "",
    }));
}

/* ------------------------------------------------------------------ plans */

export type CreatedPlan = {
  id: string;
  name: string;
  description: string;
  features: string[];
  monthlyPrice: number;
  currency: string;
  checkoutUrl: string | null;
  livemode: boolean;
  createdBy: string;
  createdAt: Date;
};

export async function planRequestSeen(sql: Sql, requestId: string): Promise<boolean> {
  return (await sql`select 1 from created_plans where request_id = ${requestId}`).length > 0;
}

export async function savePlan(
  sql: Sql,
  productId: ProductId,
  plan: {
    requestId: string;
    name: string;
    description: string;
    features: string[];
    monthlyPrice: number;
    currency: string;
    stripeProductId: string;
    stripePriceId: string;
    checkoutUrl: string | null;
    livemode: boolean;
    createdBy: string;
  },
): Promise<void> {
  await sql`
    insert into created_plans (product_id, request_id, name, description, features, monthly_price, currency,
                               stripe_product_id, stripe_price_id, checkout_url, livemode, created_by)
    values (${productId}, ${plan.requestId}, ${plan.name}, ${plan.description}, ${plan.features}, ${plan.monthlyPrice},
            ${plan.currency}, ${plan.stripeProductId}, ${plan.stripePriceId}, ${plan.checkoutUrl}, ${plan.livemode}, ${plan.createdBy})
    on conflict (request_id) do nothing`;
}

export async function listPlans(sql: Sql, productId: ProductId): Promise<CreatedPlan[]> {
  const rows = await sql<
    { id: string; name: string; description: string; features: string[]; monthly_price: string; currency: string; checkout_url: string | null; livemode: boolean; created_by: string; created_at: Date }[]
  >`
    select id, name, description, features, monthly_price, currency, checkout_url, livemode, created_by, created_at
    from created_plans where product_id is not distinct from ${productId}
    order by created_at desc`;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    features: r.features,
    monthlyPrice: Number(r.monthly_price),
    currency: r.currency,
    checkoutUrl: r.checkout_url,
    livemode: r.livemode,
    createdBy: r.created_by,
    createdAt: r.created_at,
  }));
}

/* ------------------------------------------------------------ price tests */

export type Experiment = {
  id: string;
  name: string;
  hypothesis: string;
  tierName: string;
  tierPrice: number;
  billingPeriod: string;
  targetsCause: string;
  status: "running" | "concluded";
  startedAt: Date;
  concludedAt: Date | null;
  result: Measurement;
  groups: Array<{ id: string; label: string; variant: "treatment" | "control" }>;
};

/**
 * Starts a price test from a proposal. A third of the groups, chosen by chance, are kept as
 * the control and shown no offer while the test runs, so the test shows whether the new
 * plan, not time, made the difference. Groups already in a running test are left out;
 * returns null when no group is left.
 */
export async function createExperiment(sql: Sql, productId: ProductId, proposal: Proposal): Promise<string | null> {
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('rebound:experiments'))`;
    const busy = new Set(
      (
        await tx<{ group_id: string }[]>`
          select eg.group_id from experiment_groups eg join experiments e on e.id = eg.experiment_id
          where e.status = 'running' and eg.group_id = any(${proposal.clusterIds}::uuid[])`
      ).map((r) => r.group_id),
    );
    const free = proposal.clusterIds.filter((id) => !busy.has(id));
    if (free.length === 0) return null;
    const [row] = await tx<{ id: string }[]>`
      insert into experiments (product_id, proposal, name, hypothesis, tier_name, tier_price, billing_period, targets_cause)
      values (${productId}, ${proposal.key}, ${proposal.name}, ${proposal.hypothesis}, ${proposal.tier_name},
              ${proposal.tier_price}, ${proposal.billing_period}, ${proposal.targets_cause})
      returning id`;
    const rows = splitGroups(free).map(({ id, variant }) => ({ experiment_id: row!.id, group_id: id, variant }));
    await tx`insert into experiment_groups ${tx(rows, "experiment_id", "group_id", "variant")}`;
    return row!.id;
  });
}

/** Price tests for one product, newest first, each with its result so far. */
export async function listExperiments(sql: Sql, productId: ProductId): Promise<Experiment[]> {
  const experiments = await sql<
    { id: string; name: string; hypothesis: string; tier_name: string; tier_price: string; billing_period: string; targets_cause: string; status: "running" | "concluded"; started_at: Date; concluded_at: Date | null }[]
  >`
    select id, name, hypothesis, tier_name, tier_price, billing_period, targets_cause, status, started_at, concluded_at
    from experiments where product_id is not distinct from ${productId}
    order by started_at desc`;
  if (experiments.length === 0) return [];
  // A group converted when one of its accounts paid after the test started (and before it ended).
  const enrolments = await sql<{ experiment_id: string; variant: string; converted: boolean; recovered_mrr: string }[]>`
    select eg.experiment_id, eg.variant,
           coalesce(bool_or(s.id is not null), false) as converted,
           coalesce(sum(s.paid_monthly), 0) as recovered_mrr
    from experiment_groups eg
    join experiments e on e.id = eg.experiment_id
    left join signups s on s.group_id = eg.group_id
      and s.paid_at >= e.started_at
      and (e.concluded_at is null or s.paid_at <= e.concluded_at)
    where e.id = any(${experiments.map((e) => e.id)}::uuid[])
    group by eg.experiment_id, eg.group_id, eg.variant`;
  const members = await sql<{ experiment_id: string; group_id: string; label: string; variant: "treatment" | "control" }[]>`
    select eg.experiment_id, eg.group_id, g.label, eg.variant
    from experiment_groups eg join groups g on g.id = eg.group_id
    where eg.experiment_id = any(${experiments.map((e) => e.id)}::uuid[])
    order by eg.variant desc, g.label`;
  return experiments.map((e) => ({
    id: e.id,
    name: e.name,
    hypothesis: e.hypothesis,
    tierName: e.tier_name,
    tierPrice: Number(e.tier_price),
    billingPeriod: e.billing_period,
    targetsCause: e.targets_cause,
    status: e.status,
    startedAt: e.started_at,
    concludedAt: e.concluded_at,
    result: measure(enrolments.filter((r) => r.experiment_id === e.id)),
    groups: members.filter((m) => m.experiment_id === e.id).map((m) => ({ id: m.group_id, label: m.label, variant: m.variant })),
  }));
}

export async function concludeExperiment(sql: Sql, id: string): Promise<boolean> {
  const rows = await sql`update experiments set status = 'concluded', concluded_at = now() where id = ${id} and status = 'running' returning id`;
  if (rows.length > 0) return true;
  return (await sql`select 1 from experiments where id = ${id}`).length > 0;
}

export async function deleteExperiment(sql: Sql, id: string): Promise<boolean> {
  return (await sql`delete from experiments where id = ${id} returning id`).length > 0;
}

export type GroupTest = { name: string; tierName: string; tierPrice: number; billingPeriod: string; variant: "treatment" | "control" };

/** The running price test a group is in, if any. */
export async function runningTestOf(sql: Sql, groupId: string): Promise<GroupTest | null> {
  const [row] = await sql<{ name: string; tier_name: string; tier_price: string; billing_period: string; variant: "treatment" | "control" }[]>`
    select e.name, e.tier_name, e.tier_price, e.billing_period, eg.variant
    from experiment_groups eg join experiments e on e.id = eg.experiment_id
    where eg.group_id = ${groupId} and e.status = 'running'
    limit 1`;
  return row ? { name: row.name, tierName: row.tier_name, tierPrice: Number(row.tier_price), billingPeriod: row.billing_period, variant: row.variant } : null;
}
