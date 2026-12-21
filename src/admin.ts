import { html, raw } from "hono/html";

import { GROUP_STATUSES, type GroupStatus } from "./signals.js";
import { AI_WRITTEN } from "./ai-marking.js";
import type { AccountList } from "./import.js";
import type { GroupRow, ImportCounts, LinkReason } from "./store.js";
import type { Diagnosis, SavedOffer, Settings } from "./advice.js";
import { billingLabel, pct, tooFewToTell, type Proposal } from "./experiments.js";
import { featureLabel, type FeatureStat, type PlanSuggestion } from "./plans.js";
import type { RefinedPlan } from "./plans-ai.js";
import type { CreatedPlan, Experiment, GroupTest } from "./pricing.js";
import { OFFER_PERIODS, type InAppOffer } from "./offers.js";
import { allowed, type Product, type SignedIn, type TeamMember } from "./team.js";

const REASON_LABEL: Record<LinkReason, string> = {
  "same browser": "Same browser",
  "same mailbox": "Same mailbox",
  "same network and setup": "Same network and browser setup",
  "throwaway email": "Throwaway email",
};

export const STATUS_LABEL: Record<GroupStatus, string> = {
  open: "To do",
  contacted: "Contacted",
  legitimate: "Real shared use",
  converted: "Converted",
};

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

const STYLE = `
  :root { --paper:#f6f7f4; --ink:#102a43; --muted:#556677; --line:#dde1da; --money:#0e7c5a; --money-soft:#e3f4ec; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--paper); color:var(--ink); font:15px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-variant-numeric: tabular-nums; }
  main { max-width: 1100px; margin: 0 auto; padding: 32px 20px 64px; }
  header { display:flex; align-items:center; justify-content:space-between; gap:16px; flex-wrap:wrap; }
  h1 { font-size: 28px; letter-spacing: -0.02em; margin: 0; }
  .lede { color: var(--muted); margin: 6px 0 0; max-width: 60ch; }
  .stats { display:flex; gap:12px; margin: 24px 0; flex-wrap:wrap; }
  .stat { background:#fff; border:1px solid var(--line); border-radius:12px; padding:14px 18px; min-width:160px; }
  .stat b { display:block; font-size:24px; }
  .stat span { color: var(--muted); font-size: 13px; }
  nav a { color: var(--muted); text-decoration:none; padding:6px 10px; border-radius:8px; font-size:14px; }
  nav a[aria-current="page"] { background: var(--ink); color:#fff; }
  .saved { background: var(--money-soft); color: var(--money); border-radius:8px; padding:8px 12px; margin-top:16px; }
  .group { background:#fff; border:1px solid var(--line); border-radius:12px; padding:18px; margin-top:12px; display:grid; grid-template-columns: 1fr 280px; gap:20px; }
  .group h2 { font-size:17px; margin:0; }
  .meta { color: var(--muted); font-size: 13px; margin-top: 2px; }
  .emails { margin: 10px 0 0; padding:0; list-style:none; display:flex; flex-wrap:wrap; gap:6px; }
  .emails li, .chip { border:1px solid var(--line); border-radius:999px; padding:2px 10px; font-size:13px; }
  .chips { display:flex; flex-wrap:wrap; gap:6px; margin-top:10px; }
  .chip b { color: var(--money); font-weight:600; }
  .paid { color: var(--money); font-weight:600; }
  form label { display:block; font-size:13px; color:var(--muted); margin-bottom:4px; }
  select, textarea { width:100%; font:inherit; color:inherit; border:1px solid var(--line); border-radius:8px; padding:7px 9px; background: var(--paper); }
  textarea { min-height: 64px; resize: vertical; margin-top:8px; }
  button { margin-top:8px; font:inherit; font-weight:600; background: var(--ink); color:#fff; border:0; border-radius:8px; padding:8px 14px; cursor:pointer; }
  :focus-visible { outline: 2px solid #2f6fb0; outline-offset: 2px; }
  .empty { background:#fff; border:1px dashed var(--line); border-radius:12px; padding:28px; margin-top:12px; color: var(--muted); }
  code { background:#fff; border:1px solid var(--line); border-radius:6px; padding:1px 5px; font-size: 13px; }
  details { margin-top: 12px; }
  summary { cursor: pointer; color: var(--muted); font-size: 14px; }
  .members { list-style:none; padding:0; margin:8px 0 0; }
  .members li { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:8px 0; border-top:1px solid var(--line); font-size:14px; }
  .members .why { color: var(--muted); font-size: 13px; }
  .members form button { margin:0; background:#fff; color:var(--ink); border:1px solid var(--line); font-weight:500; padding:5px 10px; font-size:13px; }
  .forget { background:#fff; border:1px solid var(--line); border-radius:12px; padding:18px; margin-top:32px; }
  .forget h2 { font-size:17px; margin:0 0 4px; }
  .forget p { color: var(--muted); margin:0 0 10px; font-size:14px; }
  .forget input { font:inherit; border:1px solid var(--line); border-radius:8px; padding:7px 9px; background: var(--paper); min-width: 260px; }
  .bar { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; margin-bottom:24px; padding-bottom:12px; border-bottom:1px solid var(--line); }
  .bar strong { font-size:16px; }
  .bar .who { color: var(--muted); font-size:13px; }
  .panel { background:#fff; border:1px solid var(--line); border-radius:12px; padding:18px; margin-top:16px; }
  .panel h2 { font-size:17px; margin:0 0 4px; }
  .panel p { color: var(--muted); margin:0 0 10px; font-size:14px; }
  .panel input, .panel select { font:inherit; border:1px solid var(--line); border-radius:8px; padding:7px 9px; background: var(--paper); width:auto; }
  table { width:100%; border-collapse: collapse; font-size:14px; }
  th, td { text-align:left; padding:10px 8px; border-top:1px solid var(--line); vertical-align: middle; }
  th { color: var(--muted); font-weight:500; font-size:13px; border-top:0; }
  td form { display:inline-flex; gap:6px; align-items:center; margin:0; }
  td button, .quiet { margin:0; background:#fff; color:var(--ink); border:1px solid var(--line); font-weight:500; padding:5px 10px; font-size:13px; }
  .once { background: var(--money-soft); border:1px solid var(--money); border-radius:12px; padding:16px 18px; margin-top:16px; }
  .once code { display:inline-block; margin-top:4px; font-size:14px; word-break: break-all; }
  .once p { margin: 0 0 8px; }
  .products { display:flex; gap:6px; flex-wrap:wrap; margin-top:12px; }
  .open { display:inline-block; margin-top:10px; font-size:14px; color: var(--ink); font-weight:600; }
  .live { color: var(--money); font-weight:600; }
  .error { background:#fdecea; color:#8a1c12; border-radius:8px; padding:8px 12px; margin-top:16px; }
  .hint { background:#fff; border:1px dashed var(--line); border-radius:12px; padding:14px 18px; color: var(--muted); font-size:14px; }
  .draft { white-space: pre-wrap; background: var(--paper); border:1px solid var(--line); border-radius:8px; padding:12px; font-size:14px; }
  .grid2 { display:grid; grid-template-columns: 1fr 1fr; gap:12px; }
  .field { margin-top:10px; }
  .field input, .field textarea, .field select { width:100%; }
  .check { display:flex; gap:8px; align-items:center; margin-top:12px; color: var(--ink); font-size:14px; }
  .check input { width:auto; }
  .plan { border-top:1px solid var(--line); padding-top:14px; margin-top:14px; }
  .plan h3 { font-size:15px; margin:0 0 6px; }
  .actions { display:flex; gap:8px; }
  .actions form { margin:0; }
  .filters { display:flex; gap:8px; align-items:center; margin-top:12px; }
  .filters label { margin:0; }
  .filters button { margin:0; }
  button:disabled { opacity:.45; cursor:not-allowed; }
  @media (max-width: 760px) { .grid2 { grid-template-columns: 1fr; } }
  @media (max-width: 760px) { .group { grid-template-columns: 1fr; } }
`;

