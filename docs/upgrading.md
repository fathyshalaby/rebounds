# Upgrading

## Moving to a new version

1. Read [CHANGELOG.md](../CHANGELOG.md) for anything marked as a breaking change.
2. [Back up the database](self-hosting.md#backups).
3. Get the new code and restart.

With Docker Compose:

```sh
git pull
docker compose up -d --build
```

Without Docker:

```sh
git pull
npm install
npm run build
npm start        # or restart your service
```

Rebound applies any new database changes when it starts. Nothing else is needed.

## How database changes work

Database changes live in `migrations/` as numbered `.sql` files (`001_core.sql`, `002_...sql`). When Rebound starts, or when you run `npm run migrate`:

- it creates a `rebound_migrations` table to remember which files have run,
- it runs every file that hasn't, in name order,
- all of them run in **one transaction**: if one fails, none are applied and Rebound doesn't start, so the database is never left half-changed,
- a lock stops two servers changing the database at the same time, so running several copies is safe.

To apply changes without starting the server, for example as a release step:

```sh
npm run migrate
# Applied: 002_example.sql   or   Database is up to date.
```

## Writing a database change

1. Add a new file with the next number, such as `migrations/002_group_owner.sql`. Never edit a file that has been released: installs that already ran it won't run it again.
2. Write plain SQL. Prefer changes that old code can live with, such as adding a column with a default, so a rolling restart doesn't break.
3. Add or update a test in `test/app.test.ts` and run the tests against a throwaway database (see [CONTRIBUTING.md](../CONTRIBUTING.md)).
