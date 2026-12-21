# Contributing to Rebound

Thanks for wanting to help. Rebound's core is small on purpose, so the best contributions keep it that way: clear code, a test for every change, and no new dependency unless it pulls its weight.

## Before you start

- **Bugs:** [open a bug report](https://github.com/fathyshalaby/rebounds/issues/new?template=bug_report.yml) with the steps to reproduce it.
- **Ideas:** [open a feature request](https://github.com/fathyshalaby/rebounds/issues/new?template=feature_request.yml) before writing a large change, so we can agree on the shape first.
- **Security problems:** don't open an issue. Follow [SECURITY.md](SECURITY.md).

## Set up

You need Node.js 22.9+ and PostgreSQL 13+ (Docker is the easiest way to get one).

```sh
git clone https://github.com/fathyshalaby/rebounds.git
cd rebounds
npm install

# A throwaway database for the tests:
docker run -d --name rebound-test -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=rebound_test -p 5432:5432 postgres:16-alpine
```

## Check your work

```sh
npm run typecheck
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/rebound_test npm test
npm run build
```

The database tests drop and recreate every table in `TEST_DATABASE_URL`, so never point it at a database you care about. Without it, only the tests that need no database run.

To try a change by hand, run `npm run dev` with a `.env` (see [Getting started](docs/getting-started.md)) and load demo data with `npm run demo`.

## Guidelines

- **Tests:** add or update a test in `test/` for every change in behaviour. Database behaviour is tested against a real PostgreSQL in `test/app.test.ts`.
- **Database changes:** add a new numbered file in `migrations/`; never edit one that has been released. See [Upgrading](docs/upgrading.md#writing-a-database-change).
- **Privacy:** don't store email addresses, browser ids or IP addresses in readable form, and don't let a public endpoint's answer reveal whether an account was linked. Read [Privacy and data](docs/privacy.md) first.
- **The snippet** (`public/rebound.js`) stays dependency-free, works without a build step and must never throw into the host page.
- **Wording:** messages people read (the admin screen, errors, docs) use plain words and say what to do next.
- **Docs:** if you change behaviour, settings or the API, update the matching page in `docs/` and add a line to [CHANGELOG.md](CHANGELOG.md) under "Unreleased".

## Pull requests

1. Fork the repository and create a branch from `main`.
2. Make your change with tests.
3. Make sure typecheck, tests and build pass.
4. Open a pull request and fill in the template.

Small, focused pull requests are reviewed fastest. By contributing, you agree that your work is released under the [GNU AGPL v3](LICENSE), and to follow the [Code of Conduct](CODE_OF_CONDUCT.md).