/** The bar at the top of every admin page: who is signed in and, for owners and admins, the other pages. */
function layout(who: SignedIn, current: "groups" | "plans" | "experiments" | "team" | "products" | "settings", title: string, body: unknown) {
  const links: Array<[typeof current, string, string]> = [["groups", "/admin", "Groups"]];
  if (allowed(who, "admin")) {
    links.push(
      ["plans", "/admin/plans", "Plans"],
      ["experiments", "/admin/experiments", "Price tests"],
      ["team", "/admin/team", "Team"],
      ["products", "/admin/products", "Products"],
      ["settings", "/admin/settings", "Settings"],
    );
  }
  return html`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>${title} · Rebound</title>
    <style>${raw(STYLE)}</style>
  </head>
  <body>
    <main>
      <div class="bar">
        <strong>Rebound</strong>
        <nav aria-label="Pages">
          ${links.map(([key, href, label]) => html`<a href="${href}" ${key === current ? html`aria-current="page"` : ""}>${label}</a>`)}
        </nav>
        <span class="who">Signed in as ${who.name} (${ROLE_LABEL[who.role]})</span>
      </div>
      ${body}
    </main>
  </body>
</html>`;
}

const ROLE_LABEL = { owner: "owner", admin: "admin", member: "member" } as const;

function topFeatures(usage: Record<string, number>) {
  return Object.entries(usage)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
}

/** Attributes that tell software the text inside was written by AI. */
const AI_TEXT = raw(`data-ai-generated="true" data-digital-source-type="${AI_WRITTEN}"`);

