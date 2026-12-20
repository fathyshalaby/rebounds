import { html, raw } from "hono/html";

import { CLOUD, DOCS, GITHUB, TOKENS } from "./theme.js";

const STYLE = `
  ${TOKENS}
  body { background: var(--ink); color: #e8eef4; }
  .nav {
    position: sticky; top: 0; z-index: 10;
    backdrop-filter: blur(16px); background: rgba(11, 28, 46, 0.78);
    border-bottom: 1px solid rgba(255,255,255,.08);
  }
  .nav .wrap { display:flex; align-items:center; justify-content:space-between; gap:16px; min-height:68px; }
  .nav nav { display:flex; gap:18px; align-items:center; flex-wrap:wrap; }
  .nav nav a { color:#c5d2de; text-decoration:none; font-size:14px; font-weight:600; }
  .nav nav a:hover { color:#fff; }
  .hero { position:relative; overflow:hidden; padding: 72px 0 40px; }
  .hero-grid { display:grid; grid-template-columns: 1.05fr .95fr; gap: 40px; align-items:center; }
  .kicker { color: var(--mint); font-weight: 750; letter-spacing: .12em; text-transform: uppercase; font-size: 12px; margin: 0 0 14px; }
  h1 { font-size: clamp(40px, 6vw, 72px); line-height: .95; letter-spacing: -0.05em; margin: 0 0 18px; }
  .lede { color: #b7c6d4; font-size: 19px; max-width: 42ch; margin: 0 0 26px; }
  .cta { display:flex; gap: 12px; flex-wrap: wrap; }
  .trust { display:flex; gap: 8px; flex-wrap: wrap; margin-top: 22px; }
  .trust .pill { background: rgba(255,255,255,.06); border-color: rgba(255,255,255,.12); color: #d5e0ea; }
  .court {
    position: relative; min-height: 420px; border-radius: 28px;
    background:
      radial-gradient(circle at 70% 20%, rgba(242,138,46,.18), transparent 36%),
      linear-gradient(180deg, #14324c, #0d2236);
    border: 1px solid rgba(255,255,255,.08);
    box-shadow: var(--shadow);
    overflow: hidden;
  }
  .court:before {
    content: ""; position: absolute; inset: auto -40px -80px auto; width: 280px; height: 280px;
    border: 3px solid rgba(255,255,255,.08); border-radius: 50%;
  }
  .hoop { position:absolute; right: 36px; top: 34px; width: 120px; }
  .path {
    position:absolute; left: 18%; top: 18%; width: 58%; height: 46%;
    border: 2px dashed rgba(61, 220, 151, .55); border-bottom: 0; border-radius: 180px 180px 0 0;
    animation: dash 8s linear infinite;
  }
  .ball {
    position:absolute; z-index: 3; width: 36px; height: 36px; border-radius: 50%;
    background: radial-gradient(circle at 32% 30%, #ffb15c, #f28a2e 55%, #d4661a);
    box-shadow: 0 8px 16px rgba(0,0,0,.28);
    animation: shot 3.4s cubic-bezier(.2,.7,.2,1) infinite;
  }
  .mascot {
    position:absolute; z-index: 2; left: 50%; bottom: 18px; width: 210px; transform: translateX(-58%);
    animation: ready 3.4s ease-in-out infinite;
    filter: drop-shadow(0 16px 18px rgba(0,0,0,.28));
  }
  .panel { background: var(--paper); color: var(--ink); }
  .section { padding: 84px 0; }
  .section h2 { font-size: clamp(28px, 4vw, 44px); letter-spacing: -0.04em; line-height: 1.05; margin: 0 0 12px; }
  .section .sub { color: var(--muted); max-width: 58ch; margin: 0 0 32px; }
  .cards { display:grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
  .card {
    background: var(--card); border: 1px solid var(--line); border-radius: var(--radius);
    padding: 22px; box-shadow: 0 1px 0 rgba(255,255,255,.7) inset;
    transition: transform .2s ease, box-shadow .2s ease;
  }
  .card:hover { transform: translateY(-4px); box-shadow: var(--shadow); }
  .card h3 { margin: 0 0 8px; font-size: 18px; letter-spacing: -0.02em; }
  .card p { margin: 0; color: var(--muted); }
  .num { color: var(--orange-2); font-weight: 800; font-size: 13px; letter-spacing: .08em; }
  .demo {
    display:grid; grid-template-columns: 1.1fr .9fr; gap: 22px; align-items: stretch;
  }
  .window {
    background: #10263a; color: #e8eef4; border-radius: 22px; overflow: hidden;
    border: 1px solid rgba(255,255,255,.08); min-height: 360px;
  }
  .window header {
    display:flex; justify-content:space-between; align-items:center;
    padding: 12px 16px; background: rgba(255,255,255,.04); font-size: 13px; color: #b7c6d4;
  }
  .dots { display:flex; gap:6px; }
  .dots i { width:8px; height:8px; border-radius:50%; background:#3a536b; display:block; }
  .feed { padding: 16px; display:flex; flex-direction:column; gap: 10px; }
  .row {
    display:flex; justify-content:space-between; gap: 12px; align-items:center;
    background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.06);
    border-radius: 12px; padding: 12px 14px; opacity: 0; transform: translateY(10px);
    transition: opacity .35s ease, transform .35s ease, border-color .35s ease, background .35s ease;
  }
  .row.show { opacity: 1; transform: none; }
  .row.linked { border-color: rgba(61,220,151,.45); background: rgba(61,220,151,.08); }
  .row b { font-weight: 700; }
  .row span { color: #9fb3c8; font-size: 13px; }
  .group-banner {
    margin: 0 16px 16px; padding: 12px 14px; border-radius: 12px;
    background: rgba(242,138,46,.12); color: #ffd7b0; opacity: 0; transform: translateY(8px);
    transition: opacity .35s ease, transform .35s ease;
  }
  #group-demo.grouped .group-banner { opacity: 1; transform: none; }
  .demo-copy { display:flex; flex-direction:column; justify-content:center; align-items:flex-start; }
  .demo-copy p { color: var(--muted); }
  pre {
    margin: 0; background: #10263a; color: #e8eef4; border-radius: 16px; padding: 18px 18px 20px;
    overflow: auto; font: 13px/1.55 var(--mono);
  }
  .code-card { background: #10263a; border-radius: 16px; overflow: hidden; }
  .code-bar {
    display:flex; justify-content:space-between; align-items:center;
    padding: 10px 12px 0 18px; color: #9fb3c8; font-size: 12px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase;
  }
  .code-card .btn { padding: 7px 12px; font-size: 13px; }
  .code-card pre { border-radius: 0; }
  .split { display:grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .plans { display:grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .compare { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); padding: 24px; }
  .compare.featured { border-color: rgba(242,138,46,.45); box-shadow: var(--shadow); }
  .compare ul { margin: 14px 0 0; padding: 0; list-style: none; }
  .compare li { padding: 7px 0 7px 22px; position: relative; color: var(--muted); }
  .compare li:before { content: ""; position:absolute; left: 0; top: 14px; width: 8px; height: 8px; border-radius: 50%; background: var(--mint); }
  footer { padding: 36px 0 48px; color: #9fb3c8; }
  footer .wrap { display:flex; justify-content:space-between; gap: 16px; flex-wrap: wrap; }
  footer a { color: #d5e0ea; }
  html.motion .reveal { opacity: 0; transform: translateY(18px); transition: opacity .6s ease, transform .6s ease; }
  html.motion .reveal.in { opacity: 1; transform: none; }
  @keyframes shot {
    0% { left: 18%; top: 62%; }
    38% { left: 48%; top: 18%; }
    52% { left: 68%; top: 22%; }
    70% { left: 58%; top: 48%; }
    100% { left: 42%; top: 70%; }
  }
  @keyframes ready {
    0%, 100% { transform: translateX(-58%) translateY(0); }
    50% { transform: translateX(-58%) translateY(-8px); }
  }
  @keyframes dash { to { stroke-dashoffset: -80; } }
  @media (max-width: 860px) {
    .hero-grid, .cards, .demo, .split, .plans { grid-template-columns: 1fr; }
    .court { min-height: 360px; }
    .nav nav a.hide-sm { display: none; }
  }
`;

