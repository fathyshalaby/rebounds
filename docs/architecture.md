# Architecture

Rebound is deliberately small: one Node.js process, one PostgreSQL database, one script in your page, about 700 lines of TypeScript.

## The big picture

```mermaid
flowchart LR
  subgraph product["Your product"]
    page["Sign-up page<br/>with rebound.js"]
    backend["Your server"]
  end
  subgraph rebound["Rebound (your server)"]
    api["HTTP API<br/>Hono on Node.js"]
    site["Landing page<br/>/"]
    admin["Admin screen<br/>/admin"]
  end
  db[("PostgreSQL<br/>groups and signups")]
  team(["Your team"])

  page -- "signup, usage<br/>public key" --> api
  backend -- "paid, groups<br/>server key" --> api
  api --> db
  admin --> db
  team -- "admin password" --> admin
  visitors(["Visitors"]) --> site
```

## What happens on a sign-up

```mermaid
sequenceDiagram
  participant B as Browser
  participant R as Rebound
  participant P as PostgreSQL
  B->>B: Read or create the random browser id
  B->>R: POST /api/public/signup {key, account_id, device, email}
  R->>R: Check the public key and every field
  R->>R: Fingerprint the browser id and the mailbox root
  R->>P: Lock, insert the sign-up, find matching sign-ups
  alt Matches found
    R->>P: Join them into one group, merging groups if needed
  end
  R-->>B: {"ok": true} (the same answer either way)
```

## Data model

```mermaid
erDiagram
  groups ||--o{ signups : "holds"
  groups {
    uuid id
    text label
    text status "open, contacted, legitimate, converted"
    text note
    jsonb feature_usage "feature name to count"
  }
  signups {
    uuid id
    text account_id "your id, unique"
    text device_hash "fingerprint"
    text email_hash "fingerprint"
    text email_masked
    uuid group_id
    timestamptz paid_at
    numeric paid_monthly
  }
```

The schema is in [`migrations/001_core.sql`](../migrations/001_core.sql).

## The code

| File | What it does |
|---|---|
| [`src/server.ts`](../src/server.ts) | Starts everything: reads settings, updates the database, listens. |
| [`src/config.ts`](../src/config.ts) | Reads and checks the settings, and says plainly what's missing. |
| [`src/app.ts`](../src/app.ts) | Every HTTP route, key check and input check. |
| [`src/signals.ts`](../src/signals.ts) | Mailbox roots, masking, fingerprints, input rules, key generation. |
| [`src/store.ts`](../src/store.ts) | All database reads and writes, including grouping and merging. |
| [`src/landing.ts`](../src/landing.ts) | The public landing page, as server-rendered HTML. |
| [`src/admin.ts`](../src/admin.ts) | The admin screen, as server-rendered HTML. |
| [`src/theme.ts`](../src/theme.ts) | Shared colours, type and buttons for the site and the admin screen. |
| [`public/site.js`](../public/site.js) | Landing-page motion: grouping demo, copy button, scroll reveals. |
| [`src/db.ts`](../src/db.ts) | The database connection and the migration runner. |
| [`public/rebound.js`](../public/rebound.js) | The browser snippet. No dependencies, no build step. |
| [`scripts/demo-seed.ts`](../scripts/demo-seed.ts) | The demo data behind `npm run demo`. |

## Design choices

- **Fingerprints, not addresses.** Matching only needs to know two values are equal, so Rebound stores salted HMACs. See [Privacy and data](privacy.md).
- **One lock for sign-ups.** Grouping takes a database lock, so two sign-ups arriving together can't build two groups for one person. Sign-ups are a low-volume event, so this costs nothing in practice.
- **Answers that don't tell.** Public replies are the same whether or not an account was linked.
- **The admin screen is plain HTML.** No front-end build, and no JavaScript. It sends strict security headers, and refuses form posts from other sites because browsers send the password automatically.
- **The landing page is public.** `/` explains the core, with a small script for the grouping demo. It never reads the database.
- **Fail quietly in the browser, loudly on the server.** The snippet never breaks your page; the server logs every failure and refuses to start with bad settings.
- **Database changes are all or nothing.** See [Upgrading](upgrading.md#how-database-changes-work).

## Tech

Node.js 22, [Hono](https://hono.dev), [postgres.js](https://github.com/porsager/postgres), [zod](https://zod.dev), PostgreSQL 13+. Tests use [Vitest](https://vitest.dev) against a real database.
