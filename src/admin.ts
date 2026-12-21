import { html, raw } from "hono/html";

import { GROUP_STATUSES, type GroupStatus } from "./signals.js";
import type { GroupRow, LinkReason } from "./store.js";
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
  @media (max-width: 760px) { .group { grid-template-columns: 1fr; } }
`;

/** The bar at the top of every admin page: who is signed in and, for owners and admins, the other pages. */
function layout(who: SignedIn, current: "groups" | "team" | "products", title: string, body: unknown) {
  const links: Array<[typeof current, string, string]> = [["groups", "/admin", "Groups"]];
  if (allowed(who, "admin")) links.push(["team", "/admin/team", "Team"], ["products", "/admin/products", "Products"]);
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

export function adminPage(props: {
  who: SignedIn;
  groups: GroupRow[];
  counts: { signups: number; grouped: number; groups: number };
  filter: GroupStatus | undefined;
  /** "main", a product id, or undefined for every product. */
  product?: string | undefined;
  products?: Product[];
  saved: boolean;
  forgotten?: number | null;
}) {
  const { who, groups, counts, filter, saved, forgotten = null, product, products = [] } = props;
  const tabs: Array<[GroupStatus | undefined, string]> = [
    [undefined, "All"],
    ...GROUP_STATUSES.map((s): [GroupStatus, string] => [s, STATUS_LABEL[s]]),
  ];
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
              : html`No groups yet. Add the snippet to your sign-up page and call <code>Rebound.signup(accountId, email)</code> after each new account. Groups appear here once two accounts share a browser or mailbox.`}
          </div>`
        : groups.map(
            (g) => html`<article class="group" id="g-${g.id}">
              <div>
                <h2>${g.accounts} free accounts</h2>
                <p class="meta">
                  ${products.length > 0 ? html`${productName(g.productId)} · ` : ""}${g.label} · first seen ${day.format(g.firstSeen)} · last seen ${day.format(g.lastSeen)}
                  ${g.paidAccounts > 0 ? html` · <span class="paid">${g.paidAccounts} paying</span>` : ""}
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
        ? html`<section class="forget" aria-labelledby="forget-title">
            <h2 id="forget-title">Delete someone's data</h2>
            <p>For a deletion request: enter the account id from your product. Everything Rebound keeps about that account is deleted, and its group is rebuilt without it.</p>
            <form method="post" action="/admin/forget">
              ${products.length > 0
                ? html`<select name="product" aria-label="Product" style="width:auto">
                    <option value="main">Main product</option>
                    ${products.map((p) => html`<option value="${p.id}" ${product === p.id ? html`selected` : ""}>${p.name}</option>`)}
                  </select>`
                : ""}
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