const SNIPPET = `<script src="https://rebound.yourcompany.com/rebound.js" data-key="rb_pub_..."></script>
<script>
  Rebound.signup(user.id, user.email);
</script>`;

export function landingPage() {
  return html`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Rebound — every missed shot is a second chance</title>
    <meta name="description" content="Self-hosted Rebound finds people who keep making free accounts, groups them, and keeps the data on your server." />
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <style>${raw(STYLE)}</style>
  </head>
  <body>
    <a class="skip" href="#main">Skip to content</a>
    <header class="nav">
      <div class="wrap">
        <a class="brand" href="/"><img src="/favicon.svg" alt="" /> Rebound</a>
        <nav aria-label="Primary">
          <a class="hide-sm" href="#how">How it works</a>
          <a class="hide-sm" href="#privacy">Privacy</a>
          <a class="hide-sm" href="${DOCS}">Docs</a>
          <a class="btn btn-primary" href="/admin">Open admin</a>
        </nav>
      </div>
    </header>

    <main id="main">
      <section class="hero">
        <div class="wrap hero-grid">
          <div>
            <p class="kicker">Open-source core</p>
            <h1>Every missed shot is a second chance.</h1>
            <p class="lede">Some people make account after account to keep using your product for free. Rebound spots them, groups the accounts that belong together, and leaves the next move to you.</p>
            <div class="cta">
              <a class="btn btn-primary" href="${DOCS}">Run it on your server</a>
              <a class="btn btn-ghost" href="/admin">See the admin screen</a>
            </div>
            <div class="trust">
              <span class="pill">Self-hosted</span>
              <span class="pill">MIT licensed</span>
              <span class="pill">Your data stays put</span>
            </div>
          </div>
          <div class="court" aria-hidden="true">
            <svg class="hoop" viewBox="0 0 120 90" fill="none">
              <path d="M108 8 V78" stroke="#fff" stroke-width="6" stroke-linecap="round"/>
              <ellipse cx="62" cy="28" rx="34" ry="8" stroke="#e8592a" stroke-width="5"/>
              <path d="M32 32 L42 72 M50 34 L54 74 M62 35 V76 M74 34 L70 74 M92 32 L82 72" stroke="#9fb3c8" stroke-width="2"/>
            </svg>
            <div class="path"></div>
            <div class="ball"></div>
            <img class="mascot" src="/boards.svg" alt="" />
          </div>
        </div>
      </section>

      <div class="panel">
        <section class="section" id="how">
          <div class="wrap">
            <div class="reveal">
              <h2>Watch four “new” accounts become one person.</h2>
              <p class="sub">Rebound stores only a masked email, so these four look the same on the admin screen. They still land in one group, because they share a mailbox.</p>
            </div>
            <div class="demo reveal">
              <div class="window" id="group-demo">
                <header>
                  <div class="dots" aria-hidden="true"><i></i><i></i><i></i></div>
                  <span data-demo-status>Watching new sign-ups…</span>
                </header>
                <div class="feed">
                  <div class="row" data-step><b>m•••@gmail.com</b><span>14 Mar · laptop</span></div>
                  <div class="row" data-step><b>m•••@gmail.com</b><span>19 Apr · phone</span></div>
                  <div class="row" data-step><b>m•••@gmail.com</b><span>27 May · laptop</span></div>
                  <div class="row" data-step><b>m•••@gmail.com</b><span>2 Jul · tablet</span></div>
                </div>
                <div class="group-banner">Grouped. Same mailbox, four free accounts. Your team decides what to do next.</div>
              </div>
              <div class="demo-copy">
                <p>The public API never tells the person signing up that they were linked. You see the group on the admin screen, with masked emails, the features they used, and whether anyone started paying.</p>
                <button class="btn btn-dark" type="button" data-replay>Replay the grouping</button>
              </div>
            </div>
          </div>
        </section>

        <section class="section" style="padding-top:0">
          <div class="wrap">
            <div class="reveal">
              <h2>Live in an afternoon.</h2>
              <p class="sub">One snippet on the sign-up page, one password-protected screen for your team.</p>
            </div>
            <div class="cards">
              <article class="card reveal"><div class="num">01</div><h3>Add the snippet</h3><p>After someone creates an account, call Rebound.signup. If Rebound is down, your page keeps working.</p></article>
              <article class="card reveal"><div class="num">02</div><h3>See the groups</h3><p>Accounts that share a browser or mailbox land together, largest groups first, with the features they use.</p></article>
              <article class="card reveal"><div class="num">03</div><h3>Decide the next play</h3><p>Mark a group contacted, real shared use, or converted. Rebound watches. You choose.</p></article>
            </div>
          </div>
        </section>

        <section class="section" id="privacy" style="padding-top:0">
          <div class="wrap">
            <div class="reveal">
              <h2>Built to know as little as it can.</h2>
              <p class="sub">Matching only needs to know two values are equal. Rebound stores salted fingerprints, not the originals.</p>
            </div>
            <div class="cards">
              <article class="card reveal"><h3>No stored emails</h3><p>Only a fingerprint of the mailbox and a masked form like m•••@gmail.com.</p></article>
              <article class="card reveal"><h3>No IP addresses</h3><p>The snippet does not send names, page content, or network addresses.</p></article>
              <article class="card reveal"><h3>Nothing leaves</h3><p>The core runs on your server. The database is yours.</p></article>
            </div>
          </div>
        </section>

        <section class="section" style="padding-top:0">
          <div class="wrap">
            <div class="reveal">
              <h2>Two lines on the sign-up page.</h2>
              <p class="sub">The same snippet works with Rebound Cloud later, if you want offers and plan ideas on top of grouping.</p>
              <div class="code-card">
                <div class="code-bar">
                  <span>Snippet</span>
                  <button class="btn btn-primary" type="button" data-copy="#snippet">Copy</button>
                </div>
                <pre id="snippet">${SNIPPET}</pre>
              </div>
            </div>
            <div class="reveal" style="margin-top:56px">
              <h2>Core or Cloud</h2>
              <p class="sub">Start with the free core. Move up when you want Rebound to help turn groups into paying customers.</p>
              <div class="plans">
                <article class="compare featured">
                  <h3>Core</h3>
                  <p class="sub" style="margin:0">€0. You run it.</p>
                  <ul>
                    <li>Group repeat free sign-ups</li>
                    <li>See feature use</li>
                    <li>Track contacted and converted</li>
                  </ul>
                </article>
                <article class="compare">
                  <h3>Cloud</h3>
                  <p class="sub" style="margin:0"><a href="${CLOUD}">Hosted for you</a></p>
                  <ul>
                    <li>Why a group has not paid</li>
                    <li>Offers inside your product</li>
                    <li>Plan builder and price tests</li>
                  </ul>
                </article>
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>

    <footer>
      <div class="wrap">
        <a class="brand" href="/"><img src="/favicon.svg" alt="" /> Rebound</a>
        <div>
          <a href="${GITHUB}">GitHub</a> ·
          <a href="${DOCS}">Getting started</a> ·
          <a href="/admin">Admin</a>
        </div>
      </div>
    </footer>
    <script src="/site.js?v=2" defer></script>
  </body>
</html>`;
}
