import { randomBytes } from "node:crypto";

import type { TransactionSql } from "postgres";

import { isWorkEmail } from "./clues.js";
import type { Sql } from "./db.js";
import type { GroupStatus } from "./signals.js";

/** Sign-ups are linked one at a time so two arriving together can't form two groups. */
const SIGNUP_LOCK = 4_120_002;
/** A group keeps at most this many feature names, so a script can't bloat the row. */
export const MAX_FEATURES = 50;

/**
 * When two groups merge, the further-along status wins. The owner's "real shared use" ranks
 * above "contacted", so a merge never undoes it or brings back an offer it switched off.
 */
const STATUS_RANK: Record<GroupStatus, number> = { open: 0, contacted: 1, legitimate: 2, converted: 3 };
/** Deletes run in slices of this many ids, under Postgres's limit on query parameters. */
const BATCH = 5_000;

export type SignupResult = "known" | "new" | "linked";

/** The main product (the keys in the environment) is null; further products have an id. */
export type ProductId = string | null;

export type SignupInput = {
  /** Which product the sign-up came from: null for the main product. */
  productId?: ProductId;
  accountId: string;
  deviceHash: string;
  emailHash: string | null;
  emailMasked: string;
  /** Fingerprint of the network neighbourhood (/24 or /48), or null. */
  networkHash?: string | null;
  /** Fingerprint of the browser setup, or null. */
  setupHash?: string | null;
  throwaway?: boolean;
};

type Tx = TransactionSql;

/** A network seen on this many sign-ups in 30 days is busy (an office, a phone network) and ignored. */
export const BUSY_NETWORK = 10;

/**
 * Records a sign-up and links it to earlier ones. Two sign-ups are linked when they share a
 * mailbox or a browser, or when the new one came from the same network neighbourhood with
 * the same browser setup within 60 days (two throwaway addresses: the network is enough).
 * Busy networks are ignored, and two work addresses on one company domain are colleagues,
 * never linked by network. When the new sign-up connects groups that were separate, they
 * become one group and the furthest status wins.
 *
 * Signing up again with a known account marks it as in use. If an older account is still
 * used more than a week after a newer one joined its group without sharing its mailbox, two
 * people share the computer or network: the newer one is no longer linked by browser or network.
 */
