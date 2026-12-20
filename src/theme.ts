/** Shared look for the landing page and the admin screen. */
export const TOKENS = `
  :root {
    --ink: #0b1c2e;
    --navy: #102a43;
    --navy-2: #17344f;
    --paper: #f3efe6;
    --paper-2: #e8e2d4;
    --card: #fffdf8;
    --muted: #5b6b7c;
    --line: rgba(16, 42, 67, 0.12);
    --orange: #f28a2e;
    --orange-2: #d4661a;
    --mint: #3ddc97;
    --money: #0e7c5a;
    --money-soft: #dcf5ea;
    --rim: #e8592a;
    --shadow: 0 18px 50px rgba(11, 28, 46, 0.12);
    --radius: 18px;
    --font: "Avenir Next", "Segoe UI", ui-sans-serif, system-ui, -apple-system, sans-serif;
    --mono: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
  }
  * { box-sizing: border-box; }
  html { scroll-behavior: smooth; }
  body {
    margin: 0;
    color: var(--ink);
    background: var(--paper);
    font: 16px/1.55 var(--font);
    font-variant-numeric: tabular-nums;
  }
  img, svg { display: block; max-width: 100%; }
  a { color: inherit; }
  :focus-visible { outline: 2px solid var(--orange); outline-offset: 3px; }
  .skip {
    position: absolute; left: 12px; top: -40px; background: var(--ink); color: #fff;
    padding: 8px 12px; border-radius: 8px; z-index: 20;
  }
  .skip:focus { top: 12px; }
  .wrap { width: min(1120px, calc(100% - 40px)); margin: 0 auto; }
  .brand {
    display: inline-flex; align-items: center; gap: 10px;
    text-decoration: none; font-weight: 750; letter-spacing: -0.03em;
  }
  .brand img { width: 34px; height: 34px; }
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 8px;
    border: 0; border-radius: 999px; padding: 12px 18px; font: inherit; font-weight: 700;
    text-decoration: none; cursor: pointer; transition: transform .18s ease, box-shadow .18s ease, background .18s ease;
  }
  .btn:hover { transform: translateY(-1px); }
  .btn:active { transform: translateY(0); }
  .btn-primary { background: var(--orange); color: #1a1208; box-shadow: 0 10px 24px rgba(242, 138, 46, 0.28); }
  .btn-primary:hover { background: #ff9a45; }
  .btn-dark { background: var(--ink); color: #fff; }
  .btn-ghost { background: transparent; color: inherit; border: 1px solid currentColor; }
  .pill {
    display: inline-flex; align-items: center; gap: 6px;
    border: 1px solid var(--line); border-radius: 999px; padding: 5px 11px;
    font-size: 13px; font-weight: 650; background: rgba(255,255,255,.55);
  }
  @media (prefers-reduced-motion: reduce) {
    html { scroll-behavior: auto; }
    *, *::before, *::after { animation: none !important; transition: none !important; }
  }
`;

export const GITHUB = "https://github.com/fathyshalaby/rebounds";
export const CLOUD = "https://find-loyal-leads.lovable.app";
export const DOCS = `${GITHUB}/blob/main/docs/getting-started.md`;
