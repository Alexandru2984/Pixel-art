# Security review and operating model

## Historical baseline: 2026-12-01

These findings describe the pre-upgrade implementation. Current remediation and
verification evidence are recorded in [RELEASE.md](RELEASE.md).

Review of source, active systemd configuration, Nginx routing and aggregate schema
metadata. No exploit requests were sent to production. Baseline database: one
account, two rooms. Do not copy account contents or canvas data into this document.

| Severity | Finding | Source evidence / consequence |
| --- | --- | --- |
| Critical | Known JWT fallback is active | server.js:16; active process has no JWT_SECRET. Forged identity is possible. |
| Critical | Unauthenticated socket writes and clears | connection/join/draw/clear handlers have no session or owner checks. |
| High | Malformed packets can reject async handlers | Destructuring null, fractional rows and unchecked pixel entries can throw. |
| High | No application flood or capacity budgets | Login bcrypt work, rooms, socket batches, cached rooms and chat are unbounded. |
| High | Cross-origin socket access | Wildcard origin; no handshake identity binding. |
| High | Lost collaborative edits | No operation version, sender acknowledgement or conditional undo. |
| High | Acknowledged-by-UI work is not durable | Thirty-second full-state save, no flush/close on termination. |
| Medium | Perpetual bearer tokens in localStorage | No expiry, revocation or server logout. |
| Medium | Client controls attribution | Chat and cursor names are supplied by the caller. |
| Medium | Full room states in unpaginated gallery | All room canvases returned on every gallery request. |
| Medium | SQLite integrity/recovery is incomplete | No migrations, explicit foreign-key enforcement, WAL or backup procedure. |
| Medium | Weak input/account policy | Missing type, integer, length, username and password constraints; login enumerates accounts. |
| Medium | Incomplete release assurance | No project tests or CI; runtime user shares the VPS owner's identity. |

## Threat model

Internet visitors, malicious registered accounts and cross-origin pages are
untrusted. The authoritative boundary is HTTP/Socket.IO -> application validation
-> database transaction, never the React interface. Highest baseline risks are
spoofed identity, artwork tampering and resource exhaustion. A complete compromise
exposes account hashes, saved artwork, memberships and live chat; shared VPS
identity increases its potential impact. Financial exposure is not quantified.

Use random revocable session cookies with hashed storage, HttpOnly/SameSite/Secure
in production, exact Origin checks and CSRF tokens. Socket identity comes from the
same cookie and CSRF handshake and is revalidated on mutations. Room IDs are not
credentials. Invitation capabilities are hashed, expire, can be revoked and are
exchanged from URL fragments. Private responses are never cached or indexed.

Bound bodies, coordinates, color syntax, operations, rooms, snapshots, participants,
chat history, rate-limit maps and concurrent password hashing. Store each accepted
operation atomically with canvas revision before broadcasting to every client.
Conditional undo changes only pixels still owned by that operation.

## Detection and response

Readiness checks database access. Structured security events exclude passwords,
cookies, CSRF values, invite tokens, chat and artwork. Investigate repeated 429s,
rejected socket packets, database errors and abnormal restarts. These signals need
an operator/monitor; logs alone do not constitute an alerting service.

For suspected account/session compromise: restrict this vhost, revoke sessions
and invitations, preserve restricted database/log evidence, restore reviewed code,
and verify access controls on an isolated copy. For artwork corruption: stop
mutations, take a consistent snapshot, inspect room revisions/snapshots and restore
with the owner. Never restore an old database over the live one without preserving
the newer state. Notification obligations require a separate incident assessment.

Before deployment, rehearse: revoke a synthetic user's session with an open socket;
attempt an unauthorized private-room read; restart an isolated service after an
acknowledged edit and recover the same revision. Record actual results in RELEASE.md.

## Dependencies and perimeter

Nginx and the existing Cloudflare configuration remain the public perimeter. Keep
the application loopback-only, trust forwarded identity only from the local proxy
and retain container-socket denials. Cloudflare, Nginx and browser-supplied headers
do not replace application authorization. No new external data vendor is added.

