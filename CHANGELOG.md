# Changelog

All notable changes to the Rebound core. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## Unreleased

### Added

- Bring in the people who already use your product by account id and email, with `POST /api/public/import` or a CSV upload on the admin screen. Rebound never connects to your database.
- Data protection documents on the **Settings** page: a draft risk assessment, your reason in law, the entry for your record of processing and a privacy-notice paragraph, filled in with your details.
- AI-written text is labelled on the admin screen and marked so other software can recognise it; plans the AI named carry the mark in Stripe.
- The install instructions now wait for the visitor's permission by default (`data-consent="wait"`). Existing installs keep working as they are.
- Plan builder: the **Plans** page shows which features groups use and suggests up to three plans that fit them, priced from your standard plan. **Polish with AI** renames and reprices them with your own AI key, and **Create in Stripe** makes the product, monthly price and payment link with your own key (`REBOUND_STRIPE_KEY`). Pressing the button twice makes one plan.
- Price tests: the **Price tests** page proposes tests from explained groups, keeps every third group as a comparison, counts payments reported after the start and shows the paid rate for each side. Each group's page says which side of a running test it is on.
- Everything is now in the core; Rebound Cloud adds hosting, the AI included and support.
- Explanations: with `REBOUND_AI_KEY` set, each group page asks an AI model (any OpenAI-compatible endpoint, `REBOUND_AI_URL` and `REBOUND_AI_MODEL`) why the group hasn't paid, which plan would fit, and drafts a message. Only the group's shape, your prices and your product description are sent; drafts that would give the person away are retried once.
- Offers inside your product: `Rebound.offer()` now returns the offer you switch on for a group, and `Rebound.accepted()` counts accepts. Offers need an `https://` checkout link and are never shown to groups marked real shared use or converted, groups with a paying account, or groups the explanation says to leave alone, checked in code and by the database.
- **Settings** page for prices, currency and your product description.
- Team sign-ins: add teammates on the **Team** page as admins or members, each with their own password (kept as a scrypt hash). The owner still signs in as `admin`.
- Several products: add up to 20 more on the **Products** page, each with its own public and server key. Grouping, feature use, payments, deletion requests and `GET /api/groups` stay within one product, and two products may use the same account id. The admin screen filters by product.
- More clues for grouping: sign-ups from the same network neighbourhood with the same browser setup (browser family, system, time zone, language and screen size) within 60 days, and pairs of throwaway-mail addresses. Busy networks and colleagues from the same company are left out. Network and setup fingerprints are wiped after 30 days; the address itself is never stored.
- Accounts used together on one computer for over a week are split into their own groups instead of merging everyone.
- **Not the same person** on the admin screen takes an account out of its group and keeps it out.
- Each group shows why its accounts are linked and how sure Rebound is; `GET /api/groups` returns `confidence` and `members`.
- Deletion requests: **Delete someone's data** on the admin screen and `POST /api/public/forget`.
- Automatic retention: sign-ups not seen for `REBOUND_RETENTION_MONTHS` (default 13) are deleted daily; `POST /api/purge` runs it on demand.
- New settings `REBOUND_TRUST_PROXY` and `REBOUND_RETENTION_MONTHS`.
- The playbook: full documentation in [`docs/`](docs/README.md), covering getting started, integration, how grouping works, self-hosting, configuration, upgrading, privacy, the API, architecture and an FAQ.
- `npm run demo` loads 18 made-up sign-ups into a test install, so you can try the admin screen before adding the snippet.
- A demo video, light and dark banners and a social preview image in `assets/`.
- Contributing guide, security policy, code of conduct, and issue and pull request templates.

### Fixed

- Price tests: the comparison groups are now shown no offer while a test runs. They are chosen by chance rather than by order, "paying now" counts only the side shown the new plan, the page warns when that side has no offer switched on, and fewer than 30 groups a side is called too few to trust.
- The snippet can wait for the visitor's permission: with `data-consent="wait"` nothing is stored or sent until `Rebound.consent(true)`.
- A "throttle" recommendation now says that Rebound itself doesn't limit or block anyone.
- `npm start`, `npm run dev` and `npm run migrate` now read `.env`, so running without Docker works as documented.
- Plans in currencies without cents (yen, won and others) are created at the right price; before, Stripe was sent a hundred times the amount.
- The daily clean-up works however many sign-ups have expired, and wipes network and browser-setup clues first.
- Two colleagues on one company domain are no longer grouped through a third, personal address on the same network.
- When a new sign-up joins two groups, an owner's "real shared use" decision and an explanation that advised no offer still hold, so no offer comes back.
- A deletion request also removes that browser's offer views and accepts, and the daily clean-up removes views and accepts older than the retention period.

### Changed

- **License: GNU AGPL v3.** Versions 0.1.0 and earlier stay available under MIT.
- Node.js 22.9 or newer is required (for reading `.env` without extra packages).

## 0.1.0

### Added

- First release of the self-hostable core: sign-up collection, grouping by shared browser or mailbox, feature use, payment reports, the admin screen at `/admin`, the browser snippet and the JSON API.
