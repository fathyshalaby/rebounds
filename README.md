# Rebound

Some people make account after account so they can keep using your product for free. Rebound spots them and groups the accounts that belong to one person or team. You can then see who they are, what they use, and decide what to do: offer them a plan that fits, or leave them alone.

This repository is the **open source core** of Rebound. You run it on your own server and your data stays there. It is free under the MIT license.

**Rebound Cloud** is the hosted version. It adds AI explanations of why each group hasn't paid, offers shown inside your product, a plan builder that creates new pricing plans in Stripe, and price tests. See [find-loyal-leads.lovable.app](https://find-loyal-leads.lovable.app).

| | Core (this repo) | Rebound Cloud |
|---|---|---|
| Collect sign-ups from your product | ✓ | ✓ |
| Group accounts that share a browser or mailbox | ✓ | ✓ |
| Record which features each group uses | ✓ | ✓ |
| Mark groups as contacted, real shared use or converted | ✓ | ✓ |
| Record which accounts start paying | ✓ | ✓ |
| AI explanation of why a group hasn't paid | | ✓ |
| Offers shown inside your product | | ✓ |
| Plan builder with one-click Stripe plans | | ✓ |
| Price tests and pricing insight | | ✓ |

The browser snippet works with both: the same calls do the same things on either.

## How it works

1. Your sign-up page loads a small script from your Rebound server.
2. After someone creates an account, the script sends Rebound the account id, a random id stored in that browser and, optionally, the email address.
3. Rebound links the new account to earlier ones that share the browser or the mailbox. It treats `max.power+trial2@gmail.com` and `maxpower@gmail.com` as the same mailbox. Linked accounts form a **group**, and a sign-up that connects two groups merges them.
4. The admin screen at `/admin` lists groups, largest first, with masked emails, the features each group uses and how many of its accounts pay.

### What is stored

- **Emails are never stored in full.** Rebound keeps a salted fingerprint of the mailbox, so it can tell when two match, plus a masked form for people to read (`m•••@gmail.com`).
- The browser id is stored only as a salted fingerprint.
- No IP addresses, names or page content are collected.
- Nothing leaves your server.

Answers to the browser never say whether an account was linked, because the person signing up can read them.

## Quick start with Docker

You need Docker and Node.js 22 or newer (Node is only used to generate keys).

```sh
git clone https://github.com/fathyshalaby/rebounds.git
cd rebounds
npm install
npm run --silent keys > .env   # four fresh keys
docker compose up -d       # starts Rebound and Postgres on port 3000
```

Open `http://localhost:3000/admin` and sign in with the user name `admin` and the `REBOUND_ADMIN_PASSWORD` from `.env`.

## Running without Docker

You need Node.js 22+ and PostgreSQL 13+.

```sh
npm install
cp .env.example .env       # set DATABASE_URL, then paste the output of `npm run keys`
npm run build
npm start                  # updates the database, then listens on PORT (3000)
```

For development: `npm run dev`.

## Settings

| Variable | What it is |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string. |
| `PORT` | Port to listen on. Default `3000`. |
| `REBOUND_PUBLIC_KEY` | Goes in the `<script>` tag on your site. Safe to be public. |
| `REBOUND_SERVER_KEY` | For calls from your own server. Keep it private. At least 32 characters. |
| `REBOUND_ADMIN_PASSWORD` | Password for `/admin`. At least 12 characters. |
| `REBOUND_SECRET` | Salts the email and browser fingerprints. At least 32 characters. If you change it, new sign-ups won't match older ones. |

Serve Rebound over HTTPS in production (behind a reverse proxy such as Caddy or nginx): the admin password is sent with every admin request.

## Add it to your product

On your sign-up page:

```html
<script src="https://rebound.yourcompany.com/rebound.js" data-key="rb_pub_..."></script>
<script>
  // After someone creates an account:
  Rebound.signup(user.id, user.email);
</script>
```

Wherever people use a feature you care about (one report per feature per page load is enough):

```js
Rebound.track("exports");
Rebound.track("api");
```

Feature names are lowercase letters, digits, `_`, `.` and `-`, up to 48 characters. Each group keeps up to 50 feature names.

When an account starts paying, tell Rebound from your server (never from the browser):

```sh
curl -X POST https://rebound.yourcompany.com/api/public/paid \
  -H "Authorization: Bearer $REBOUND_SERVER_KEY" \
  -H "Content-Type: application/json" \
  -d '{"account_id": "user_123", "amount": 19}'
```

If that account is in a group, the group is marked **converted**.

Every snippet call fails quietly: if Rebound is down, your sign-up page keeps working.

## API

| Method and path | Key | What it does |
|---|---|---|
| `POST /api/public/signup` | public key in body | `{ key, account_id, device, email? }` Records a sign-up. |
| `POST /api/public/usage` | public key in body | `{ key, device, feature }` Counts one use of a feature for the browser's group. |
| `POST /api/public/paid` | server key as `Bearer` | `{ account_id, amount? }` Records that an account pays. |
| `GET /api/groups?status=` | server key as `Bearer` | Lists groups as JSON. `status` is `open`, `contacted`, `legitimate` or `converted`. |
| `GET /api/public/offer` | none | Always `{ "offer": null }` here. Offers are part of Rebound Cloud. |
| `GET /rebound.js` | none | The browser snippet. |
| `GET /health` | none | `{ "ok": true }` when the database answers. |

## Development

```sh
npm install
npm run typecheck
TEST_DATABASE_URL=postgres://postgres@localhost:5432/rebound_test npm test
```

The database tests drop and recreate every table in `TEST_DATABASE_URL`, so point it at a throwaway database. Without it, only the tests that need no database run.

Database changes go in `migrations/` as numbered `.sql` files. They run in name order when the server starts (or with `npm run migrate`), all in one transaction.

## License

MIT. See [LICENSE](LICENSE).
