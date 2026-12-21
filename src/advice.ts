/**
 * Settings, AI explanations and in-product offers, as stored in the database. The rules on
 * which groups may see an offer are checked here and again by the database (see
 * migrations/004_ai_offers.sql).
 */
import { z } from "zod";

import type { DiagnosisResult } from "./ai.js";
import type { Sql } from "./db.js";
import type { InAppOffer, OfferPeriod } from "./offers.js";
import { DIAGNOSIS_PROMPT_VERSION, type ClusterShape, type Pricing, type ProductContext } from "./prompts.js";
import type { GroupRow, ProductId } from "./store.js";

export type Settings = {
  priceMonthly: number;
  priceAnnual: number;
  costPerFreeUser: number;
  currency: string;
  company: string;
  productName: string;
  productSummary: string;
  senderName: string;
};

const money = z.coerce.number().refine(Number.isFinite).pipe(z.number().min(0).max(1_000_000));

export const settingsSchema = z.object({
  price_monthly: money,
  price_annual: money,
  cost_per_free_user: money,
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
  company: z.string().trim().max(120).default(""),
  product_name: z.string().trim().max(120).default(""),
  product_summary: z.string().trim().max(300).default(""),
  sender_name: z.string().trim().max(120).default(""),
});

export async function getSettings(sql: Sql): Promise<Settings> {
  const [s] = await sql`select * from settings where id`;
  return {
    priceMonthly: Number(s!.price_monthly),
    priceAnnual: Number(s!.price_annual),
    costPerFreeUser: Number(s!.cost_per_free_user),
    currency: s!.currency as string,
    company: s!.company as string,
    productName: s!.product_name as string,
    productSummary: s!.product_summary as string,
    senderName: s!.sender_name as string,
  };
}

export async function saveSettings(sql: Sql, input: z.infer<typeof settingsSchema>): Promise<void> {
  await sql`
    update settings set
      price_monthly = ${input.price_monthly}, price_annual = ${input.price_annual},
      cost_per_free_user = ${input.cost_per_free_user}, currency = ${input.currency},
      company = ${input.company}, product_name = ${input.product_name},
      product_summary = ${input.product_summary}, sender_name = ${input.sender_name}, updated_at = now()
    where id`;
}

export function pricingOf(s: Settings): Pricing {
  return { monthly: s.priceMonthly, annual: s.priceAnnual, costPerFreeUser: s.costPerFreeUser, currency: s.currency };
}

/** What the AI is told about the product. A further product is described by its own name. */
export function productContextOf(s: Settings, product: { name: string } | null): ProductContext {
  return {
    company: s.company || null,
    product: product ? product.name : s.productName || null,
    summary: product ? null : s.productSummary || null,
    sender: s.senderName || null,
  };
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/**
 * The shape of a group, for the AI: counts, dates, how its accounts are linked and which
 * features they use. Never emails, account ids or browser ids.
 */
export function groupShape(g: GroupRow): ClusterShape {
  const n = g.accounts;
  const count = (reason: string) => g.members.filter((m) => (m.reasons as string[]).includes(reason)).length;
  const evidence = (
    [
      ["same browser", "same browser"],
      ["same mailbox", "same mailbox"],
      ["same network and setup", "same network neighbourhood and browser setup"],
      ["throwaway email", "throwaway email address"],
    ] as const
  )
    .map(([reason, words]) => [count(reason), words] as const)
    .filter(([k]) => k > 0)
    .map(([k, words]) => `${words} on ${k} of ${n} accounts`);
  const features = Object.entries(g.featureUsage).sort((a, b) => b[1] - a[1]);
  const credits = features.reduce((sum, [, k]) => sum + k, 0);
  const days = Math.max(0, Math.round((g.lastSeen.getTime() - g.firstSeen.getTime()) / 86_400_000));
  const top = features.slice(0, 5).map(([name, k]) => `${name} (${k})`).join(", ");
  return {
    label: g.label,
    account_count: n,
    first_seen: isoDay(g.firstSeen),
    last_seen: isoDay(g.lastSeen),
    confidence: Math.round(g.confidence * 100) / 100,
    lifetime_credits: credits,
    signal_summary: `${n} free accounts over ${days} days, ${g.paidAccounts} of them paying.${top ? ` Most used features: ${top}.` : " No feature use recorded."}`,
    activity_window: `${days} days between the first sign-up and the latest visit`,
    evidence,
    inferred_plan: null,
  };
}

export type Diagnosis = DiagnosisResult & { promptVersion: string; createdAt: Date };

export async function saveDiagnosis(sql: Sql, groupId: string, d: DiagnosisResult): Promise<void> {
  await sql`
    insert into diagnoses (group_id, diagnosis, category, offer_type, offer_draft, confidence_note, prompt_version)
    values (${groupId}, ${d.diagnosis}, ${d.category}, ${d.offer_type}, ${d.offer_draft}, ${d.confidence_note}, ${DIAGNOSIS_PROMPT_VERSION})
    on conflict (group_id) do update set
      diagnosis = excluded.diagnosis, category = excluded.category, offer_type = excluded.offer_type,
      offer_draft = excluded.offer_draft, confidence_note = excluded.confidence_note,
      prompt_version = excluded.prompt_version, created_at = now()`;
}

export async function getDiagnosis(sql: Sql, groupId: string): Promise<Diagnosis | null> {
  const [d] = await sql`select * from diagnoses where group_id = ${groupId}`;
  if (!d) return null;
  return {
    diagnosis: d.diagnosis as string,
    category: d.category as string,
    offer_type: d.offer_type as string,
    offer_draft: d.offer_draft as string,
    confidence_note: d.confidence_note as string,
    promptVersion: d.prompt_version as string,
    createdAt: d.created_at as Date,
  };
}

export type SavedOffer = InAppOffer & { checkoutUrl: string; live: boolean };

export async function getOffer(sql: Sql, groupId: string): Promise<SavedOffer | null> {
  const [o] = await sql`select * from offers where group_id = ${groupId}`;
  if (!o) return null;
  return {
    headline: o.headline as string,
    body: o.body as string,
    price: Number(o.price),
    period: o.period as OfferPeriod,
    cta: o.cta as string,
    checkoutUrl: o.checkout_url as string,
    live: o.live as boolean,
  };
}

/** Why a group may not have a live offer, in plain words, or null when it may. */
export async function offerBlocked(sql: Sql, groupId: string): Promise<string | null> {
  const [row] = await sql`
    select g.status, d.offer_type from groups g left join diagnoses d on d.group_id = g.id where g.id = ${groupId}`;
  if (!row) return "That group no longer exists.";
  if (row.status === "legitimate" || row.status === "converted") {
    return "No offer is shown to a group marked Real shared use or Converted.";
  }
  if (row.offer_type === "do nothing" || row.offer_type === "throttle") {
    return "The explanation recommends no offer for this group. Explain it again if things have changed.";
  }
  return null;
}

/** Saves a group's offer. Returns a reason in plain words when it can't be switched on. */
export async function saveOffer(
  sql: Sql,
  groupId: string,
  o: InAppOffer & { checkoutUrl: string; live: boolean },
): Promise<string | null> {
  if (o.live) {
    const blocked = await offerBlocked(sql, groupId);
    if (blocked) return blocked;
  }
  try {
    await sql`
      insert into offers (group_id, headline, body, price, period, cta, checkout_url, live)
      values (${groupId}, ${o.headline}, ${o.body}, ${o.price}, ${o.period}, ${o.cta}, ${o.checkoutUrl}, ${o.live})
      on conflict (group_id) do update set
        headline = excluded.headline, body = excluded.body, price = excluded.price, period = excluded.period,
        cta = excluded.cta, checkout_url = excluded.checkout_url, live = excluded.live, updated_at = now()`;
    return null;
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "23514") return "That offer can't be switched on for this group.";
    if (code === "23503") return "That group no longer exists.";
    throw error;
  }
}

