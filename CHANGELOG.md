# Changelog

All notable changes to the Rebound core. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## Unreleased

### Added

- A public landing page at `/`, with the grouping demo, privacy notes and setup snippet. `/admin` stays the password-protected screen.
- Shared branding and motion on the landing page and the admin screen.

- The playbook: full documentation in [`docs/`](docs/README.md), covering getting started, integration, how grouping works, self-hosting, configuration, upgrading, privacy, the API, architecture and an FAQ.
- `npm run demo` loads 18 made-up sign-ups into a test install, so you can try the admin screen before adding the snippet.
- A demo video, Boards the mascot, light and dark banners and a social preview image in `assets/`.
- Contributing guide, security policy, code of conduct, and issue and pull request templates.

### Fixed

- `npm start`, `npm run dev` and `npm run migrate` now read `.env`, so running without Docker works as documented.

### Changed

- Node.js 22.9 or newer is required (for reading `.env` without extra packages).

## 0.1.0

### Added

- First release of the self-hostable core: sign-up collection, grouping by shared browser or mailbox, feature use, payment reports, the admin screen at `/admin`, the browser snippet and the JSON API.