export function adminPage(props: {
  who: SignedIn;
  groups: GroupRow[];
  counts: { signups: number; grouped: number; groups: number };
  filter: GroupStatus | undefined;
  /** "main", a product id, or undefined for every product. */
  product?: string | undefined;
  products?: Product[];
  /** Groups whose offer is live. */
  live?: Set<string>;
  saved: boolean;
  forgotten?: number | null;
  /** What came of an uploaded list of existing users. */
  upload?: { problem: string } | { counts: ImportCounts; list: AccountList } | null;
}) {
  const { who, groups, counts, filter, saved, forgotten = null, product, products = [], live = new Set<string>(), upload = null } = props;
  const tabs: Array<[GroupStatus | undefined, string]> = [
    [undefined, "All"],
    ...GROUP_STATUSES.map((s): [GroupStatus, string] => [s, STATUS_LABEL[s]]),
  ];
  const productSelect = html`<select name="product" aria-label="Product" style="width:auto">
    <option value="main">Main product</option>
    ${products.map((p) => html`<option value="${p.id}" ${product === p.id ? html`selected` : ""}>${p.name}</option>`)}
  </select>`;
  const query = (status: GroupStatus | undefined, p: string | undefined) => {
    const q = new URLSearchParams();
    if (status) q.set("status", status);
    if (p) q.set("product", p);
    const text = q.toString();
    return `/admin${text ? `?${text}` : ""}`;
  };
  const productName = (id: string | null) => (id === null ? "Main product" : (products.find((p) => p.id === id)?.name ?? "Product"));

  return layout(
    who,
    "groups",
    "Groups",
    html`
      <header>
        <div>
          <h1>Repeat free sign-ups</h1>
          <p class="lede">Accounts that share a browser or a mailbox, or a network and browser setup, are grouped together. Each group is likely one person or team using your free plan more than once.</p>
        </div>
        <nav aria-label="Filter by status">
          ${tabs.map(
            ([value, label]) =>
              html`<a href="${query(value, product)}" ${filter === value ? html`aria-current="page"` : ""}>${label}</a>`,
          )}
        </nav>
      </header>
      ${products.length > 0
        ? html`<nav class="products" aria-label="Filter by product">
            ${([[undefined, "Every product"], ["main", "Main product"], ...products.map((p) => [p.id, p.name])] as Array<[string | undefined, string]>).map(
              ([value, label]) =>
                html`<a href="${query(filter, value)}" ${product === value ? html`aria-current="page"` : ""}>${label}</a>`,
            )}
          </nav>`
        : ""}

      ${saved ? html`<p class="saved" role="status">Saved.</p>` : ""}
      ${upload === null
        ? ""
        : "problem" in upload
          ? html`<p class="error" role="alert">${upload.problem}</p>`
          : html`<p class="saved" role="status">${upload.counts.added} ${upload.counts.added === 1 ? "account" : "accounts"} added${upload.counts.known > 0 ? `, ${upload.counts.known} already here` : ""}. ${upload.counts.linked > 0 ? `${upload.counts.linked} of them ${upload.counts.linked === 1 ? "belongs" : "belong"} with another account.` : upload.counts.added > 0 ? "No repeats among them so far." : ""}${upload.list.skipped > 0 ? ` ${upload.list.skipped} repeated or incomplete lines left out.` : ""}${upload.list.ignoredColumns.length > 0 ? ` Not kept: ${upload.list.ignoredColumns.join(", ")}.` : ""}</p>`}
      ${forgotten !== null
        ? html`<p class="saved" role="status">${forgotten > 0 ? "Deleted everything kept about that account." : "No sign-up has that account id. Nothing was deleted."}</p>`
        : ""}

      <section class="stats" aria-label="Totals">
        <div class="stat"><b>${counts.groups}</b><span>groups found</span></div>
        <div class="stat"><b>${counts.grouped}</b><span>accounts in a group</span></div>
        <div class="stat"><b>${counts.signups}</b><span>sign-ups recorded</span></div>
      </section>

      ${groups.length === 0
        ? html`<div class="empty">
            ${filter
              ? html`No groups marked “${STATUS_LABEL[filter]}”.`
              : html`No groups yet. Add the snippet to your sign-up page and call <code>Rebound.signup(accountId, email)</code> after each new account and sign-in. Groups appear here once two accounts share a browser or mailbox.`}
          </div>`
        : groups.map(
            (g) => html`<article class="group" id="g-${g.id}">
              <div>
                <h2>${g.accounts} free accounts</h2>
                <p class="meta">
                  ${products.length > 0 ? html`${productName(g.productId)} · ` : ""}${g.label} · first seen ${day.format(g.firstSeen)} · last seen ${day.format(g.lastSeen)}
                  ${g.paidAccounts > 0 ? html` · <span class="paid">${g.paidAccounts} paying</span>` : ""}
                  ${live.has(g.id) ? html` · <span class="live">offer live</span>` : ""}
                </p>
                ${g.emails.length > 0 ? html`<ul class="emails">${g.emails.map((e) => html`<li>${e}</li>`)}</ul>` : ""}
                ${Object.keys(g.featureUsage).length > 0
                  ? html`<div class="chips" aria-label="Features used">
                      ${topFeatures(g.featureUsage).map(([name, count]) => html`<span class="chip">${name} <b>${count}</b></span>`)}
                    </div>`
                  : ""}
                <details>
                  <summary>Why these accounts are grouped (${Math.round(g.confidence * 100)}% sure)</summary>
                  <ul class="members">
                    ${g.members.map(
                      (m) => html`<li>
                        <span>${m.emailMasked === "hidden" ? "No email" : m.emailMasked}${m.paid ? html` · <span class="paid">pays</span>` : ""}<br /><span class="why">${m.reasons.map((r) => REASON_LABEL[r]).join(", ") || "Linked through the others"}</span></span>
                        <form method="post" action="/admin/signups/${m.signupId}/apart">
                          <button type="submit" title="Remove this account from the group and never group it again">Not the same person</button>
                        </form>
                      </li>`,
                    )}
                  </ul>
                </details>
                <a class="open" href="/admin/groups/${g.id}">Explain and make an offer</a>
              </div>
              <form method="post" action="/admin/groups/${g.id}">
                <label for="s-${g.id}">Status</label>
                <select id="s-${g.id}" name="status">
                  ${GROUP_STATUSES.map(
                    (s) => html`<option value="${s}" ${s === g.status ? html`selected` : ""}>${STATUS_LABEL[s]}</option>`,
                  )}
                </select>
                <textarea name="note" aria-label="Note" maxlength="1000" placeholder="Note (optional)">${g.note}</textarea>
                <input type="hidden" name="back" value="${filter ?? ""}" />
                <input type="hidden" name="product" value="${product ?? ""}" />
                <button type="submit">Save</button>
              </form>
            </article>`,
          )}

      ${allowed(who, "admin")
        ? html`<section class="forget" aria-labelledby="import-title">
            <h2 id="import-title">Bring in your existing users</h2>
            <p>Upload a list of people on your free plan as CSV, with the headings <code>account_id</code> and <code>email</code>. Other columns are ignored, email addresses are never stored in full, and people who already pay are best left out. Your server can <a href="https://github.com/fathyshalaby/rebounds/blob/main/docs/integrate.md#accounts-from-your-own-system">send them too</a>.</p>
            <form method="post" action="/admin/import" enctype="multipart/form-data">
              ${products.length > 0 ? productSelect : ""}
              <input name="list" type="file" aria-label="List of existing users" required accept=".csv,.tsv,.txt,text/csv,text/plain" />
              <button type="submit">Bring them in</button>
            </form>
          </section>
          <section class="forget" aria-labelledby="forget-title">
            <h2 id="forget-title">Delete someone's data</h2>
            <p>For a deletion request: enter the account id from your product. Everything Rebound keeps about that account is deleted, and its group is rebuilt without it.</p>
            <form method="post" action="/admin/forget">
              ${products.length > 0 ? productSelect : ""}
              <input name="account_id" aria-label="Account id" required maxlength="200" placeholder="Account id, e.g. user_123" />
              <button type="submit">Delete</button>
            </form>
          </section>`
        : ""}`,
  );
}

