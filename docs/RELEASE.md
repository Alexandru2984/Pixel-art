# Pixel Art Studio 2.3 release evidence

Date: 2026-12-02 (Europe/Bucharest).

## Completed local verification

- 22 backend integration/security cases, using temporary databases and ports.
- 10 drawing-engine cases, including layer composition, project normalization,
  independent copies, full 128×128 fill and non-square rotation.
- 6 black-box operating checks: consistent WAL backup/14-copy retention, clean
  startup/shutdown through a permission-restricted Unix socket, and refusal to
  overwrite regular data files, schema downgrade refusal, protected-field
  verification and legacy migration/future-schema rejection.
- 7 offsite recovery cases with real rclone encryption on a temporary local
  backend: round trip/retention/isolation, timestamp changes, same-size cloud
  corruption, damaged downloads, failed provider, unsafe
  encryption configuration, stale backups and concurrent snapshot rotation.
  The encrypted round-trip fixture also preserves hidden layer JSON.
- 16 Chromium product scenarios: search/favorites, local drawing/history/reload,
  keyboard/modal focus, private rooms/invitations/checkpoints, touch controls,
  320px layouts, PNG/project import/export, two authenticated collaborators,
  conditional undo, offline recovery, wheel zoom, server-provided SEO/private
  indexing and creation of a private remix, plus per-layer history/order/reload,
  two-account layer recovery, visible/active PNG pixel comparisons, owner imports
  and 320px layer controls.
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
All HTTP routes, including static files and HTML, also have a 600-request/minute
source budget with IPv6 subnet grouping and a capacity-limited store. API and
authentication limits remain stricter. Rate-limit and other error responses
cannot be cached. A regression case exhausts the real HTML/static budget and
verifies that changing the route or IPv6 host address does not evade it.

The executable external tracker is replaced with first-party minimal visit
requests to the existing self-hosted property. Account/room routes, identifiers,
query strings, fragments and canvas data are excluded. DNT/GPC are honored.
Private vulnerability reporting is enabled for the GitHub repository.

CI uses pinned action commits, read-only checkout credentials, Node 24.23.0,
locked installs, full dependency audits, behavior/browser checks and CodeQL's
extended JavaScript/TypeScript security queries. It has no deploy credentials.

## Initial public release 2.0

Current application source is recorded in `/opt/pixel-art/current/release.json`;
each root-owned release lives under `/opt/pixel-art/releases/<commit>`.
The initial studio cutover used `4cd015b0f148b5a9f239952ec073c217fe27111d`.
The final proxy template and deployment guard handling are tracked in `ops/`.

- Production cutover completed after a quiet legacy window and a verified backup.
- Protected before/after record digests matched; **1 account and 2 rooms preserved**.
- SQLite integrity is `ok`; foreign-key check reports zero errors.
- Public root/API return HTTP 200 through Cloudflare; readiness reports 2.0.0.
- Direct-IP origin access is HTTP 403. Ordinary unrelated VPS users cannot open
  the private socket. TCP port 3000 no longer listens.
- Runtime is `pixelart:pixelart`, private network, AF_UNIX only; data directory is
  0700, database 0600, socket 0660 with an explicit Nginx-user ACL. No restarts
  were observed during release verification.
- Backup and readiness timers are enabled; an actual backup and readiness job ran
  successfully. The follow-up adds the existing encrypted Google Drive remote,
  a separate upload worker, six-hour retries and hourly freshness checks.
- Desktop/mobile checks on the real public domain passed with **zero browser
  errors**, an anonymous read-only room socket and no mobile overflow. No
  production account login or drawing mutation was used for verification.
- The final Nginx policy emits one copy of each security/cache header. HTML uses
  `no-transform` to avoid incompatible edge-injected scripts while retaining
  strict `script-src 'self'`. API `no-store` and immutable asset caching remain.

## Encrypted offsite follow-up

