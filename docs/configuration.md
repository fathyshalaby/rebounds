# Configuration

Rebound reads twelve settings from the environment. With Docker Compose they come from `.env`; without Docker, run with `node --env-file=.env` or set them however your host does.

`npm run keys` prints fresh values for the four keys.

| Setting | Required | Rules | What it does |
|---|---|---|---|
| `DATABASE_URL` | yes | A PostgreSQL connection string | Where Rebound keeps its data. Docker Compose sets it for you. |
| `PORT` | no | 1 to 65535, default `3000` | The port Rebound listens on. |
| `REBOUND_PUBLIC_KEY` | yes | At least 8 characters | Goes in the `<script>` tag on your site. Safe to be public. |
| `REBOUND_SERVER_KEY` | yes | At least 32 characters, different from the public key | For calls from your own server: reporting payments and reading groups. Keep it private. |
| `REBOUND_ADMIN_PASSWORD` | yes | At least 12 characters | The owner's password for `/admin`, with the user name `admin`. Teammates get their own on the Team page. |
| `REBOUND_SECRET` | yes | At least 32 characters | Salts the email, browser and network fingerprints. Set it once. |
| `REBOUND_TRUST_PROXY` | no | `true` or `false`, default `false` | Read the visitor's network from `X-Forwarded-For`. Turn it on only behind a proxy you run, such as nginx or Caddy. |
| `REBOUND_AI_KEY` | no | Your AI provider's key | Turns on explanations. See [Explanations and offers](ai-and-offers.md). |
| `REBOUND_AI_URL` | no | A web address, default `https://api.openai.com/v1` | Any OpenAI-compatible chat-completions endpoint. |
| `REBOUND_AI_MODEL` | no | default `gpt-4o-mini` | The model to ask. It must support structured (JSON schema) answers. |
| `REBOUND_STRIPE_KEY` | no | A Stripe secret key (`sk_...`) or restricted key (`rk_...`) | Lets the plan builder create plans in your Stripe account. See [Plans and price tests](plans-and-price-tests.md#create-in-stripe). |
| `REBOUND_RETENTION_MONTHS` | no | 1 to 120, default `13` | Delete sign-ups not seen for this many months. See [Privacy and data](privacy.md). |

If a setting is missing or too short, Rebound refuses to start and names it:

```
Rebound can't start:
- REBOUND_SERVER_KEY is missing.
Run `npm run keys` for fresh keys.
```

Prices, currency and your product description are set on the admin screen under **Settings**, not here.

## Changing a key

| Key | How to change it | What happens |
|---|---|---|
| Public key | Change it in `.env`, restart, then update the `data-key` on your site. | Sign-ups from pages with the old key are refused (`404`) until your site is updated, but your pages keep working. |
| Server key | Change it in `.env`, restart, then update your server. | Payment reports with the old key are refused (`401`). |
| Admin password | Change it in `.env` and restart. | Everyone signs in again. |
| `REBOUND_SECRET` | Avoid it. | New sign-ups can no longer be matched with earlier ones. Change it only if you believe it leaked, and expect grouping to start over. |

The keys here belong to the main product, and the admin password is the owner's. Teammates get their own passwords, and further products their own keys, on the admin screen; see [Teams and products](teams-and-products.md).

## Docker and the port

The Docker image listens on 3000 and checks its own health there, so leave `PORT` alone in Docker. To use another port on the host, change the left side of `ports` in `docker-compose.yml`:

```yaml
ports:
  - "8080:3000"
```

## Database

Rebound needs PostgreSQL 13 or newer and opens up to 10 connections. It creates its own tables when it starts. The database user needs to create tables the first time and after upgrades.