const ROLE_HELP: Record<"admin" | "member", string> = {
  admin: "Admins also manage the team, products and deletion requests.",
  member: "Members work through groups: set statuses, write notes and split accounts.",
};

export function teamPage(props: {
  who: SignedIn;
  users: TeamMember[];
  shown?: { name: string; password: string } | null;
  saved?: boolean;
}) {
  const { who, users, shown = null, saved = false } = props;
  const owner = allowed(who, "owner");
  return layout(
    who,
    "team",
    "Team",
    html`
      <h1>Team</h1>
      <p class="lede">Everyone here signs in to this screen with their own name and password. You sign in as <code>admin</code> with the password from your settings. ${ROLE_HELP.member} ${ROLE_HELP.admin}</p>
      ${saved ? html`<p class="saved" role="status">Saved.</p>` : ""}
      ${shown
        ? html`<div class="once" role="status">
            <p>Send these to ${shown.name} privately. The password is shown only this once.</p>
            Name: <code>${shown.name}</code><br />Password: <code id="new-password">${shown.password}</code>
          </div>`
        : ""}
      <section class="panel" aria-labelledby="add-title">
        <h2 id="add-title">Add someone</h2>
        <p>Rebound makes a password for them. ${owner ? "" : "Only the owner can add admins."}</p>
        <form method="post" action="/admin/team">
          <input name="name" aria-label="Name" required maxlength="40" pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]{1,39}" placeholder="Name, e.g. sam" />
          <select name="role" aria-label="Role">
            <option value="member">Member</option>
            ${owner ? html`<option value="admin">Admin</option>` : ""}
          </select>
          <button type="submit">Add</button>
        </form>
      </section>
      <section class="panel" aria-labelledby="people-title">
        <h2 id="people-title">People</h2>
        ${users.length === 0
          ? html`<p>Nobody else yet.</p>`
          : html`<table>
              <thead><tr><th>Name</th><th>Role</th><th></th></tr></thead>
              <tbody>
                ${users.map((u) => {
                  const canManage = owner || u.role === "member";
                  return html`<tr>
                    <td>${u.name}</td>
                    <td>
                      ${owner
                        ? html`<form method="post" action="/admin/team/${u.id}/role">
                            <select name="role" aria-label="Role for ${u.name}">
                              <option value="member" ${u.role === "member" ? html`selected` : ""}>Member</option>
                              <option value="admin" ${u.role === "admin" ? html`selected` : ""}>Admin</option>
                            </select>
                            <button type="submit">Change</button>
                          </form>`
                        : u.role === "admin" ? "Admin" : "Member"}
                    </td>
                    <td>
                      ${canManage
                        ? html`<form method="post" action="/admin/team/${u.id}/password"><button type="submit">New password</button></form>
                            <form method="post" action="/admin/team/${u.id}/remove"><button type="submit">Remove</button></form>`
                        : ""}
                    </td>
                  </tr>`;
                })}
              </tbody>
            </table>`}
      </section>`,
  );
}

export function productsPage(props: {
  who: SignedIn;
  products: Product[];
  shown?: { name: string; publicKey: string; serverKey: string } | null;
  saved?: boolean;
  max: number;
}) {
  const { who, products, shown = null, saved = false, max } = props;
  return layout(
    who,
    "products",
    "Products",
    html`
      <h1>Products</h1>
      <p class="lede">Each product has its own keys, sign-ups and groups. Accounts are only ever grouped within one product. The keys in your settings belong to the main product; you can add up to ${max} more.</p>
      ${saved ? html`<p class="saved" role="status">Saved.</p>` : ""}
      ${shown
        ? html`<div class="once" role="status">
            <p>Keys for ${shown.name}. Copy the server key now: it is shown only this once.</p>
            Public key (for the snippet): <code id="new-public-key">${shown.publicKey}</code><br />
            Server key (for your server, keep private): <code id="new-server-key">${shown.serverKey}</code>
          </div>`
        : ""}
      <section class="panel" aria-labelledby="add-title">
        <h2 id="add-title">Add a product</h2>
        <form method="post" action="/admin/products">
          <input name="name" aria-label="Product name" required maxlength="80" placeholder="Product name" />
          <button type="submit">Add</button>
        </form>
      </section>
      <section class="panel" aria-labelledby="list-title">
        <h2 id="list-title">Your products</h2>
        <table>
          <thead><tr><th>Name</th><th>Public key</th><th></th></tr></thead>
          <tbody>
            <tr><td>Main product</td><td><code>from your settings</code></td><td></td></tr>
            ${products.map(
              (p) => html`<tr>
                <td>${p.name}</td>
                <td><code>${p.publicKey}</code></td>
                <td>
                  <form method="post" action="/admin/products/${p.id}/rotate"><button type="submit" title="Both keys change and the old ones stop working at once">New keys</button></form>
                  <form method="post" action="/admin/products/${p.id}/delete">
                    <input name="confirm" aria-label="Type ${p.name} to delete it" placeholder="Type the name to delete" required maxlength="80" />
                    <button type="submit" title="Deletes the product with all its sign-ups and groups">Delete</button>
                  </form>
                </td>
              </tr>`,
            )}
          </tbody>
        </table>
      </section>`,
  );
}