export async function recordSignup(sql: Sql, input: SignupInput): Promise<SignupResult> {
  const product = input.productId ?? null;
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(${SIGNUP_LOCK})`;

    const device = input.deviceHash;
    const network = input.networkHash ?? null;
    const setup = input.setupHash ?? null;

    const [known] = await tx`
      update signups set last_seen_at = now()
      where account_id = ${input.accountId} and product_id is not distinct from ${product}::uuid
      returning id, group_id, created_at, email_hash, device_hash, imported_at,
                created_at < now() - interval '7 days' as settled`;
    if (known) {
      const id = known.id as string;
      let groupId = known.group_id as string | null;
      let email = known.email_hash as string | null;
      if (known.device_hash === null) {
        // The first visit of an account your server sent. An email it came without is filled in.
        if (email === null && input.emailHash) {
          email = input.emailHash;
          await tx`
            update signups set email_hash = ${email}, email_masked = ${input.emailMasked}, email_throwaway = ${input.throwaway ?? false}
            where id = ${id}`;
        }
        if (known.imported_at !== null || known.settled) {
          // Someone who already uses your product, so the network they are on says nothing. If
          // another account in real use has this browser, two people share it; a new account
          // there is the same person's.
          await tx`update signups set device_hash = ${device} where id = ${id}`;
          await tx`
            update signups set kept_apart = 'in_use_together', kept_apart_at = now()
            where id = ${id} and kept_apart is null and exists (
              select 1 from signups o
              where o.device_hash = ${device} and o.id <> ${id} and o.product_id is not distinct from ${product}::uuid
                and (o.imported_at is not null or o.created_at < now() - interval '7 days')
                and (${email}::text is null or o.email_hash is distinct from ${email}))`;
        } else {
          // A new account your server reported a moment before its browser did.
          await tx`
            update signups set device_hash = ${device}, network_hash = ${network}, setup_hash = ${setup}
            where id = ${id}`;
        }
        groupId = (await linkSignup(tx, id)) ?? groupId;
      }
      if (groupId) {
        const split = await tx`
          update signups n set kept_apart = 'in_use_together', kept_apart_at = now()
          where n.group_id = ${groupId} and n.id <> ${id} and n.kept_apart is null
            and n.created_at > ${known.created_at as Date} and n.created_at < now() - interval '7 days'
            and not exists (
              select 1 from signups o
              where o.group_id = ${groupId} and o.id <> n.id and n.email_hash is not null and o.email_hash = n.email_hash)
            and (${email}::text is null or n.email_hash is distinct from ${email})
          returning n.id`;
        if (split.length > 0) await regroup(tx, groupId);
        else await tx`update groups set updated_at = now() where id = ${groupId}`;
      }
      return "known" as const;
    }

    const [signup] = await tx`
      insert into signups (product_id, account_id, device_hash, email_hash, email_masked, network_hash, setup_hash, email_throwaway)
      values (${product}::uuid, ${input.accountId}, ${device}, ${input.emailHash}, ${input.emailMasked},
              ${network}, ${setup}, ${input.throwaway ?? false})
      returning id`;
    return (await linkSignup(tx, signup!.id as string)) ? "linked" : "new";
  });
}

export type ImportedAccount = Pick<SignupInput, "accountId" | "emailHash" | "emailMasked" | "throwaway">;
export type ImportCounts = { added: number; known: number; linked: number };

/**
 * Accounts your own system sent, without a browser. `existing` marks people who already use
 * your product. Sending an account again adds nothing, except that a missing email is filled
 * in. Only a repeat with `existing` false, which your product sends at sign-in, counts as use;
 * uploading the same list again doesn't prolong how long records are kept.
 */
export async function importAccounts(
  sql: Sql,
  productId: ProductId,
  accounts: ImportedAccount[],
  existing: boolean,
): Promise<ImportCounts> {
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(${SIGNUP_LOCK})`;
    const counts: ImportCounts = { added: 0, known: 0, linked: 0 };
    // An account listed twice counts once, with its email if either line has one.
    const byId = new Map<string, ImportedAccount>();
    for (const a of accounts) if (!byId.get(a.accountId)?.emailHash) byId.set(a.accountId, a);
    const list = [...byId.values()];
    counts.known = accounts.length - list.length;
    if (list.length === 0) return counts;

    const mailboxes = list.map((a) => a.emailHash).filter((h) => h !== null);
    const taken = new Set(
      mailboxes.length === 0
        ? []
        : (
            await tx`
              select distinct email_hash from signups
              where email_hash in ${tx(mailboxes)} and product_id is not distinct from ${productId}::uuid`
          ).map((r) => r.email_hash as string),
    );
    const here = new Map(
      (
        await tx`
          select id, account_id, email_hash from signups
          where account_id in ${tx(list.map((a) => a.accountId))} and product_id is not distinct from ${productId}::uuid`
      ).map((r) => [r.account_id as string, r]),
    );
    if (!existing && here.size > 0) {
      await tx`update signups set last_seen_at = now() where id in ${tx([...here.values()].map((r) => r.id as string))}`;
    }
    const fresh = list.filter((a) => !here.has(a.accountId));
    const ids = new Map<string, string>();
    if (fresh.length > 0) {
      const importedAt = existing ? new Date() : null;
      const rows = fresh.map((a) => ({
        product_id: productId,
        account_id: a.accountId,
        email_hash: a.emailHash,
        email_masked: a.emailMasked,
        email_throwaway: a.throwaway ?? false,
        imported_at: importedAt,
      }));
      for (const r of await tx`insert into signups ${tx(rows)} returning id, account_id`) ids.set(r.account_id as string, r.id as string);
      counts.added = fresh.length;
    }

    for (const a of list) {
      const known = here.get(a.accountId);
      if (known) {
        counts.known++;
        if (known.email_hash !== null || a.emailHash === null) continue;
        await tx`
          update signups set email_hash = ${a.emailHash}, email_masked = ${a.emailMasked}, email_throwaway = ${a.throwaway ?? false}
          where id = ${known.id as string}`;
      }
      // Without a browser, only a mailbox seen before can link an account.
      if (a.emailHash === null) continue;
      if (!taken.has(a.emailHash)) taken.add(a.emailHash);
      else if (await linkSignup(tx, (known?.id as string | undefined) ?? ids.get(a.accountId)!)) counts.linked++;
    }
    return counts;
  });
}