- The real hardened upload service completed a Google Drive upload, cryptcheck,
  downloaded SHA-256 comparison, integrity/foreign-key validation and disposable
  session/invitation revocation. The recovered data preserved 1 account and 2 rooms.
- The underlying raw Drive object was independently read: it has the encrypted
  rclone header and encrypted path components. The app account cannot read backup
  snapshots or the private offsite credentials. Temporary recovery copies were removed.
- Upload/retry and hourly freshness timers are enabled. Initial upload and freshness
  services returned exit 0. Local retention is 14 snapshots; cloud retention is 30
  active points, with older objects moved to Drive trash after successful checks.
- Public privacy copy reflects encrypted Google Drive recovery. Its real-domain
  browser check passed at 320px with no overflow or console errors.
- Seven isolated encryption/failure cases bring automated coverage to 44 cases.
  Timestamp drift is reproduced locally; immutable retries tolerate metadata
  differences while same-size corruption still fails cryptographic verification.

## Layer release 2.1

- 61 isolated cases pass across backend, drawing engine, operating checks,
  encrypted recovery and Chromium flows. New controls and snapshots were checked
  at 320px and on desktop; screenshots were visually reviewed.
- A consistent copy of the real database was migrated from schema 1 to 2 with
  the target runtime user. Protected fields, account/room counts and visible
  images matched; integrity/foreign-key checks passed. The rehearsal preserved
  1 account and 2 rooms and did not mutate the production database.
- The manifest obtains its schema version from storage. Deployment compares
  protected fields while stopped, then starts the service. Incompatible automatic
  downgrade/rollback is refused. See [the layer contract](LAYERS.md).
- The initial Studio 2.1 cutover used application commit
  `5a4a6f45dd8d54fa3d7b61e463a7b30af628446b`. The live health endpoint reports
  2.1.0. Real-domain browser checks passed for an anonymous read-only room,
  two-layer local drawing and 320px layout with zero console/application errors.
  No production account login or drawing mutation was used.
- The final static-analysis follow-up uses literal numeric offsets for layer
  reordering. Invalid numeric/prototype-like directions are rejected, and moving
  layers in both directions preserves their pixels and per-layer undo versions.
- The real offsite worker completed cryptographic verification and a downloaded
  restore of a schema-2 snapshot from this release. Its source integrity and
  foreign keys were checked, counts remain 1 account / 2 rooms, and four cloud
  recovery points were retained at rollout. App and offsite checks returned exit 0.

## Animation release 2.2

- 77 isolated cases pass: 28 backend, 14 drawing/animation engine, 7 operating,
  7 encrypted recovery and 21 Chromium product scenarios. Animation coverage
  includes repeated layer IDs across frames, conditional history, stale/hostile
  structure requests, full-animation checkpoints/remixes, bounded files/wire
  packets, exact PNG sheet pixels and timing maps, manual preview/onion skin,
  local reload and 320px frame controls.
- Existing layer/browser cases still pass. Browser checks reject console and
  uncaught application errors. The mobile timeline screenshot was visually reviewed.
- A consistent copy of the real schema-2 database migrated to schema 3 under the
  app account. All prior account/room fields matched, including permission and
  hidden-layer data; 1 account and 2 rooms were preserved. Integrity/FK checks
  passed and first-frame normalization retained the existing pixels.
- The rehearsal exposed root-owned WAL sidecars from stopped-service read checks.
  Deployment now safely returns SQLite files to the app account before migration
  and startup. Native reopen after a root verification was rehearsed successfully;
  a separate regression rejects symbolic links without changing their targets.
- Real local rclone encryption tests now recover schema 3, both frame durations
  and hidden layer pixels. See [ANIMATION.md](ANIMATION.md) for the public contract.
- Production application release `c1fdd7654e7006be258df659f768687469bbb119`
  reports 2.2.0. SQLite is schema 3 with integrity `ok`, zero FK errors and the
  preserved 1 account / 2 rooms. The private service is active with no automatic
  restarts; directory/database/socket modes remain 0700/0600/0660.