const CATEGORY_LABEL: Record<string, string> = {
  "price-sensitive": "Price-sensitive",
  "wrong plan shape": "No plan fits how they work",
  "single-feature user": "Uses one feature",
  "zero willingness-to-pay": "Unlikely to pay",
  "legitimate shared use": "Real shared use",
};

const PERIOD_LABEL = { monthly: "a month", annual: "a year", "one-off": "once" } as const;

/** One group: who is in it and why, the AI's explanation, and the offer shown inside your product. */
export function groupPage(props: {
  who: SignedIn;
  group: GroupRow;
  productName: string | null;
  diagnosis: Diagnosis | null;
  offer: SavedOffer | null;
  suggested: InAppOffer | null;
  counts: { views: number; accepts: number };
  aiReady: boolean;
  blocked: string | null;
  error?: string | null;
  saved?: boolean;
  explained?: boolean;
  currency: string;
  test?: GroupTest | null;
}) {
  const { who, group: g, diagnosis: d, offer, suggested, counts, aiReady, blocked, error = null, currency, test = null } = props;
  const form = offer ?? (suggested ? { ...suggested, checkoutUrl: "", live: false } : null);
  const manage = allowed(who, "admin");
  return layout(
    who,
    "groups",
    `${g.accounts} free accounts`,
    html`
      <p><a href="/admin#g-${g.id}">← All groups</a></p>
      <h1>${g.accounts} free accounts</h1>
      <p class="lede">
        ${props.productName ? html`${props.productName} · ` : ""}${g.label} · first seen ${day.format(g.firstSeen)} · last seen ${day.format(g.lastSeen)} ·
        ${STATUS_LABEL[g.status]} · ${Math.round(g.confidence * 100)}% sure
      </p>
      ${props.saved ? html`<p class="saved" role="status">Saved.</p>` : ""}
      ${props.explained ? html`<p class="saved" role="status">Explained.</p>` : ""}
      ${error ? html`<p class="error" role="alert">${error}</p>` : ""}
      ${test
        ? html`<section class="panel" aria-labelledby="test-title">
            <h2 id="test-title">In a price test: ${test.name}</h2>
            ${test.variant === "treatment"
              ? html`<p>Show this group the ${test.tierName} plan, ${money(test.tierPrice)} ${currency} ${billingLabel(test.billingPeriod)}, with an offer below.</p>`
              : html`<p>Kept for comparison: Rebound shows this group no offer until the test ends. Don't offer them the new plan yourself either.</p>`}
          </section>`
        : ""}

      <section class="panel" aria-labelledby="who-title">
        <h2 id="who-title">Who is in this group</h2>
        <ul class="members">
          ${g.members.map(
            (m) => html`<li>
              <span>${m.emailMasked === "hidden" ? "No email" : m.emailMasked}${m.paid ? html` · <span class="paid">pays</span>` : ""}<br /><span class="why">${m.reasons.map((r) => REASON_LABEL[r]).join(", ") || "Linked through the others"}</span></span>
              <form method="post" action="/admin/signups/${m.signupId}/apart">
                <button type="submit" class="quiet">Not the same person</button>
              </form>
            </li>`,
          )}
        </ul>
        ${Object.keys(g.featureUsage).length > 0
          ? html`<div class="chips" aria-label="Features used">
              ${topFeatures(g.featureUsage).map(([name, count]) => html`<span class="chip">${name} <b>${count}</b></span>`)}
            </div>`
          : ""}
      </section>

      <section class="panel" aria-labelledby="why-title">
        <h2 id="why-title">Why they haven't paid</h2>
        ${d
          ? html`<p style="color:var(--ink);font-size:15px" ${AI_TEXT}>${d.diagnosis}</p>
              <p><b>${CATEGORY_LABEL[d.category] ?? d.category}</b> · Recommended: <b>${d.offer_type}</b></p>
              <p ${AI_TEXT}>${d.confidence_note}</p>
              ${d.offer_type === "throttle"
                ? html`<p class="hint">Rebound doesn't limit or block anyone. If you decide to limit their free use, that happens in your product.</p>`
                : ""}
              <h3 style="font-size:15px;margin:14px 0 6px">${d.offer_type === "do nothing" ? "Why no message" : "A message you could send"}</h3>
              <div class="draft" ${AI_TEXT}>${d.offer_draft}</div>
              <p style="margin-top:8px;font-size:13px">Written by AI on ${day.format(d.createdAt)}. Read it before you send it.</p>`
          : html`<p>Not explained yet. Rebound sends the AI the group's shape (how many accounts, how they're linked, which features they use), your prices and your product description. Never emails, account ids or browser ids.</p>`}
        ${aiReady
          ? html`<form method="post" action="/admin/groups/${g.id}/explain"><button type="submit">${d ? "Explain again" : "Explain this group"}</button></form>`
          : html`<p class="hint">Explanations need an AI key. Set <code>REBOUND_AI_KEY</code> (and, for a provider other than OpenAI, <code>REBOUND_AI_URL</code> and <code>REBOUND_AI_MODEL</code>) in your settings and restart Rebound.</p>`}
      </section>

      <section class="panel" aria-labelledby="offer-title">
        <h2 id="offer-title">Offer inside your product</h2>
        <p>Shown where your product calls <code>Rebound.offer()</code>, only to this group's browsers. It never says why it's shown.
          ${offer ? html` Seen by ${counts.views} ${counts.views === 1 ? "view" : "views"}, ${counts.accepts} accepted.` : ""}
          ${offer?.live
            ? test?.variant === "control"
              ? html` <b>Paused by the price test.</b>`
              : html` <span class="live">Live now.</span>`
            : ""}</p>
        ${blocked ? html`<p class="hint">${blocked}</p>` : ""}
        ${!manage
          ? html`<p class="hint">Only the owner or an admin can change offers.</p>`
          : !form && !blocked
            ? html`<p class="hint">Explain the group first for a suggested offer, or write one below.</p>`
            : ""}
        ${manage && !(blocked && !offer)
          ? html`<form method="post" action="/admin/groups/${g.id}/offer">
              <div class="field"><label for="o-headline">Headline</label><input id="o-headline" name="headline" required maxlength="120" value="${form?.headline ?? ""}" /></div>
              <div class="field"><label for="o-body">Message</label><textarea id="o-body" name="body" required maxlength="600">${form?.body ?? ""}</textarea></div>
              <div class="grid2">
                <div class="field"><label for="o-price">Price (${currency})</label><input id="o-price" name="price" type="number" min="0" step="0.01" required value="${form ? String(form.price) : ""}" /></div>
                <div class="field"><label for="o-period">Paid</label>
                  <select id="o-period" name="period">
                    ${OFFER_PERIODS.map((p) => html`<option value="${p}" ${form?.period === p ? html`selected` : ""}>${PERIOD_LABEL[p]}</option>`)}
                  </select>
                </div>
              </div>
              <div class="grid2">
                <div class="field"><label for="o-cta">Button</label><input id="o-cta" name="cta" required maxlength="40" value="${form?.cta ?? ""}" /></div>
                <div class="field"><label for="o-url">Checkout link (https://)</label><input id="o-url" name="checkout_url" type="url" maxlength="2000" value="${form?.checkoutUrl ?? ""}" placeholder="https://" /></div>
              </div>
              <label class="check"><input type="checkbox" name="live" ${form?.live ? html`checked` : ""} ${blocked ? html`disabled` : ""} /> Show this offer now</label>
              <button type="submit">Save offer</button>
            </form>`
          : ""}
      </section>

      <section class="panel" aria-labelledby="status-title">
        <h2 id="status-title">Status</h2>
        <form method="post" action="/admin/groups/${g.id}">
          <select name="status" aria-label="Status" style="width:auto">
            ${GROUP_STATUSES.map((s) => html`<option value="${s}" ${s === g.status ? html`selected` : ""}>${STATUS_LABEL[s]}</option>`)}
          </select>
          <textarea name="note" aria-label="Note" maxlength="1000" placeholder="Note (optional)">${g.note}</textarea>
          <input type="hidden" name="return" value="group" />
          <button type="submit">Save</button>
        </form>
      </section>`,
  );
}