/**
 * Finds the accounts one sign-up belongs with and groups them; returns the group, or null
 * when it matches none. Every way an account can arrive uses these rules. The caller holds
 * the sign-up lock.
 */
async function linkSignup(tx: Tx, signupId: string): Promise<string | null> {
  const [s] = await tx`
    select product_id, device_hash, email_hash, email_masked, network_hash, setup_hash, email_throwaway,
           kept_apart, group_id, matched_signup
    from signups where id = ${signupId}`;
  if (!s || s.kept_apart === "owner") return null;
  const product = s.product_id as ProductId;
  const device = s.device_hash as string | null;
  const network = s.network_hash as string | null;
  const setup = s.setup_hash as string | null;
  const email = s.email_hash as string | null;
  const open = s.kept_apart === null;
  // The company domain when it's a work address: colleagues are never linked by network.
  const at = (s.email_masked as string).split("@")[1];
  const domain = at && isWorkEmail(`x@${at}`) ? at : null;

  let match: string | null = null;
  // A network link found earlier stays: a clue that arrives later only adds to it.
  if (network && open && s.matched_signup === null) {
    const [busy] = await tx`
      select count(*)::int as n from signups
      where network_hash = ${network} and id <> ${signupId} and created_at > now() - interval '30 days'
        and product_id is not distinct from ${product}::uuid`;
    if ((busy?.n as number) < BUSY_NETWORK) {
      const [m] = await tx`
        select id from signups m
        where m.network_hash = ${network} and m.id <> ${signupId} and m.kept_apart is null
          and m.product_id is not distinct from ${product}::uuid and m.device_hash <> ${device}
          and m.created_at > now() - interval '60 days'
          and ((${setup}::text is not null and m.setup_hash = ${setup}) or (${s.email_throwaway as boolean} and m.email_throwaway))
          and (${domain}::text is null or (
            split_part(m.email_masked, '@', 2) <> ${domain}
            and not exists (
              select 1 from signups c
              where m.group_id is not null and c.group_id = m.group_id and split_part(c.email_masked, '@', 2) = ${domain})))
        order by m.created_at desc limit 1`;
      match = (m?.id as string | undefined) ?? null;
      if (match) await tx`update signups set matched_signup = ${match} where id = ${signupId}`;
    }
  }

  const matches = await tx`
    select id, group_id from signups m
    where m.id <> ${signupId} and m.kept_apart is distinct from 'owner' and m.product_id is not distinct from ${product}::uuid
      and ((${email}::text is not null and m.email_hash = ${email})
           or (${open} and m.kept_apart is null and (m.device_hash = ${device} or m.id = ${match}::uuid)))
    order by m.created_at`;
  if (matches.length === 0) return null;

  // The account's own group counts too: it may already have one when a clue arrives later.
  const own = s.group_id as string | null;
  const groupIds = [...new Set([...matches.map((m) => m.group_id as string | null), own].filter((id) => id !== null))];
  const target = groupIds[0] ?? (await newGroup(tx, product));

  for (const other of groupIds.slice(1)) {
    const [a, b] = await tx`select id, status, feature_usage from groups where id in (${target}, ${other})`;
    const keep = a?.id === target ? a : b;
    const gone = a?.id === target ? b : a;
    const status =
      STATUS_RANK[gone!.status as GroupStatus] > STATUS_RANK[keep!.status as GroupStatus] ? gone!.status : keep!.status;
    // An explanation that advised no offer for either side still holds for the whole group.
    await tx`
      update offers set live = false, updated_at = now()
      where group_id = ${target} and live
        and exists (select 1 from diagnoses d where d.group_id = ${other} and d.offer_type in ('throttle', 'do nothing'))`;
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
  return target;
}

async function newGroup(tx: Tx, productId: ProductId): Promise<string> {
  const [group] = await tx`
    insert into groups (label, product_id) values (${`group-${randomBytes(3).toString("hex")}`}, ${productId}::uuid)
    returning id`;
  return group!.id as string;
}

/**
 * Rebuilds a group after accounts left it or were kept apart. A shared mailbox always
 * connects two accounts; a shared browser or network only connects accounts not kept apart;
 * accounts a person set apart connect to nothing. The largest connected part keeps the
 * group (and its status, note and feature use), other parts of two or more become new
 * groups, and accounts left alone leave. A group left with fewer than two accounts goes.
 */
export async function regroup(tx: Tx, groupId: string): Promise<void> {
  await tx`update signups set group_id = null where group_id = ${groupId} and kept_apart = 'owner'`;
  const rows = await tx`
    select id, device_hash, email_hash, matched_signup, kept_apart, created_at
    from signups where group_id = ${groupId} order by created_at`;
  const parent = new Map<string, string>(rows.map((r) => [r.id as string, r.id as string]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(id, root);
    return root;
  };
  for (const a of rows) {
    for (const b of rows) {
      if (a.id === b.id) continue;
      const mailbox = a.email_hash !== null && a.email_hash === b.email_hash;
      const open = a.kept_apart === null && b.kept_apart === null;
      const near = (a.device_hash !== null && a.device_hash === b.device_hash) || a.matched_signup === b.id || b.matched_signup === a.id;
      if (mailbox || (open && near)) parent.set(find(a.id as string), find(b.id as string));
    }
  }
  const parts = new Map<string, string[]>();
  for (const r of rows) {
    const root = find(r.id as string);
    parts.set(root, [...(parts.get(root) ?? []), r.id as string]);
  }
  // Largest first; among equals, the one with the earliest sign-up (rows are in that order).
  const ordered = [...parts.values()].sort((x, y) => y.length - x.length);
  const [first, ...rest] = ordered;
  if (!first || first.length < 2) {
    await tx`delete from groups where id = ${groupId}`;
    return;
  }
  const [group] = await tx`select product_id from groups where id = ${groupId}`;
  for (const part of rest) {
    if (part.length >= 2) {
      const id = await newGroup(tx, (group?.product_id as string | null) ?? null);
      await tx`update signups set group_id = ${id} where id in ${tx(part)}`;
    } else {
      await tx`update signups set group_id = null where id in ${tx(part)}`;
    }
  }
  await tx`update groups set updated_at = now() where id = ${groupId}`;
}

/** A person says this account is not the same person as the others. It is never grouped again. */
export async function keepApart(sql: Sql, signupId: string): Promise<boolean> {
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(${SIGNUP_LOCK})`;
    const [row] = await tx`
      update signups set kept_apart = 'owner', kept_apart_at = now() where id = ${signupId} returning group_id`;
    if (!row) return false;
    if (row.group_id) await regroup(tx, row.group_id as string);
    return true;
  });
}

/**
 * Deletes sign-ups, then the offer views and accepts of any browser no longer behind a
 * sign-up in that product, then rebuilds the groups they were in.
 */
async function removeSignups(tx: Tx, ids: string[]): Promise<number> {
  const groups = new Set<string>();
  let removed = 0;
  for (let i = 0; i < ids.length; i += BATCH) {
    const gone = await tx`
      delete from signups where id in ${tx(ids.slice(i, i + BATCH))} returning group_id, device_hash`;
    removed += gone.length;
    for (const row of gone) if (row.group_id) groups.add(row.group_id as string);
    const devices = [...new Set(gone.map((row) => row.device_hash as string | null).filter((d) => d !== null))];
    if (devices.length > 0) {
      await tx`
        delete from offer_events e using groups g
        where e.group_id = g.id and e.device_hash in ${tx(devices)}
          and not exists (
            select 1 from signups s where s.device_hash = e.device_hash and s.product_id is not distinct from g.product_id)`;
    }
  }
  for (const id of groups) await regroup(tx, id);
  return removed;
}

/** Deletes everything kept about one account, for a deletion request. Returns how many sign-ups went. */
export async function forgetAccount(sql: Sql, productId: ProductId, accountId: string): Promise<number> {
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(${SIGNUP_LOCK})`;
    const rows = await tx`
      select id from signups where account_id = ${accountId} and product_id is not distinct from ${productId}::uuid`;
    return removeSignups(tx, rows.map((r) => r.id as string));
  });
}

