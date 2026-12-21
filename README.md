<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.svg">
    <img src="assets/banner-light.svg" alt="Rebound: every missed shot is a second chance. Boards, a basketball mascot, reaches up for a ball bouncing off the rim." width="100%">
  </picture>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-0e7c5a" alt="AGPL-3.0 license"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A522.9-102a43" alt="Node.js 22.9 or newer">
  <img src="https://img.shields.io/badge/postgres-%E2%89%A513-102a43" alt="PostgreSQL 13 or newer">
  <a href="docs/README.md"><img src="https://img.shields.io/badge/docs-the%20playbook-f28a2e" alt="Documentation"></a>
</p>

<p align="center">
  <a href="docs/getting-started.md">Getting started</a> ·
  <a href="docs/integrate.md">Add it to your product</a> ·
  <a href="docs/how-grouping-works.md">How grouping works</a> ·
  <a href="docs/self-hosting.md">Self-hosting</a> ·
  <a href="docs/api.md">API</a>
</p>

# Rebound

Some people make account after account so they can keep using your product for free. **Rebound spots them** and groups the accounts that belong to one person or team. You see who they are and what they use, then decide what to do: offer them a plan that fits, or leave them alone.

In basketball, a rebound is the second chance after a missed shot. A free sign-up that never pays is a miss. Rebound is how you get the ball back.

This repository is the **open-source core**. You run it on your own server, your data stays there, and it's free under the GNU AGPL v3.

<p align="center">
  <img src="assets/demo.gif" alt="A new free trial on a demo product is linked to four earlier accounts from the same mailbox, then marked as contacted on the Rebound admin screen." width="880">
  <br>
  <sub>A new sign-up is linked to four earlier ones from the same inbox. <a href="docs/media/demo.mp4">Watch in full quality</a>.</sub>
</p>

## Quick start

You need Docker and Node.js 22.9 or newer.

```sh
git clone https://github.com/fathyshalaby/rebounds.git
cd rebounds
npm install
npm run --silent keys > .env   # four fresh keys
docker compose up -d           # Rebound and PostgreSQL on port 3000
npm run demo                   # optional: 18 made-up sign-ups to look at
```

Open <http://localhost:3000/admin> and sign in as `admin` with the `REBOUND_ADMIN_PASSWORD` from `.env`.

No Docker? See [Running without Docker](docs/self-hosting.md#running-without-docker).

## Add it to your product

```html
<script src="https://rebound.yourcompany.com/rebound.js" data-key="rb_pub_..."></script>
<script>
  // After someone creates an account:
  Rebound.signup(user.id, user.email);
</script>
```

```js
Rebound.track("exports"); // optional: what they use
```

```sh
# From your server, when an account starts paying:
curl -X POST https://rebound.yourcompany.com/api/public/paid \
  -H "Authorization: Bearer $REBOUND_SERVER_KEY" \
  -H "Content-Type: application/json" \
  -d '{"account_id": "user_123", "amount": 19}'
```

Every snippet call fails quietly: if Rebound is down, your sign-up page keeps working. The full guide is in [Add it to your product](docs/integrate.md).

## How it works

```mermaid
flowchart LR
  page["Your sign-up page<br/>rebound.js"] -- "account id, browser id, email" --> rebound["Rebound<br/>on your server"]
  rebound -- "salted fingerprints only" --> db[("PostgreSQL")]
  rebound --> admin["Admin screen<br/>groups, largest first"]
```

1. After someone signs up, the snippet sends Rebound your account id, a random id kept in that browser and, if you like, the email address.
2. Rebound links the new account to earlier ones that share the **browser** or the **mailbox**. It knows `maya+trial2@gmail.com` and `m.aya@gmail.com` land in the same inbox.
3. Linked accounts form a **group**. A sign-up that connects two groups merges them.
4. The admin screen lists groups with masked emails, the features they use and how many accounts pay. Mark each one as contacted, real shared use or converted.

More in [How grouping works](docs/how-grouping-works.md) and [Architecture](docs/architecture.md).

## Privacy by design

- **Email addresses are never stored.** Only a salted fingerprint of the mailbox and a masked form like `m•••@gmail.com`.
- **No IP addresses stored.** The network neighbourhood and browser setup are fingerprinted, used only together, and wiped after 30 days. Names and page content are never collected.
- **Nothing leaves your server.**
- **Replies never tell.** The person signing up can't learn from Rebound's answers whether they were linked.
- **Deletion in one call.** Delete someone's data from the admin screen or `POST /api/public/forget`; old sign-ups are deleted automatically after 13 months.

Details, deletion requests and retention: [Privacy and data](docs/privacy.md).

## Core or Cloud

Everything is in both. **Rebound Cloud** is the hosted version: no servers to run, AI included, updates and backups done for you, and help from people who turn groups into paying customers every day. See [find-loyal-leads.lovable.app](https://find-loyal-leads.lovable.app).

| | Core (this repo) | Rebound Cloud |
|---|:---:|:---:|
| Collect sign-ups from your product | ✓ | ✓ |
| Group accounts that share a browser or mailbox | ✓ | ✓ |
| More clues: network and browser setup, throwaway mail | ✓ | ✓ |
| Deletion requests and automatic retention | ✓ | ✓ |
| Team sign-ins with roles, and up to 20 more products | ✓ | ✓ |
| AI explanation of why a group hasn't paid | with your own AI key | ✓ AI included |
| Offers shown inside your product | ✓ | ✓ |
| Record which features each group uses | ✓ | ✓ |
| Track contacted, real shared use and converted | ✓ | ✓ |
| Record which accounts start paying | ✓ | ✓ |
| Plan builder, created in Stripe | with your own Stripe key | ✓ |
| Price tests with a comparison group | ✓ | ✓ |
| Hosting, updates and backups | you run it | ✓ done for you |
| Support | community | ✓ |

The snippet works with both: the same calls do the same things on either.

## Documentation

The [playbook](docs/README.md) has everything:
[getting started](docs/getting-started.md),
[integration](docs/integrate.md),
[how grouping works](docs/how-grouping-works.md),
[self-hosting](docs/self-hosting.md),
[configuration](docs/configuration.md),
[upgrading](docs/upgrading.md),
[privacy](docs/privacy.md),
[API](docs/api.md),
[architecture](docs/architecture.md) and the
[FAQ](docs/faq.md).

## Meet Boards

<img src="assets/boards.svg" alt="Boards, a cheerful basketball with its hands up" width="110" align="left">

Boards is our mascot: a basketball with its hands up, always ready to grab the rebound. Rebounding is also called "crashing the boards", hence the name. You'll find Boards on the banner, in the docs and in [`assets/`](assets/), free to use when you write about Rebound.

<br clear="left">

## Contributing

Issues and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md); for security problems, follow [SECURITY.md](SECURITY.md) instead of opening an issue. Everyone taking part agrees to the [Code of Conduct](CODE_OF_CONDUCT.md).

```sh
npm install
npm run typecheck
TEST_DATABASE_URL=postgres://postgres@localhost:5432/rebound_test npm test
```

## License

GNU Affero General Public License v3.0. See [LICENSE](LICENSE). You can run, change and sell services on Rebound; if you offer a changed version to others over a network, share your changes under the same license.

The browser snippet, [`public/rebound.js`](public/rebound.js), stays under the MIT license, so you can put it in your own pages without any conditions. Versions 0.1.0 and earlier were released under the MIT license.
