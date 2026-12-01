# Pixel Art Studio delivery plan

## Product goal

A reliable collaborative pixel editor: immediate anonymous local demo, public
gallery, safe accounts, owner-managed rooms, good phone/tablet controls and
recoverable artwork. Keep React/TypeScript, Express, Socket.IO and SQLite. No
paid services or new hosting provider is required.

## Delivery stages

1. **Baseline and threat model.** Preserve existing VPS changes, document attack
   paths and isolate all verification from production data.
2. **Secure backend.** Replace forgeable perpetual JWTs with revocable server
   sessions; protect cookies, origins and CSRF; validate every socket packet;
   enforce room access, bounded resources, atomic persistence and recovery.
3. **Drawing engine.** Shared deterministic tools for continuous brush strokes,
   eraser, fill, line, rectangle, ellipse, selection/move, mirror drawing and
   version-aware collaborative undo/redo. Test geometry and conflicting edits.
4. **Finished interface.** Responsive studio, touch/stylus and keyboard controls,
   palettes, zoom/pan/fit, PNG/project import/export, local demo/draft, gallery
   search/filter/sort, room settings, invitations, presence and bounded chat.
5. **Operational release.** Isolated multi-client/browser tests, mobile checks,
   migration on a database copy, consistent backup, restricted runtime, health
   checks, graceful shutdown, documented rollback and verified public rollout.
6. **SEO and CI last.** Public metadata/robots/sitemap, no indexing of private
   workspaces, accessible landing copy, reproducible CI, dependency checks and
   final source push. Commit each verified stage using the existing owner's
   identity; no assistant attribution or coauthor trailers.

## Acceptance criteria

- Anonymous visitors cannot modify persisted rooms; private room identifiers
  reveal no contents. Owner actions and invite roles are enforced server-side.
- Authentication cannot be forged with the old source key; expired/revoked
  sessions stop HTTP and socket writes. Log out disconnects authenticated sockets.
- Malformed/fractional coordinates, large batches, flood and prototype keys
  cannot crash the server or cause unbounded allocation.
- An acknowledged drawing is durable. A reconnect receives authoritative state;
  undo does not erase a later contribution by someone else.
- The editor works at 320px, in landscape and with touch; controls have names,
  focus states and meaningful pending/error/reconnect feedback.
- Backend tests use temporary databases and spare loopback ports. Browser tests
  use synthetic users/art. Existing artwork is never a test fixture.
- Existing uncommitted loopback binding and analytics are preserved. No unrelated
  service, Cloudflare route, repository or project is changed.

## Later product opportunities

The offsite follow-up uses the configured encrypted Google Drive remote, verifies
each uploaded recovery point with a downloaded restore rehearsal and checks
freshness independently of application readiness. Local and remote retention are
separate; network failure cannot prune recovery points.

Animation frames/onion skin, layer collaboration, moderated community challenges,
sprite-sheet export and a public template library are separate future projects.
They need format, moderation and resource-budget design before being promised.
