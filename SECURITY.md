# Security

## Reporting a problem

Please don't report security problems in public issues.

Use GitHub's private reporting instead: open the repository's **Security** tab and choose **Report a vulnerability**. Only the maintainers can see your report.

Please include what an attacker could do, the steps to reproduce it, and the version or commit you tested. We'll reply within a week, keep you updated while we fix it, and credit you in the release notes unless you'd rather we didn't.

## Supported versions

Security fixes go into the latest release on `main`. Please upgrade before reporting, if you can.

## What's in scope

- The server in `src/`, the database changes in `migrations/` and the snippet in `public/rebound.js`.
- The Docker image built from this repository's `Dockerfile`.

Problems in your own deployment (an exposed database, a missing HTTPS proxy, a leaked `.env`) are outside the project, but [Self-hosting](docs/self-hosting.md) explains how to avoid them.

## How Rebound protects your data

- Email addresses and browser ids are stored only as salted fingerprints; see [Privacy and data](docs/privacy.md).
- Public endpoints take only the public key, check every field, cap bodies at 8 KB and never say whether an account was linked.
- Server endpoints need the server key, compared in constant time.
- The admin screen needs a password, sends strict security headers and refuses form posts from other sites.
