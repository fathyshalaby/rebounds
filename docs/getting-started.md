# Getting started

Tip-off: in five minutes you'll have Rebound running on your machine, full of demo sign-ups, so you can see the groups before you touch your product.

## What you need

- [Docker](https://docs.docker.com/get-docker/) with Compose
- Node.js 22 or newer (used to make keys and to load the demo data)

No Docker? Follow [Running without Docker](self-hosting.md#running-without-docker) instead, then come back to step 3.

## 1. Get the code and make keys

```sh
git clone https://github.com/fathyshalaby/rebounds.git
cd rebounds
npm install
npm run --silent keys > .env
```

`npm run keys` prints four fresh values. Nothing is stored anywhere else, so `.env` is the only copy. It looks like this:

```sh
REBOUND_PUBLIC_KEY=rb_pub_...
REBOUND_SERVER_KEY=rb_sec_...
REBOUND_ADMIN_PASSWORD=...
REBOUND_SECRET=...
```

What each one does is in [Configuration](configuration.md).

## 2. Start Rebound

```sh
docker compose up -d
```

This builds Rebound, starts PostgreSQL next to it and sets up the database. Check it's up:

```sh
curl http://localhost:3000/health
# {"ok":true}
```

## 3. Load demo data

```sh
npm run demo
```

This sends 18 made-up sign-ups through the same API your product will use: a person reusing one Gmail inbox with dots and `+tags`, an agency sharing one laptop, a family computer, someone who finally pays, and a few honest single sign-ups. Every address is invented or on an `example` domain.

> Only run the demo against a test install. Its sign-ups go in exactly like real ones.

`npm run demo` reads your keys from `.env` and talks to `http://localhost:3000` (or the `PORT` in `.env`). To point it somewhere else, set `REBOUND_URL`.

## 4. Open the site and the admin screen

Go to <http://localhost:3000> for the landing page, then <http://localhost:3000/admin>. Sign in with the user name `admin` and the `REBOUND_ADMIN_PASSWORD` from `.env`.

You should see 5 groups holding 15 of the 18 sign-ups, largest first. For each group you can read the masked email addresses, the features it used and whether any account pays. Pick a status and add a note to keep track of what you decided:

| Status | Use it for |
|---|---|
| To do | New groups nobody has looked at yet. |
| Contacted | You reached out, for example with a plan that fits them. |
| Real shared use | Genuinely different people on one computer, such as a family. Leave them be. |
| Converted | Someone in the group pays. Set for you when your server reports a payment. |

## Start again

To wipe the demo data and start clean:

```sh
docker compose down -v   # -v deletes the database volume
docker compose up -d
```

## Next

- [Add Rebound to your product](integrate.md)
- [How grouping works](how-grouping-works.md)
- [Put it on a real server](self-hosting.md)