export function settingsPage(props: { who: SignedIn; settings: Settings; saved?: boolean; ai: { ready: boolean; host: string; model: string } }) {
  const { who, settings: s, saved = false, ai } = props;
  const field = (name: string, label: string, value: string, extra = "") =>
    html`<div class="field"><label for="f-${name}">${label}</label><input id="f-${name}" name="${name}" value="${value}" ${raw(extra)} /></div>`;
  return layout(
    who,
    "settings",
    "Settings",
    html`
      <h1>Settings</h1>
      <p class="lede">Your prices and how you describe your product. Explanations and suggested offers use them.</p>
      ${saved ? html`<p class="saved" role="status">Saved.</p>` : ""}
      <form method="post" action="/admin/settings">
        <section class="panel" aria-labelledby="prices-title">
          <h2 id="prices-title">Prices</h2>
          <div class="grid2">
            ${field("price_monthly", "Standard plan, per month", String(s.priceMonthly), 'type="number" min="0" step="0.01" required')}
            ${field("price_annual", "Standard plan, per year", String(s.priceAnnual), 'type="number" min="0" step="0.01" required')}
          </div>
          <div class="grid2">
            ${field("cost_per_free_user", "What a free user costs you each month", String(s.costPerFreeUser), 'type="number" min="0" step="0.01" required')}
            ${field("currency", "Currency", s.currency, 'required maxlength="3" pattern="[A-Za-z]{3}"')}
          </div>
        </section>
        <section class="panel" aria-labelledby="product-title">
          <h2 id="product-title">Your product</h2>
          <p>Sent to the AI so explanations and drafts fit your product. Leave out anything private.</p>
          <div class="grid2">
            ${field("company", "Company", s.company, 'maxlength="120"')}
            ${field("product_name", "Product name", s.productName, 'maxlength="120"')}
          </div>
          <div class="field"><label for="f-product_summary">What it does, in one sentence</label><textarea id="f-product_summary" name="product_summary" maxlength="300">${s.productSummary}</textarea></div>
          ${field("sender_name", "Sign drafted messages as", s.senderName, 'maxlength="120" placeholder="Anna from Acme"')}
        </section>
        <button type="submit">Save settings</button>
      </form>
      <section class="panel" aria-labelledby="ai-title">
        <h2 id="ai-title">AI</h2>
        ${ai.ready
          ? html`<p>Explanations use <code>${ai.model}</code> at <code>${ai.host}</code>.</p>`
          : html`<p>Explanations are off. Set <code>REBOUND_AI_KEY</code> in your settings and restart Rebound to turn them on.</p>`}
      </section>
      <section class="panel" aria-labelledby="privacy-title">
        <h2 id="privacy-title">Data protection documents</h2>
        <p>You decide how your users' data is used, so you need to write that down. This file does most of it: a draft risk assessment, your reason in law, the entry for your records and a paragraph for your privacy notice. Fill in the gaps and have your adviser check it.</p>
        <p><a href="/admin/privacy-documents" download>Download the documents</a></p>
      </section>`,
  );
}

