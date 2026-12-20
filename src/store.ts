import { randomBytes } from "node:crypto";

import type { Sql } from "./db.js";
import type { GroupStatus } from "./signals.js";

/** Sign-ups are linked one at a time so two arriving together can't form two groups. */
const SIGNUP_LOCK = 4_120_002;
/** A group keeps at most this many feature names, so a script can't bloat the row. */
export const MAX_FEATURES = 50;

const STATUS_RANK: Record<GroupStatus, number> = { open: 0, legitimate: 1, contacted: 2, converted: 3 };

export type SignupResult = "known" | "new" | "linked";

export type SignupInput = {
  accountId: string;
  deviceHash: string;
  emailHash: string | null;
  emailMasked: string;
};

/**
 * Records a sign-up and links it to earlier ones that share its browser or mailbox.
 * When the new sign-up connects groups that were separate, they become one group:
 * accounts and feature use move over, and the furthest status wins
 * (a group someone already contacted stays contacted).
 */
export async function recordSignup(sql: Sql, input: SignupInput): Promise<SignupResult> {
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(${SIGNUP_LOCK})`;

    const known = await tx`
      update signups set last_seen_at = now() where account_id = ${input.accountId}
      returning group_id`;
    if (known.length > 0) {
      const groupId = known[0]?.group_id as string | null;
      if (groupId) await tx`update groups set updated_at = now() where id = ${groupId}`;
      return "known" as const;
    }

    const [signup] = await tx`
      insert into signups (account_id, device_hash, email_hash, email_masked)
      values (${input.accountId}, ${input.deviceHash}, ${input.emailHash}, ${input.emailMasked})
      returning id`;
    const signupId = signup!.id as string;

    const matches = await tx`
      select id, group_id from signups
      where id <> ${signupId}
        and (device_hash = ${input.deviceHash}
             or (${input.emailHash}::text is not null and email_hash = ${input.emailHash}))
      order by created_at`;
    if (matches.length === 0) return "new" as const;

    const groupIds = [...new Set(matches.map((m) => m.group_id as string | null).filter((id) => id !== null))];
    let target = groupIds[0];
    if (!target) {
      const [group] = await tx`
        insert into groups (label) values (${`group-${randomBytes(3).toString("hex")}`}) returning id`;
      target = group!.id as string;
    }

    for (const other of groupIds.slice(1)) {
      const [a, b] = await tx`select id, status, feature_usage from groups where id in (${target}, ${other})`;
      const keep = a?.id === target ? a : b;
      const gone = a?.id === target ? b : a;
      const status =
        STATUS_RANK[gone!.status as GroupStatus] > STATUS_RANK[keep!.status as GroupStatus] ? gone!.status : keep!.status;
      await tx`update signups set group_id = ${target} where group_id = ${other}`;
      await tx`
        update groups set status = ${status as string}, feature_usage = ${tx.json(
          mergeUsage(keep!.feature_usage as Usage, gone!.feature_usage as Usage),
        )}
        where id = ${target}`;
      await tx`delete from groups where id = ${other}`;
    }

    const loose = matches.filter((m) => m.group_id === null).map((m) => m.id as string);
    await tx`update signups set group_id = ${target} where id in ${tx([signupId, ...loose])}`;
    await tx`update groups set updated_at = now() where id = ${target}`;
    return "linked" as const;
  });
}

type Usage = Record<string, number>;

/** Adds up feature counts, keeping the most-used names if the two together pass the limit. */
export function mergeUsage(a: Usage, b: Usage): Usage {
  const sum: Usage = { ...a };
  for (const [name, count] of Object.entries(b)) sum[name] = (sum[name] ?? 0) + count;
  const top = Object.entries(sum)
    .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
    .slice(0, MAX_FEATURES);
  return Object.fromEntries(top);
}

/** Counts one use of a feature on the group this browser belongs to. Browsers in no group are ignored. */
export async function recordFeatureUse(sql: Sql, deviceHash: string, feature: string): Promise<"recorded" | "ignored"> {
  const rows = await sql`
    update groups g
    set feature_usage = jsonb_set(
          g.feature_usage, array[${feature}::text],
          to_jsonb(coalesce((g.feature_usage ->> ${feature}::text)::int, 0) + 1)),
        updated_at = now()
    where g.id = (
        select s.group_id from signups s
        where s.device_hash = ${deviceHash} and s.group_id is not null
        order by s.last_seen_at desc limit 1)
      and (jsonb_exists(g.feature_usage, ${feature}::text)
           or (select count(*) from jsonb_object_keys(g.feature_usage)) < ${MAX_FEATURES})
    returning g.id`;
  return rows.length > 0 ? "recorded" : "ignored";
}

/** Your server reports that an account now pays. Its group, if any, is marked converted. */
export async function recordPaid(
  sql: Sql,
  accountId: string,
  amount: number | null,
): Promise<"unknown_account" | "paid" | "converted"> {
  const [row] = await sql`
    update signups
    set paid_at = coalesce(paid_at, now()), paid_monthly = coalesce(${amount}::numeric, paid_monthly)
    where account_id = ${accountId}
    returning group_id`;
  if (!row) return "unknown_account";
  if (!row.group_id) return "paid";
  await sql`update groups set status = 'converted', updated_at = now() where id = ${row.group_id as string}`;
  return "converted";
}

export type GroupRow = {
  id: string;
  label: string;
  status: GroupStatus;
  note: string;
  featureUsage: Usage;
  accounts: number;
  paidAccounts: number;
  emails: string[];
  firstSeen: Date;
  lastSeen: Date;
};

/** Groups for the admin screen and the API, largest first. */
export async function listGroups(sql: Sql, status?: GroupStatus): Promise<GroupRow[]> {
  const rows = await sql`
    select g.id, g.label, g.status, g.note, g.feature_usage,
           count(s.id)::int as accounts,
           count(s.paid_at)::int as paid_accounts,
           array_remove(array_agg(distinct s.email_masked), 'hidden') as emails,
           min(s.created_at) as first_seen,
           max(s.last_seen_at) as last_seen
    from groups g
    join signups s on s.group_id = g.id
    where ${status ?? null}::text is null or g.status = ${status ?? null}
    group by g.id
    order by count(s.id) desc, max(s.last_seen_at) desc
    limit 500`;
  return rows.map((r) => ({
    id: r.id as string,
    label: r.label as string,
    status: r.status as GroupStatus,
    note: r.note as string,
    featureUsage: r.feature_usage as Usage,
    accounts: r.accounts as number,
    paidAccounts: r.paid_accounts as number,
    emails: r.emails as string[],
    firstSeen: r.first_seen as Date,
    lastSeen: r.last_seen as Date,
  }));
}

export async function updateGroup(sql: Sql, id: string, status: GroupStatus, note?: string): Promise<boolean> {
  const rows = await sql`
    update groups set status = ${status}, note = coalesce(${note ?? null}::text, note), updated_at = now()
    where id = ${id} returning id`;
  return rows.length > 0;
}

export async function totals(sql: Sql) {
  const [row] = await sql`
    select (select count(*) from signups)::int as signups,
           (select count(*) from signups where group_id is not null)::int as grouped,
           (select count(*) from groups)::int as groups`;
  return { signups: row!.signups as number, grouped: row!.grouped as number, groups: row!.groups as number };
}
