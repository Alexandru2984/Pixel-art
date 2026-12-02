# Pixel Art Studio 2.3

A complete browser workspace for collaborative pixel art, hosted at
**https://pixelart.micutu.com**. React/TypeScript, Canvas 2D, Express, Socket.IO and
SQLite. Node 24 is required. No paid API or external image service is needed.

## Create

- Try an anonymous local canvas immediately, with browser-local draft recovery.
- Start from 12 editable templates: worlds, sprites, patterns and four-frame
  animations. Customize four palettes/two sizes, filter/favorite and share starters.
- Follow a daily creative prompt, rotating at midnight UTC.
- Keep eight device projects (3 MB total): save, rename, duplicate, download,
  reopen and remove copies. Opening a starter archives the prior local canvas;
  stale tabs stop autosaving over newer work. See [the library contract](docs/TEMPLATES.md).
- Pencil/eraser with continuous strokes and five sizes; fill, eyedropper, line,
  outlined/filled rectangle and ellipse, horizontal/vertical mirror drawing.
- Marquee selections, move, flip, 90-degree rotation, select-all and deletion.
- Separate backgrounds, sketches and details with up to eight layers: duplicate,
  rename, reorder, hide and lock. Each animation frame has its own layer stack.
- Animate with up to 16 frames: blank/duplicate, duration settings, reorder,
  manual looping preview and previous-frame onion skin. The timeline works on phones.
- Mouse, touch and stylus input; two-finger pinch, zoom, fit and pan; pixel grid.
- Four palettes, custom/recent colors, keyboard shortcuts and light/dark themes.
- Import PNG or a validated v1/v2/v3 editable project; export the visible canvas or
  active layer as transparent PNG at 1–16×
  or a credential-free `.pixel.json` animation project. Export a bounded PNG sprite
  sheet (1–8×) and its matching coordinates/timing map. Canvas sizes: 16–128 per dimension.

## Together

- Public gallery with search, pagination, sorting and browser-local favorites.
- Own/shared room collections, descriptions, public/private visibility and private remix copies. Save a local project as a private room from the editor.
- Owner-managed editor/viewer invitations, seven-day expiry, revocation and members.
- Open public collaboration or invited editors only; owner-controlled drawing lock.
- Live presence, cursors and bounded ephemeral chat with server-verified names.
- Durable, ordered operations broadcast to every participant, including the sender.
  Undo/redo preserve newer contributions; stale conditional pixels are skipped.
- Room owners manage layer structure; editors paint visible, unlocked layers.
  Hidden layers remain accessible to people who can view the room. Private room
  access is the privacy boundary. Editable exports and remixes preserve all layers.
- Named recovery checkpoints (up to eight per room), reload/reconnect recovery and
  explicit connection/saving feedback. Editing pauses while disconnected.
- Automatic recovery checkpoints precede layer deletion, project replacement and
  full checkpoint restore. Frame deletion also checkpoints the full animation. Restoring a project clears pixel undo histories safely.

## Security and operations

The [baseline review](docs/SECURITY.md), [delivery plan](docs/PLAN.md),
[operations guide](docs/OPERATIONS.md) and [release evidence](docs/RELEASE.md)
record the work and its limits.

Random expiring sessions replace legacy JWTs. Production cookies are HttpOnly,
Secure and SameSite; writes check Origin and CSRF. Socket identity and room roles
are checked server-side, including after revocation. Payloads, colors, coordinates,
password work, HTTP/socket rates, memberships, rooms, history and participants have
bounds. SQLite commits before acknowledgement. Private responses prohibit caching.

Production uses a dedicated account, private Unix socket, root-owned immutable
releases, a project-private Node 24.23.0 runtime, AppArmor and systemd resource
limits. Daily consistent local backups retain 14 snapshots. The configured rclone
crypt remote stores up to 30 active recovery points in Google Drive; each upload
is checked and the latest database is downloaded for a disposable restore drill.
Offsite retries run every six hours and freshness is checked hourly. Readiness is
checked every five minutes; notifications remain local to systemd/journal.

Accounts use a username and password without email recovery. Change password and
sign out on every device from the account menu. Existing accounts and artwork are
preserved; old bearer tokens are invalidated, so sign in again after the upgrade.
Public/private access is explained at `/privacy`.

## Local development

Use Node 24.23.0 or a newer patched Node 24 release. Keep local data and ports
separate from production:

```sh
npm --prefix backend ci --ignore-scripts
npm --prefix frontend ci --ignore-scripts
npm --prefix frontend run build -- --outDir ../.preview-dist --emptyOutDir
pixel_dev_dir=$(mktemp -d)
PUBLIC_ORIGIN=http://127.0.0.1:19041 PORT=19041 \
  DATABASE_PATH="$pixel_dev_dir/development.sqlite" \
  FRONTEND_PATH="$PWD/.preview-dist" node backend/server.js
```

Open `http://127.0.0.1:19041`. HTTP development uses a separate non-Secure cookie
name. Production refuses an HTTP public origin. `SOCKET_PATH` selects Unix-socket
serving instead of loopback TCP. Never point a local test server at production data.

## Verification

```sh
npm --prefix backend test
npm --prefix frontend test
npm --prefix frontend run lint
npm --prefix frontend run format:check
python3 -B ops/test_operations.py
python3 -B ops/test_offsite.py
npm --prefix frontend run build -- --outDir ../.preview-dist --emptyOutDir
# First-time browser installation only:
(cd frontend && npx playwright install chromium)
npm --prefix frontend run test:e2e
npm --prefix backend audit
npm --prefix frontend audit
```

Browser checks start a separate loopback service with a temporary database and
synthetic accounts. They exercise gallery, drawing, history, import/export,
private access, checkpoints, mobile layouts, two-user collaboration and offline
recovery. CI repeats these checks on pushes/PRs and checks dependencies weekly;
it has no production deploy credentials.

## API and socket contract

HTTP JSON is under `/api`: `session`, `register`, `login`, `logout`, `logout-all`,
`account/password`, `rooms`, `import`, and room-specific `members`, `invites`,
`join`, `snapshots`, `fork`, `layers`, `frames`, `project` and `preview.svg` endpoints. Mutations require the
session's `X-CSRF-Token` and the configured public Origin. Gallery results contain
metadata; authorized room reads contain the visible composite and each layer's
pixels/settings, animation frames/timing, `layersRevision`, `historyEpoch` and
the remaining frame/layer limits. See [the animation contract](docs/ANIMATION.md).

Socket connections use the same cookie and CSRF handshake. `join_room` accepts
`{roomId}`. `paint` accepts `{roomId, frameId, layerId, operationId, pixels:[{i,color,expected?}]}`;
indices are integers and UUID operation IDs make retries idempotent while retained.
`history` accepts `{roomId,frameId,layerId,operationId,target}`. `cursor` and `chat` are bounded.
Every event requires acknowledgement and returns `{ok,...}` or `{ok:false,error}`.
Clients receive `room_state`, `painted`, `presence`, `cursor`, `chat_history`,
`chat_message` and `room_removed`. A reconnect always loads authoritative state.

Retention: up to 200 operations / 2 MiB per room, eight snapshots, 40 owned rooms
per account, 500 rooms per installation, 48 participants per room, 128 socket
clients globally and 12 per source address. These are deliberate single-VPS
budgets. More capacity requires measurement and a reviewed persistence design.
All frames and layers share a 65,536-pixel budget per room; HTTP JSON is limited to 1 MiB and
editable project files to 1 MB. See the [layer contract](docs/LAYERS.md).