/* ------------------------------------------------------------ plans and price tests */

const money = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

/** A product picker for pages that work on one product at a time. Hidden with no further products. */
function productPicker(path: string, products: Product[], product: string) {
  if (products.length === 0) return "";
  return html`<form method="get" action="${path}" class="filters">
    <label for="f-product">Product</label>
    <select id="f-product" name="product">
      <option value="main" ${product === "main" ? "selected" : ""}>Main product</option>
      ${products.map((p) => html`<option value="${p.id}" ${product === p.id ? "selected" : ""}>${p.name}</option>`)}
    </select>
    <button type="submit">Show</button>
  </form>`;
}

export function plansPage(props: {
  who: SignedIn;
  products: Product[];
  product: string;
  stats: FeatureStat[];
  suggestions: Array<PlanSuggestion | RefinedPlan>;
  plans: CreatedPlan[];
  tokens: string[];
  currency: string;
  priceMonthly: number;
  stripe: "test" | "live" | null;
  aiReady: boolean;
  polished?: boolean;
  created?: boolean;
  error?: string | null;
}) {
  const { who, products, product, stats, suggestions, plans, tokens, currency, priceMonthly, stripe, aiReady, polished = false, created = false, error = null } = props;
  const productQuery = products.length > 0 ? `?product=${encodeURIComponent(product)}` : "";
  return layout(
    who,
    "plans",
    "Plans",
    html`
      <h1>Plans</h1>
      <p class="lede">Plans built from what your free groups actually use. Each one fits groups whose main features it covers, priced against your ${money(priceMonthly)} ${currency} plan.</p>
      ${productPicker("/admin/plans", products, product)}
      ${created ? html`<p class="saved" role="status">Plan created in Stripe.</p>` : ""}
      ${error ? html`<p class="error" role="alert">${error}</p>` : ""}
      <section class="panel" aria-labelledby="use-title">
        <h2 id="use-title">What groups use</h2>
        ${stats.length === 0
          ? html`<p>No feature use yet. Send <code>/api/public/usage</code> from your product to see which features groups rely on.</p>`
          : html`<table>
              <thead><tr><th scope="col">Feature</th><th scope="col">Groups</th><th scope="col">Times used</th></tr></thead>
              <tbody>${stats.map((s) => html`<tr><td>${featureLabel(s.feature)}</td><td>${s.groups}</td><td>${s.uses}</td></tr>`)}</tbody>
            </table>`}
      </section>
      <section class="panel" aria-labelledby="suggest-title">
        <h2 id="suggest-title">Suggested plans</h2>
        ${stripe === null
          ? html`<p>To create plans in Stripe from here, set <code>REBOUND_STRIPE_KEY</code> to a secret key or a restricted key with write access to Products, Prices and Payment Links, then restart Rebound.</p>`
          : html`<p>Plans are created in Stripe in <strong>${stripe} mode</strong>.</p>`}
        ${suggestions.length === 0
          ? html`<p>No suggestions yet: they appear once groups use part of your product, not all of it.</p>`
          : html`
              ${aiReady && !polished
                ? html`<form method="post" action="/admin/plans/polish${productQuery}"><input type="hidden" name="product" value="${product}" /><button type="submit" class="quiet">Polish names and prices with AI</button></form>`
                : ""}
              ${polished ? html`<p>Names, prices, descriptions and reasons below were written by AI. Change anything before you create a plan.</p>` : ""}
              ${suggestions.map(
                (s, i) => html`<form method="post" action="/admin/plans" class="plan">
                  <input type="hidden" name="token" value="${tokens[i]}" />
                  <input type="hidden" name="product" value="${product}" />
                  ${s.features.map((f) => html`<input type="hidden" name="features" value="${f}" />`)}
                  ${polished ? html`<input type="hidden" name="ai_written" value="on" />` : ""}
                  <p><strong>${s.features.map(featureLabel).join(", ")}</strong>: fits ${s.groupIds.length} ${s.groupIds.length === 1 ? "group" : "groups"}, about ${money(s.estimatedMonthly)} ${currency} a month if they all take it.</p>
                  ${"rationale" in s && s.rationale ? html`<p ${AI_TEXT}>${s.rationale}</p>` : ""}
                  <div class="grid2">
                    <div class="field"><label for="p-name-${i}">Name</label><input id="p-name-${i}" name="name" value="${s.name}" required maxlength="80" /></div>
                    <div class="field"><label for="p-price-${i}">Price per month (${currency})</label><input id="p-price-${i}" name="monthly_price" type="number" min="1" step="0.01" value="${money(s.monthlyPrice)}" required /></div>
                  </div>
                  <div class="field"><label for="p-desc-${i}">Description</label><input id="p-desc-${i}" name="description" maxlength="500" value="${"description" in s ? s.description : ""}" /></div>
                  <button type="submit" ${stripe === null ? "disabled" : ""}>Create in Stripe</button>
                </form>`,
              )}`}
      </section>
      <section class="panel" aria-labelledby="created-title">
        <h2 id="created-title">Created plans</h2>
        ${plans.length === 0
          ? html`<p>None yet.</p>`
          : html`<table>
              <thead><tr><th scope="col">Plan</th><th scope="col">Price</th><th scope="col">Features</th><th scope="col">Checkout link</th><th scope="col">Created</th></tr></thead>
              <tbody>
                ${plans.map(
                  (p) => html`<tr>
                    <td>${p.name}${p.livemode ? "" : html` <span class="chip">test mode</span>`}</td>
                    <td>${money(p.monthlyPrice)} ${p.currency.toUpperCase()} a month</td>
                    <td>${p.features.map(featureLabel).join(", ")}</td>
                    <td>${p.checkoutUrl ? html`<a href="${p.checkoutUrl}" rel="noreferrer">${p.checkoutUrl}</a>` : "none: create one in Stripe"}</td>
                    <td>${day.format(p.createdAt)} by ${p.createdBy}</td>
                  </tr>`,
                )}
              </tbody>
            </table>`}
      </section>`,
  );
}

