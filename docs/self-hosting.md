# Self-hosting

Your court, your rules: Rebound runs anywhere Node.js and PostgreSQL run, and your data never leaves it.

## What it needs

- One small server or container: Rebound is a single Node.js process with little memory use.
- PostgreSQL 13 or newer.
- HTTPS in front of it, because the admin password travels with every admin request.

## With Docker Compose

The repository's `docker-compose.yml` runs Rebound and PostgreSQL together, with the data in a named volume.

```sh
git clone https://github.com/fathyshalaby/rebounds.git
cd rebounds
npm install                      # only needed to make keys
npm run --silent keys > .env
docker compose up -d
```

Rebound listens on port 3000. It updates the database on every start, so there is no separate setup step.

The Compose file uses the database password `rebound`. The database isn't published outside Docker's network, but if you share the host with others, change `POSTGRES_PASSWORD` and the password in `DATABASE_URL` together before the first start.

### Using your own PostgreSQL

To use a managed database instead, run only the Rebound image and give it `DATABASE_URL`:

```sh
docker build -t rebound .
docker run -d --name rebound --env-file .env \
  -e DATABASE_URL="postgres://user:password@db.example.com:5432/rebound" \
  -p 3000:3000 --restart unless-stopped rebound
```

## Running without Docker

You need Node.js 22.9 or newer and a PostgreSQL database.

```sh
git clone https://github.com/fathyshalaby/rebounds.git
cd rebounds
npm install
npm run --silent keys > .env
echo "DATABASE_URL=postgres://user:password@localhost:5432/rebound" >> .env
npm run build
npm start
```

`npm start` reads `.env`, updates the database and listens on `PORT` (default 3000). Settings already in the environment win over `.env`. `.env.example` explains every line.

To keep it running, use your platform's process manager. A minimal systemd unit:

```ini
[Unit]
Description=Rebound
After=network.target

[Service]
WorkingDirectory=/opt/rebounds
ExecStart=/usr/bin/npm start
Restart=always
User=rebound

[Install]
WantedBy=multi-user.target
```

## HTTPS with a reverse proxy

Put Rebound behind a reverse proxy that handles certificates.

**Caddy** gets a certificate for you:

```
rebound.yourcompany.com {
  reverse_proxy localhost:3000
}
```

**nginx**:

```nginx
server {
  listen 443 ssl;
  server_name rebound.yourcompany.com;
  ssl_certificate     /etc/letsencrypt/live/rebound.yourcompany.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/rebound.yourcompany.com/privkey.pem;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
  }
}
```

Behind a proxy, set `REBOUND_TRUST_PROXY=true` so Rebound reads the visitor's network from `X-Forwarded-For` instead of seeing the proxy's own address. Set it only when a proxy you control sits in front: otherwise anyone could send the header and pick their own network. Rebound never stores the address itself; see [Privacy and data](privacy.md).

### Clean-up

Rebound deletes old data by itself once a day (see [Keeping data for a limited time](privacy.md#keeping-data-for-a-limited-time)). If your host stops idle processes, also call `POST /api/purge` with the server key from a daily scheduled job.

### Limiting requests

The public endpoints take the public key, which anyone can read from your page. Rebound checks every field and caps bodies at 8 KB, but it doesn't limit how often someone calls. If your sign-up page is public, add a rate limit at the proxy, for example with nginx:

```nginx
limit_req_zone $binary_remote_addr zone=rebound:10m rate=10r/s;

location /api/public/ {
  limit_req zone=rebound burst=20 nodelay;
  proxy_pass http://127.0.0.1:3000;
}
```

## Health checks

`GET /health` answers `{"ok": true}` when Rebound can reach its database, and `503` when it can't. The Docker image already uses it.

## Backups

Everything is in PostgreSQL, so back up the database. With Docker Compose:

```sh
docker compose exec -T db pg_dump -U rebound rebound > rebound-$(date +%F).sql
```

To restore into a fresh install:

```sh
docker compose exec -T db psql -U rebound rebound < rebound-2026-12-20.sql
```

Keep `.env` safe too. Without the same `REBOUND_SECRET`, a restored database can't match new sign-ups with old ones.

## Logs

Rebound writes one line when it starts and one line per failed request, with no personal data. Errors that reach the database say where they happened, such as `[signup]`.