- Real-domain Chromium checks passed for an anonymous read-only room, two-frame
  local drawing, isolated frame pixels, onion skin, manual preview, editable export,
  sheet timing map and 320px frame settings. There was no mobile overflow and
  zero console/application errors. Desktop/mobile screenshots were visually
  reviewed. No production account login or persisted drawing was used.
- The hardened Google Drive worker completed cryptcheck, fresh download/SHA-256
  comparison, integrity/FK validation and disposable session/invitation revocation
  for the schema-3 snapshot `20261202T132815.927843Z.sqlite`. Six recovery points
  were retained. Readiness and offsite freshness checks returned success.
- Both full dependency audits report zero known vulnerabilities. Application and
  operating stages are committed using the repository owner's existing identity,
  with no assistant/coauthor attribution. Source is pushed after live verification.

## Templates and device projects 2.3

- 97 isolated cases pass: 31 backend, 24 drawing/animation/template/storage engine,
  7 operating, 7 encrypted recovery and 28 Chromium scenarios. Tests validate all
  96 starter combinations without counting each combination as a separate case.
- New browser scenarios cover filtering/favorites, palette/size customization,
  editable animation downloads, shared links without automatic replacement,
  preservation of the old canvas, rename/duplicate/download/delete/reopen,
  full/corrupt storage with download fallback, and a stale editor tab.
- Both themes and the template/device flows work at 320px. Desktop and mobile
  screenshots were visually reviewed. Browser scenarios reject console/application
  errors. TypeScript, lint and source-format checks pass.
- Direct and client navigation agree on titles, descriptions, canonical/social
  metadata and indexing. Template fallback HTML describes the library without
  scripts. Device/account/workspace/unknown paths are noindex, with fixed metadata
  excluding arbitrary parameters and artwork.
- SQLite remains schema 3. No new production data stores, vendor integrations or
  dependency packages were added. Local device copies remain outside VPS backups.
  See [TEMPLATES.md](TEMPLATES.md) for storage/recovery boundaries.
- Production application release `31125fc2ab336318793060f75c756f6e18724e20`
  reports 2.3.0. A native schema-3 rehearsal preserved every protected field on a
  consistent real-data copy. Live SQLite integrity/FK checks pass and counts
  remain 1 account / 2 rooms. The private service is active with no automatic restarts.
- Real-domain Chromium passed anonymous room reads, all twelve template cards,
  animated starter customization, palette/size settings, editable download,
  prior local draft recovery, device copies, public/private metadata and 320px
  layouts. Browser errors are zero. Light-theme colors were checked after
  transition completion; desktop/mobile screenshots were visually reviewed.
  No production account login or persisted drawing was used.
- The hardened Google Drive worker verified schema-3 snapshot
  `20261202T163102.938436Z.sqlite` with cryptcheck, fresh download/hash comparison,
  integrity/FK validation and disposable session/invitation revocation. Seven
  recovery points are retained; app readiness/offsite freshness checks return 0.
- Both full dependency audits report zero known vulnerabilities. Source stages use
  the owner's existing Git identity with no assistant/coauthor attribution and
  are pushed after live verification.

## Remaining limits

This is one VPS and one SQLite writer, with deliberate capacity/rate budgets;
there is no high-availability claim. Encrypted offsite recovery uses the existing
Google Drive account; recovery keys must also be kept securely outside the VPS.
External alert delivery is not configured. Account recovery/removal is an
operator procedure; no email recovery service was introduced. Browsers can lose
local drafts if storage is cleared or unavailable, so editable exports remain
important. Operation history is bounded and transient reconnects reload state.

The audit combines source/configuration review, dependency advisories and isolated
regression/abuse tests. It is not a claim that every possible vulnerability has
been ruled out. GIF/video encoders, layer merging and moderated community
challenges remain future product work.
