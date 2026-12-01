# Pixel Art Studio 2.0 release evidence

Date: 2026-12-02 (Europe/Bucharest).

## Completed local verification

- 16 backend integration/security cases, using temporary databases and ports.
- 6 drawing-engine cases, including full 128×128 fill and non-square rotation.
- 3 black-box operating checks: consistent WAL backup/14-copy retention, clean
  startup/shutdown through a permission-restricted Unix socket, and refusal to
  overwrite regular data files when a socket path is misconfigured.
- 11 Chromium product scenarios: search/favorites, local drawing/history/reload,
  keyboard/modal focus, private rooms/invitations/checkpoints, touch controls,
  320px layouts, PNG/project import/export, two authenticated collaborators,
  conditional undo, offline recovery, wheel zoom, server-provided SEO/private
  indexing and creation of a private remix.
- Browser checks assert no uncaught application or console errors. Desktop and
  mobile screenshots were visually reviewed. TypeScript, ESLint, formatting,
  production build and both complete npm dependency audits passed.
- Backend behavior was verified on the private Node 24.23.0 runtime. The official
  distribution archive was checked against its published SHA-256 manifest.

## Security changes

The historical critical/high findings in SECURITY.md are addressed by revocable
hashed sessions, strict cookie/origin/CSRF checks, identity-bound socket access,
room/member roles, owner controls, validated and bounded packets, operation
idempotency, conditional undo, atomic durable writes, bounded retention and
resource limits. Invalid/missing acknowledgements also consume flood budgets.

The executable external tracker is replaced with first-party minimal visit
requests to the existing self-hosted property. Account/room routes, identifiers,
query strings, fragments and canvas data are excluded. DNT/GPC are honored.
Private vulnerability reporting is enabled for the GitHub repository.

CI uses pinned action commits, read-only checkout credentials, Node 24.23.0,
locked installs, full dependency audits, behavior/browser checks and CodeQL's
extended JavaScript/TypeScript security queries. It has no deploy credentials.

## Public release

Publication and source identity are recorded here after the isolated checks and
safe production cutover. Existing accounts/artwork must retain matching aggregate
counts and protected data digests. Production verification uses anonymous reads;
existing accounts and artwork are never test fixtures.

## Remaining limits

This is one VPS and one SQLite writer, with deliberate capacity/rate budgets;
there is no high-availability claim. Backups are local; encrypted offsite copies
and external alert delivery are not configured. Account recovery/removal is an
operator procedure; no email recovery service was introduced. Browsers can lose
local drafts if storage is cleared or unavailable, so editable exports remain
important. Operation history is bounded and transient reconnects reload state.

The audit combines source/configuration review, dependency advisories and isolated
regression/abuse tests. It is not a claim that every possible vulnerability has
been ruled out. Animation/layers and moderated community challenges remain future
product work, not shipped features.
