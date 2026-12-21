import { html, raw } from "hono/html";

import { GROUP_STATUSES, type GroupStatus } from "./signals.js";
import type { GroupRow, LinkReason } from "./store.js";
import { TOKENS } from "./theme.js";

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
  ${TOKENS}
  body {
    min-height: 100vh;
    background:
      radial-gradient(circle at top right, rgba(242,138,46,.12), transparent 42%),
      var(--paper);
    background-attachment: fixed;
  }
  .top {
    background: var(--ink); color: #e8eef4;
    border-bottom: 1px solid rgba(255,255,255,.08);
  }
  .top .wrap { display:flex; align-items:center; justify-content:space-between; gap:16px; min-height:68px; }
  .top .brand { color:#fff; }
  main { padding: 32px 0 72px; }
  header.page { display:flex; align-items:flex-end; justify-content:space-between; gap:16px; flex-wrap:wrap; }
  h1 { font-size: clamp(28px, 4vw, 40px); letter-spacing: -0.04em; margin: 0; }
  .lede { color: var(--muted); margin: 8px 0 0; max-width: 62ch; }
  .stats { display:grid; grid-template-columns: repeat(3, 1fr); gap:12px; margin: 24px 0; }
  .stat {
    background: var(--card); border:1px solid var(--line); border-radius: var(--radius);
    padding: 16px 18px; box-shadow: 0 10px 24px rgba(11,28,46,.04);
    animation: rise .45s ease both;
  }
  .stat:nth-child(2) { animation-delay: .06s; }
  .stat:nth-child(3) { animation-delay: .12s; }
  .stat b { display:block; font-size:28px; letter-spacing: -0.04em; }
  .stat span { color: var(--muted); font-size: 13px; }
  nav.filters { display:flex; gap: 6px; flex-wrap: wrap; }
  nav a { color: var(--muted); text-decoration:none; padding:7px 12px; border-radius:999px; font-size:14px; font-weight:650; background: rgba(255,255,255,.45); border: 1px solid transparent; }
  nav a[aria-current="page"] { background: var(--ink); color:#fff; }
  .saved {
    background: var(--money-soft); color: var(--money); border-radius: 12px; padding: 10px 14px; margin-top: 16px;
    animation: rise .35s ease both;
  }
  .group {
    background: var(--card); border:1px solid var(--line); border-radius: var(--radius);
    padding: 18px; margin-top: 12px; display:grid; grid-template-columns: 1fr 280px; gap: 20px;
    box-shadow: 0 10px 24px rgba(11,28,46,.04);
    animation: rise .45s ease both;
    scroll-margin-top: 84px;
    border-left: 4px solid var(--orange);
    transition: transform .18s ease, box-shadow .18s ease;
  }
  .group:hover { transform: translateY(-2px); box-shadow: var(--shadow); }
  .group.status-contacted { border-left-color: #2f6fb0; }
  .group.status-legitimate { border-left-color: #8aa0b5; }
  .group.status-converted { border-left-color: var(--money); }
  .group h2 { font-size:18px; margin:0; letter-spacing: -0.02em; }
  .meta { color: var(--muted); font-size: 13px; margin-top: 2px; }
  .status-chip {
    display:inline-flex; margin-left: 8px; border-radius: 999px; padding: 2px 8px;
    font-size: 12px; font-weight: 700; background: var(--paper-2); color: var(--navy);
  }
  .emails { margin: 10px 0 0; padding:0; list-style:none; display:flex; flex-wrap:wrap; gap:6px; }
  .emails li, .chip { border:1px solid var(--line); border-radius:999px; padding:2px 10px; font-size:13px; background: #fff; }
  .chips { display:flex; flex-wrap:wrap; gap:6px; margin-top:10px; }
  .chip b { color: var(--money); font-weight:700; }
  .paid { color: var(--money); font-weight:700; }
  form label { display:block; font-size:13px; color:var(--muted); margin-bottom:4px; }
  select, textarea { width:100%; font:inherit; color:inherit; border:1px solid var(--line); border-radius:10px; padding:8px 10px; background: var(--paper); }
  textarea { min-height: 72px; resize: vertical; margin-top:8px; }
  button { margin-top:8px; font:inherit; font-weight:700; background: var(--ink); color:#fff; border:0; border-radius:10px; padding:9px 14px; cursor:pointer; }
  button:hover { background: var(--navy-2); }
  .empty {
    background: var(--card); border:1px dashed var(--line); border-radius: var(--radius);
    padding: 36px 28px; margin-top: 12px; color: var(--muted); text-align: center;
  }
  .empty img { width: 92px; margin: 0 auto 12px; animation: ready 3.2s ease-in-out infinite; }
  code { background:#fff; border:1px solid var(--line); border-radius:6px; padding:1px 5px; font-size: 13px; }
  details { margin-top: 12px; }
  summary { cursor: pointer; color: var(--muted); font-size: 14px; }
  .members { list-style:none; padding:0; margin:8px 0 0; }
  .members li { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:8px 0; border-top:1px solid var(--line); font-size:14px; }
  .members .why { color: var(--muted); font-size: 13px; }
  .members form button { margin:0; background:#fff; color:var(--ink); border:1px solid var(--line); font-weight:650; padding:5px 10px; font-size:13px; }
  .members form button:hover { background: var(--paper-2); color: var(--ink); }
  .forget {
    background: var(--card); border:1px solid var(--line); border-radius: var(--radius);
    padding: 18px; margin-top: 32px; box-shadow: 0 10px 24px rgba(11,28,46,.04);
  }
  .forget h2 { font-size:17px; margin:0 0 4px; letter-spacing: -0.02em; }
  .forget p { color: var(--muted); margin:0 0 10px; font-size:14px; }
  .forget form { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
  .forget input { font:inherit; border:1px solid var(--line); border-radius:10px; padding:8px 10px; background: var(--paper); min-width: 260px; }
  .forget button { margin-top: 0; }
  @keyframes rise { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
  @keyframes ready { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-6px); } }
  @media (max-width: 760px) {
    .group, .stats { grid-template-columns: 1fr; }
    .members li { align-items: flex-start; flex-direction: column; }
  }
`;

function topFeatures(usage: Record<string, number>) {
  return Object.entries(usage)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
}

export function adminPage(props: {
  groups: GroupRow[];
  counts: { signups: number; grouped: number; groups: number };
  filter: GroupStatus | undefined;
  saved: boolean;
  forgotten?: number | null;
}) {
  const { groups, counts, filter, saved, forgotten = null } = props;
  const tabs: Array<[GroupStatus | undefined, string]> = [
    [undefined, "All"],
    ...GROUP_STATUSES.map((s): [GroupStatus, string] => [s, STATUS_LABEL[s]]),
  ];

  return html`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>Rebound admin</title>
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <style>${raw(STYLE)}</style>
  </head>
  <body>
    <div class="top">
      <div class="wrap">
        <a class="brand" href="/admin"><img src="/favicon.svg" alt="" /> Rebound</a>
      </div>
    </div>
    <main class="wrap">
      <header class="page">
        <div>
          <h1>Repeat free sign-ups</h1>
          <p class="lede">Accounts that share a browser or a mailbox are grouped together. Each group is likely one person or team using your free plan more than once.</p>
        </div>
        <nav class="filters" aria-label="Filter by status">
          ${tabs.map(
            ([value, label]) =>
              html`<a href="/admin${value ? `?status=${value}` : ""}" ${filter === value ? html`aria-current="page"` : ""}>${label}</a>`,
          )}
        </nav>
      </header>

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
            <img src="/boards.svg" alt="" />
            ${filter
              ? html`No groups marked “${STATUS_LABEL[filter]}”.`
              : html`No groups yet. Add the snippet to your sign-up page and call <code>Rebound.signup(accountId, email)</code> after each new account. Groups appear here once two accounts share a browser or mailbox.`}
          </div>`
        : groups.map(
            (g) => html`<article class="group status-${g.status}" id="g-${g.id}">
              <div>
                <h2>${g.accounts} free accounts <span class="status-chip">${STATUS_LABEL[g.status]}</span></h2>
                <p class="meta">
                  ${g.label} · first seen ${day.format(g.firstSeen)} · last seen ${day.format(g.lastSeen)}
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
                <button type="submit">Save</button>
              </form>
            </article>`,
          )}

      <section class="forget" aria-labelledby="forget-title">
        <h2 id="forget-title">Delete someone's data</h2>
        <p>For a deletion request: enter the account id from your product. Everything Rebound keeps about that account is deleted, and its group is rebuilt without it.</p>
        <form method="post" action="/admin/forget">
          <input name="account_id" aria-label="Account id" required maxlength="200" placeholder="Account id, e.g. user_123" />
          <button type="submit">Delete</button>
        </form>
      </section>
    </main>
  </body>
</html>`;
}