Reference guidance: [Express production security](https://expressjs.com/en/advanced/best-practice-security/),
[Socket.IO middleware](https://socket.io/docs/v4/middlewares/),
[Socket.IO server options](https://socket.io/docs/v4/server-options/).

This document records the baseline and intended controls. Completed fixes and
verification evidence belong in the release record; it is not a claim that the
application has no remaining vulnerabilities.

## Layer release controls

Layer structure mutations require owner role, session/Origin/CSRF checks,
validated IDs and expected revisions. Pixel and history authorization is checked
against the actual stored layer, including hidden/locked/deleted targets. Undo
versions belong to a layer; full replacement advances an undo epoch. Malformed
saved layer JSON produces a recoverable error without accepting overwrites.
Public viewing includes hidden layers; this is explained next to the controls
and in the privacy page. Visibility never grants/revokes room access.

Capacity is bounded by both layer count and total pixels, body/file size, retained
operations, snapshots and structural request IDs. Global draw/history work and
room structure limits also cover expensive recomposition. Gallery SQL reads only
metadata. Slow socket receivers are pruned on full-state refresh as well as paint.
Deployment verifies old fields while stopped and refuses incompatible schemas.

## Animation release controls

Schema 3 scopes paint, conditional history and deletion by frame/layer IDs.
Frames have independently validated stacks, unique frame IDs, 40–2000 ms timing,
a maximum of 16 frames and the same 65,536 total layer-pixel budget. Legacy
clients cannot flatten multi-frame projects through obsolete paint/import/restore
requests. Structural changes retain owner checks, revisions, bounded idempotency
and full-animation recovery checkpoints. Global work limits conservatively charge
all frame stacks before allocation; PNG sheets have output dimension/pixel limits.
Onion skin is display-only, and playback requires a user action.

Stopped-service verification may create SQLite sidecars as root. The deploy helper
returns database/WAL/SHM/journal ownership and mode to the application account before
migration and startup, using O_NOFOLLOW and regular-file checks. Regression checks
reject a synthetic sidecar symlink without changing its target. Encrypted recovery
fixtures preserve schema 3, frame timings and hidden layer pixels.

## Template and device-project release controls

The main new risks are accidental overwrite across tabs, quota/corrupt local data
and unwanted publication through metadata. Template IDs, palettes and scale values
are chosen from explicit allowlists before rendering. All 96 variants pass client
and independent server project validators; previews use Canvas and no remote assets
or injected HTML. Shared links open a customization step and carry no user artwork.

Device storage has eight-slot, 3 MB combined and 1 MB per-project bounds. Prior
local work is archived/verified before replacement. Expected state checks reject
stale tabs, and library operations use browser locks when available; older browsers
retain synchronous checks. Corrupt storage fails closed, quota/final-write failures
retain the prior canvas, and explicit removal is confirmed in the UI. Autosave
conflicts and storage errors are visible; export provides a recovery path. Tests
cover these cases, including lock release after failure and native two-tab flows.

This data stays in the browser profile and can be read by anyone using it. It is
outside VPS/Drive backups; the UI and privacy page explain deletion/storage limits.
No new vendors, server-side data stores, credentials or public mutation endpoints
are added. Metadata comes from fixed public copy, excludes arbitrary parameters
and identities, and is synchronized across direct/client navigation. Device,
account/workspace and unknown routes are noindex/nofollow. Existing CSP, HTTP
limits, session authorization and production isolation remain in force.

The incident/recovery path remains SECURITY.md/OPERATIONS.md: preserve evidence,
revoke server sessions for compromise, use files/device copies/checkpoints for
artwork recovery and verified offsite snapshots for server recovery. No monetary
loss estimate or new compliance certification is asserted. Readiness/offsite
failures are detected by existing timers/journal; there is no new external alert
channel. No new vendor or contractual data-sharing boundary is introduced.