export function experimentsPage(props: {
  who: SignedIn;
  products: Product[];
  product: string;
  proposals: Proposal[];
  experiments: Experiment[];
  currency: string;
  /** Groups whose offer is being shown. */
  live: Set<string>;
  started?: boolean;
}) {
  const { who, products, product, proposals, experiments, currency, live, started = false } = props;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  return layout(
    who,
    "experiments",
    "Price tests",
    html`
      <h1>Price tests</h1>
      <p class="lede">Try a new plan on some groups and keep a third, chosen by chance, as a comparison, so you can see whether the plan, not time, made people pay. The comparison groups are shown no offer while the test runs. Payments are counted from <code>/api/public/paid</code>.</p>
      ${productPicker("/admin/experiments", products, product)}
      ${started ? html`<p class="saved" role="status">Price test started.</p>` : ""}
      <section class="panel" aria-labelledby="proposals-title">
        <h2 id="proposals-title">Suggested tests</h2>
        ${proposals.length === 0
          ? html`<p>No suggestions right now. They come from explained groups that are open and not already in a running test: explain a few groups first.</p>`
          : proposals.map(
              (p) => html`<form method="post" action="/admin/experiments" class="plan">
                <input type="hidden" name="product" value="${product}" />
                <h3>${p.name}</h3>
                <p>${p.hypothesis}</p>
                <p>${p.tier_name}: ${money(p.tier_price)} ${currency} ${billingLabel(p.billing_period)}. Covers ${plural(p.clusters, "group", "groups")}, ${plural(p.accounts, "account", "accounts")}, up to ${money(p.mrr)} ${currency} a month.</p>
                <button type="submit" name="proposal" value="${p.key}">Start this test</button>
              </form>`,
            )}
      </section>
      <section class="panel" aria-labelledby="tests-title">
        <h2 id="tests-title">Your tests</h2>
        ${experiments.length === 0
          ? html`<p>None yet.</p>`
          : experiments.map((e) => {
              const r = e.result;
              const unshown =
                e.status === "running" ? e.groups.filter((g) => g.variant === "treatment" && !live.has(g.id)).length : 0;
              return html`<article class="plan">
                <h3>${e.name} <span class="chip">${e.status === "running" ? "Running" : "Concluded"}</span></h3>
                <p>${e.tierName}: ${money(e.tierPrice)} ${currency} ${billingLabel(e.billingPeriod)}. Started ${day.format(e.startedAt)}${e.concludedAt ? html`, ended ${day.format(e.concludedAt)}` : ""}.</p>
                ${unshown > 0
                  ? html`<p class="error">${plural(unshown, "group that should see the new plan has", "groups that should see the new plan have")} no offer switched on. Open each one and switch its offer on, or the test compares nothing.</p>`
                  : ""}
                <table>
                  <thead><tr><th scope="col"></th><th scope="col">Paid</th><th scope="col">Rate</th></tr></thead>
                  <tbody>
                    <tr><th scope="row">Shown the new plan</th><td>${r.treatmentConverted} of ${r.treatment} paid</td><td>${pct(r.treatmentRate)}</td></tr>
                    <tr><th scope="row">Comparison</th><td>${r.controlConverted} of ${r.control} paid</td><td>${pct(r.controlRate)}</td></tr>
                  </tbody>
                </table>
                <p>Difference: ${r.lift >= 0 ? "+" : ""}${pct(r.lift)}. Paying now on the new plan's side: ${money(r.treatmentRecovered)} ${currency} a month.</p>
                ${r.control === 0
                  ? html`<p class="hint">There is no comparison group: a test needs three or more groups for one.</p>`
                  : tooFewToTell(r)
                    ? html`<p class="hint">Too few groups to trust: with fewer than 30 on each side a difference can easily be luck.</p>`
                    : ""}
                <p>${e.groups.map((g, i) => html`${i > 0 ? ", " : ""}<a href="/admin/groups/${g.id}">${g.label}</a> (${g.variant === "treatment" ? "new plan" : "comparison"})`)}</p>
                <div class="actions">
                  ${e.status === "running"
                    ? html`<form method="post" action="/admin/experiments/${e.id}/conclude"><button type="submit" class="quiet">End the test</button></form>`
                    : ""}
                  <form method="post" action="/admin/experiments/${e.id}/delete"><button type="submit" class="quiet">Delete</button></form>
                </div>
              </article>`;
            })}
      </section>`,
  );
}