/**
 * Daily clean-up: wipes network and browser-setup fingerprints older than 30 days, deletes
 * sign-ups not seen for `months` months, and offer views and accepts older than that.
 * Returns how many sign-ups were deleted.
 */
export async function purgeExpired(sql: Sql, months: number): Promise<number> {
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(${SIGNUP_LOCK})`;
    await tx`
      update signups set network_hash = null, setup_hash = null
      where created_at < now() - interval '30 days' and (network_hash is not null or setup_hash is not null)`;
    const rows = await tx`select id from signups where last_seen_at < now() - make_interval(months => ${months})`;
    const removed = await removeSignups(tx, rows.map((r) => r.id as string));
    await tx`delete from offer_events where day < current_date - make_interval(months => ${months})`;
    return removed;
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
export async function recordFeatureUse(
  sql: Sql,
  productId: ProductId,
  deviceHash: string,
  feature: string,
): Promise<"recorded" | "ignored"> {
  const rows = await sql`
    update groups g
    set feature_usage = jsonb_set(
          g.feature_usage, array[${feature}::text],
          to_jsonb(coalesce((g.feature_usage ->> ${feature}::text)::int, 0) + 1)),
        updated_at = now()
    where g.id = (
        select s.group_id from signups s
        where s.device_hash = ${deviceHash} and s.group_id is not null
          and s.product_id is not distinct from ${productId}::uuid
        order by s.last_seen_at desc limit 1)
      and (jsonb_exists(g.feature_usage, ${feature}::text)
           or (select count(*) from jsonb_object_keys(g.feature_usage)) < ${MAX_FEATURES})
    returning g.id`;
  return rows.length > 0 ? "recorded" : "ignored";
}

/** Your server reports that an account now pays. Its group, if any, is marked converted. */
export async function recordPaid(
  sql: Sql,
  productId: ProductId,
  accountId: string,
  amount: number | null,
): Promise<"unknown_account" | "paid" | "converted"> {
  const [row] = await sql`
    update signups
    set paid_at = coalesce(paid_at, now()), paid_monthly = coalesce(${amount}::numeric, paid_monthly)
    where account_id = ${accountId} and product_id is not distinct from ${productId}::uuid
    returning group_id`;
  if (!row) return "unknown_account";
  if (!row.group_id) return "paid";
  await sql`update groups set status = 'converted', updated_at = now() where id = ${row.group_id as string}`;
  return "converted";
}

export type LinkReason = "same browser" | "same mailbox" | "same network and setup" | "throwaway email";

export type GroupMember = {
  signupId: string;
  accountId: string;
  emailMasked: string;
  reasons: LinkReason[];
  paid: boolean;
  signedUpAt: Date;
};

export type GroupRow = {
  id: string;
  /** The product the group belongs to: null for the main product. */
  productId: ProductId;
  label: string;
  status: GroupStatus;
  note: string;
  featureUsage: Usage;
  accounts: number;
  paidAccounts: number;
  emails: string[];
  firstSeen: Date;
  lastSeen: Date;
  /** How sure Rebound is that one person or team is behind the group, 0 to 1. */
  confidence: number;
  members: GroupMember[];
};

type MemberRow = {
  id: string;
  account_id: string;
  email_masked: string;
  /** Empty until the account's first visit, when your server sent it. */
  device_hash: string | null;
  email_hash: string | null;
  matched_signup: string | null;
  kept_apart: string | null;
  email_throwaway: boolean;
  paid_at: Date | null;
  created_at: Date;
};

/** Why each account sits in its group, worked out from the group's sign-ups. */
export function linkReasons(rows: MemberRow[]): Map<string, LinkReason[]> {
  const out = new Map<string, LinkReason[]>();
  for (const s of rows) {
    const others = rows.filter((o) => o.id !== s.id);
    const reasons: LinkReason[] = [];
    if (s.kept_apart === null && s.device_hash !== null && others.some((o) => o.kept_apart === null && o.device_hash === s.device_hash))
      reasons.push("same browser");
    if (s.email_hash !== null && others.some((o) => o.email_hash === s.email_hash)) reasons.push("same mailbox");
    if (s.kept_apart === null && others.some((o) => o.kept_apart === null && (o.matched_signup === s.id || s.matched_signup === o.id)))
      reasons.push("same network and setup");
    if (s.email_throwaway) reasons.push("throwaway email");
    out.set(s.id, reasons);
  }
  return out;
}

/**
 * A shared browser or mailbox is a strong clue; the network and setup together are weaker.
 * Throwaway addresses add a little.
 */
export function confidenceOf(reasons: LinkReason[][]): number {
  const has = (r: LinkReason) => reasons.some((list) => list.includes(r));
  let c = has("same browser") && has("same mailbox") ? 0.95 : has("same browser") ? 0.9 : has("same mailbox") ? 0.8 : 0.6;
  if (has("throwaway email")) c = Math.min(0.97, c + 0.05);
  return c;
}

export type GroupFilter = {
  status?: GroupStatus;
  id?: string;
  /** Only this product's groups (null: the main product). Leave out for every product. */
  productId?: ProductId;
};

/** Groups for the admin screen and the API, largest first. */
export async function listGroups(sql: Sql, filter: GroupFilter = {}): Promise<GroupRow[]> {
  const { status, id } = filter;
  const anyProduct = filter.productId === undefined;
  const groups = await sql`
    select g.id, g.product_id, g.label, g.status, g.note, g.feature_usage
    from groups g
    where (${status ?? null}::text is null or g.status = ${status ?? null})
      and (${id ?? null}::uuid is null or g.id = ${id ?? null}::uuid)
      and (${anyProduct} or g.product_id is not distinct from ${filter.productId ?? null}::uuid)`;
  if (groups.length === 0) return [];
  const members = (await sql`
    select id, account_id, email_masked, device_hash, email_hash, matched_signup, kept_apart, email_throwaway,
           paid_at, created_at, last_seen_at, group_id
    from signups where group_id in ${sql(groups.map((g) => g.id as string))}
    order by created_at`) as unknown as Array<MemberRow & { group_id: string; last_seen_at: Date }>;
  const byGroup = new Map<string, typeof members>();
  for (const m of members) byGroup.set(m.group_id, [...(byGroup.get(m.group_id) ?? []), m]);

  return groups
    .map((g) => {
      const rows = byGroup.get(g.id as string) ?? [];
      const reasons = linkReasons(rows);
      return {
        id: g.id as string,
        productId: (g.product_id as string | null) ?? null,
        label: g.label as string,
        status: g.status as GroupStatus,
        note: g.note as string,
        featureUsage: g.feature_usage as Usage,
        accounts: rows.length,
        paidAccounts: rows.filter((r) => r.paid_at !== null).length,
        emails: [...new Set(rows.map((r) => r.email_masked).filter((e) => e !== "hidden"))].sort(),
        firstSeen: new Date(Math.min(...rows.map((r) => r.created_at.getTime()))),
        lastSeen: new Date(Math.max(...rows.map((r) => r.last_seen_at.getTime()))),
        confidence: confidenceOf([...reasons.values()]),
        members: rows.map((r) => ({
          signupId: r.id,
          accountId: r.account_id,
          emailMasked: r.email_masked,
          reasons: reasons.get(r.id) ?? [],
          paid: r.paid_at !== null,
          signedUpAt: r.created_at,
        })),
      };
    })
    .filter((g) => g.accounts > 0)
    .sort((a, b) => b.accounts - a.accounts || b.lastSeen.getTime() - a.lastSeen.getTime())
    .slice(0, 500);
}

export async function updateGroup(sql: Sql, id: string, status: GroupStatus, note?: string): Promise<boolean> {
  const rows = await sql`
    update groups set status = ${status}, note = coalesce(${note ?? null}::text, note), updated_at = now()
    where id = ${id} returning id`;
  return rows.length > 0;
}

/** Counts for the admin screen: one product's, or every product's when productId is left out. */
export async function totals(sql: Sql, productId?: ProductId) {
  const any = productId === undefined;
  const p = productId ?? null;
  const [row] = await sql`
    select (select count(*) from signups where ${any} or product_id is not distinct from ${p}::uuid)::int as signups,
           (select count(*) from signups where group_id is not null and (${any} or product_id is not distinct from ${p}::uuid))::int as grouped,
           (select count(*) from groups where ${any} or product_id is not distinct from ${p}::uuid)::int as groups`;
  return { signups: row!.signups as number, grouped: row!.grouped as number, groups: row!.groups as number };
}
