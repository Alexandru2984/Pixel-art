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

## Layer release acceptance

- Normalize existing canvases and v1 project files to a single Background layer
  without rewriting stored artwork during migration. Export v2 projects with all
  layer pixels, names, order, visibility and locks; PNG uses the visible composite.
- Room owners manage layer structure; collaborators paint visible, unlocked
  layers. Hidden layers are drawing controls, not a separate privacy boundary.
- Preserve per-layer conditional undo, reject stale structural edits and make
  retained structure requests idempotent. Reject legacy writes to layered rooms.
- Limit canvases to eight layers and 65,536 layer pixels in total (four layers on
  128×128 canvases). Bound request size, history and global drawing/structure work.
- Checkpoints and private remixes preserve layers. Automatically checkpoint before
  deleting layers or replacing a project; full restores start a new undo epoch.
- Test local drafts, save/reload, two-client updates, import/export, deleted/locked
  targets, malformed files, 320px controls and consistent PNG composition.
- Prepare a verified backup and schema-aware deployment/rollback guard before
  production rollout. Push after source, browser and live checks are complete.

## Animation release acceptance

- Normalize older canvases/projects to one frame, preserving existing stored
  fields during migration. Use schema 3 and editable project format v3.
- Keep 1–16 frames with independent layer stacks, stable IDs and 40–2000 ms timing.
  Owners manage frames; authorized editors paint unlocked layers in a chosen frame.
- Share the existing 65,536-layer-pixel budget across all frames. Keep HTTP/file
  limits; avoid repeating the first stack in room-state packets.
- Scope operations and conditional undo by frame and layer. Preserve full animation
  checkpoints, private remixes and safe structural retries/revision checks.
- Add a responsive timeline, manual looping preview, previous-frame onion skin,
  frame settings, blank/duplicate/reorder/delete and bounded PNG sprite sheets.
- Export a timing/coordinates map and lossless editable animation; v1/v2 imports
  remain supported. Onion skin is display-only and never exported.
- Verify two-client editing, recovery, preview/timing, PNG pixels, maximum projects,
  mobile controls, copied-data migration and encrypted schema-3 recovery.

## Template and device project acceptance

- Ship twelve curated native pixel-art starters, four palettes and two bounded
  sizes; three starters include four editable animation frames. Validate all 96
  variants independently on the client and server.
- Provide category/search/favorite filters, manual animated preview, shareable
  customization links and a rotating UTC daily prompt. Links never start a
  replacement automatically and accept only known IDs/palettes/sizes.
- Offer eight browser-local copies within 3 MB, with rename/duplicate/download,
  explicit delete and safe open. Preserve the previous local draft before replacing
  it; full, unavailable or corrupt storage never silently clears the prior data.
- Detect stale autosave actions across tabs. Keep private user data in the browser
  until explicitly saving a room; exports contain only known project fields.
- Verify mobile at 320px in both themes, independent frame/layer data, quota/corrupt
  paths, archival/reopen, stale tabs, no browser errors and public/private metadata.
- Keep schema 3 and existing VPS hosting. Run protected-field, backup, live-domain,
  dependency and CI/security checks; push only after rollout verification.

## Later product opportunities

The offsite follow-up uses the configured encrypted Google Drive remote, verifies
each uploaded recovery point with a downloaded restore rehearsal and checks
freshness independently of application readiness. Local and remote retention are
separate; network failure cannot prune recovery points.

GIF/video export, layer merging, moderated community challenges
and community template submissions are separate future projects.
They need format, moderation and resource-budget design before being promised.