export type OfferCopy = { headline: string; body: string; price: number; period: OfferPeriod; cta: string; checkout_url: string };

/** True when a running price test keeps this group for comparison, so it sees no offer. */
const heldBack = (sql: Sql, groupId: ReturnType<Sql>) => sql`exists (
  select 1 from experiment_groups eg join experiments e on e.id = eg.experiment_id
  where eg.group_id = ${groupId} and eg.variant = 'control' and e.status = 'running')`;

/**
 * The live offer for one browser, if its group may see one: the group isn't marked real
 * shared use or converted, nobody in it (or on this browser) pays, the explanation
 * doesn't say to leave it alone, and no running price test holds it back.
 */
async function liveOffer(sql: Sql, productId: ProductId, deviceHash: string) {
  const [row] = await sql`
    select o.group_id, o.headline, o.body, o.price, o.period, o.cta, o.checkout_url
    from signups s
    join groups g on g.id = s.group_id and g.status not in ('legitimate', 'converted')
    join offers o on o.group_id = g.id and o.live and o.checkout_url like 'https://_%'
    left join diagnoses d on d.group_id = g.id
    where s.device_hash = ${deviceHash} and s.product_id is not distinct from ${productId}::uuid
      and (d.offer_type is null or d.offer_type not in ('throttle', 'do nothing'))
      and not ${heldBack(sql, sql`g.id`)}
      and not exists (select 1 from signups x where x.group_id = g.id and x.paid_at is not null)
      and not exists (
        select 1 from signups y
        where y.device_hash = ${deviceHash} and y.product_id is not distinct from ${productId}::uuid and y.paid_at is not null)
    order by s.last_seen_at desc
    limit 1`;
  return row ?? null;
}

/** The copy of the live offer for a browser, recording a view; null when there is none. */
export async function offerForBrowser(sql: Sql, productId: ProductId, deviceHash: string): Promise<OfferCopy | null> {
  const row = await liveOffer(sql, productId, deviceHash);
  if (!row) return null;
  await sql`
    insert into offer_events (group_id, kind, device_hash) values (${row.group_id as string}, 'view', ${deviceHash})
    on conflict do nothing`;
  return {
    headline: row.headline as string,
    body: row.body as string,
    price: Number(row.price),
    period: row.period as OfferPeriod,
    cta: row.cta as string,
    checkout_url: row.checkout_url as string,
  };
}

/** Records that a browser accepted its offer. Ignored when it has no live offer. */
export async function recordAccept(sql: Sql, productId: ProductId, deviceHash: string): Promise<void> {
  const row = await liveOffer(sql, productId, deviceHash);
  if (!row) return;
  await sql`
    insert into offer_events (group_id, kind, device_hash) values (${row.group_id as string}, 'accept', ${deviceHash})
    on conflict do nothing`;
}

/** Browser-days that saw and accepted a group's offer. */
export async function offerCounts(sql: Sql, groupId: string): Promise<{ views: number; accepts: number }> {
  const [row] = await sql`
    select count(*) filter (where kind = 'view')::int as views, count(*) filter (where kind = 'accept')::int as accepts
    from offer_events where group_id = ${groupId}`;
  return { views: (row?.views as number) ?? 0, accepts: (row?.accepts as number) ?? 0 };
}

/** Groups whose offer is being shown, for the list and the price tests. */
export async function liveOfferGroups(sql: Sql): Promise<Set<string>> {
  return new Set(
    (await sql`select group_id from offers o where live and not ${heldBack(sql, sql`o.group_id`)}`).map((r) => r.group_id as string),
  );
}
