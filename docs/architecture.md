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
    admin["Admin screen<br/>/admin"]
  end
  db[("PostgreSQL<br/>groups and signups")]
  team(["Your team"])

  page -- "signup, usage<br/>public key" --> api
  backend -- "paid, groups<br/>server key" --> api
  api --> db
  admin --> db
  team -- "admin password" --> admin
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
  products ||--o{ groups : "owns"
  products ||--o{ signups : "owns"
  groups ||--o{ signups : "holds"
  groups {
    uuid id
    text label
    text status "open, contacted, legitimate, converted"
    text note
    jsonb feature_usage "feature name to count"
    uuid product_id "null: main product"
  }
  products {
    uuid id
    text name
    text public_key
    text server_key_hash "SHA-256"
  }
  groups ||--o| diagnoses : "explained by"
  groups ||--o| offers : "shown"
  groups ||--o{ offer_events : "counted"
  diagnoses {
    uuid group_id
    text diagnosis
    text offer_type
    text offer_draft
    text prompt_version
  }
  offers {
    uuid group_id
    text headline
    numeric price
    text checkout_url "https only when live"
    bool live
  }
  offer_events {
    uuid group_id
    text kind "view or accept"
    text device_hash
    date day
  }
  groups ||--o{ experiment_groups : "tested in"
  experiments ||--o{ experiment_groups : "covers"
  products ||--o{ created_plans : "sells"
  experiments {
    uuid id
    text tier_name
    numeric tier_price
    text status "running or concluded"
    timestamptz started_at
  }
  experiment_groups {
    uuid experiment_id
    uuid group_id
    text variant "treatment or control"
  }
  created_plans {
    uuid id
    text name
    text_array features
    numeric monthly_price
    text checkout_url
  }
  users {
    uuid id
    text name
    text password_hash "scrypt"
    text role "admin or member"
  }
  signups {
    uuid id
    text account_id "your id, unique"
    text device_hash "fingerprint"
    text email_hash "fingerprint"
    text email_masked
    bool email_throwaway
    text network_hash "fingerprint, wiped after 30 days"
    text setup_hash "fingerprint, wiped after 30 days"
    uuid matched_signup "linked by network"
    text kept_apart "in_use_together or owner"
    uuid product_id "null: main product"
    uuid group_id
    timestamptz paid_at
    numeric paid_monthly
  }
```

The schema is in [`migrations/`](../migrations/).

## The code

| File | What it does |
|---|---|
| [`src/server.ts`](../src/server.ts) | Starts everything: reads settings, updates the database, listens. |
| [`src/config.ts`](../src/config.ts) | Reads and checks the settings, and says plainly what's missing. |
| [`src/app.ts`](../src/app.ts) | Every HTTP route, key check and input check. |
| [`src/signals.ts`](../src/signals.ts) | Mailbox roots, masking, fingerprints, input rules, key generation. |
| [`src/clues.ts`](../src/clues.ts) | Network neighbourhood, browser setup, throwaway and work addresses. |
| [`src/store.ts`](../src/store.ts) | All database reads and writes: grouping, merging, splitting, deletion and retention. |
| [`src/admin.ts`](../src/admin.ts) | The admin screen, as server-rendered HTML. |
| [`src/theme.ts`](../src/theme.ts) | Shared colours, type and buttons for the admin screen. |
| [`src/prompts.ts`](../src/prompts.ts) | The AI's instructions, the shape-only prompt, and the checks on drafts. |
| [`src/ai.ts`](../src/ai.ts) | The call to an OpenAI-compatible endpoint, with one retry when a draft gives the person away. |
| [`src/advice.ts`](../src/advice.ts) | Settings, explanations and offers in the database, and the rules for showing an offer. |
| [`src/offers.ts`](../src/offers.ts) | Suggested offers for each recommendation, and the rules an offer's form must meet. |
| [`src/plans.ts`](../src/plans.ts) | Plan suggestions from feature use, everyday prices, and the plan form's rules. |
| [`src/plans-ai.ts`](../src/plans-ai.ts) | The AI polish for suggested plans: renames and reprices, never adds features. |
| [`src/stripe.ts`](../src/stripe.ts) | The two Stripe calls, with your own key: a product with a monthly price, and a payment link. |
| [`src/experiments.ts`](../src/experiments.ts) | Price test proposals from explained groups, and the paid-rate maths. |
| [`src/pricing.ts`](../src/pricing.ts) | Created plans and price tests in the database, and the every-third-group comparison split. |
| [`src/team.ts`](../src/team.ts) | Sign-in, roles, teammates' passwords, products and their keys. |
| [`src/db.ts`](../src/db.ts) | The database connection and the migration runner. |
| [`public/rebound.js`](../public/rebound.js) | The browser snippet. No dependencies, no build step. |
| [`scripts/demo-seed.ts`](../scripts/demo-seed.ts) | The demo data behind `npm run demo`. |

## Design choices

- **Fingerprints, not addresses.** Matching only needs to know two values are equal, so Rebound stores salted HMACs. See [Privacy and data](privacy.md).
- **One lock for sign-ups.** Grouping takes a database lock, so two sign-ups arriving together can't build two groups for one person. Sign-ups are a low-volume event, so this costs nothing in practice.
- **Answers that don't tell.** Public replies are the same whether or not an account was linked.
- **The admin screen is plain HTML.** No front-end build, and no JavaScript. It sends strict security headers, and refuses form posts from other sites because browsers send the password automatically.
- **Fail quietly in the browser, loudly on the server.** The snippet never breaks your page; the server logs every failure and refuses to start with bad settings.
- **Database changes are all or nothing.** See [Upgrading](upgrading.md#how-database-changes-work).

## Tech

Node.js 22, [Hono](https://hono.dev), [postgres.js](https://github.com/porsager/postgres), [zod](https://zod.dev), PostgreSQL 13+. Tests use [Vitest](https://vitest.dev) against a real database.
