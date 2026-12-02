# Production and recovery

Pixel Art retains its existing domain and Cloudflare Tunnel route. The Tunnel's
catch-all forwards HTTPS to local Nginx. Only this project's vhost is changed.
The origin guard accepts the existing trusted local/Cloudflare proxy networks.
HTML responses have one `Cache-Control: no-cache, no-transform` header. This
prevents incompatible automatic script insertion on this hostname and keeps
`script-src 'self'` strict. Per Cloudflare's documented behavior, JavaScript
Detection results are missing on these HTML responses; zone request protections
and Tunnel routing are not reconfigured. See [JavaScript Detections](https://developers.cloudflare.com/cloudflare-challenges/challenge-types/javascript-detections/)
and [automatic analytics injection](https://developers.cloudflare.com/web-analytics/get-started/).
API no-store and immutable asset policies are passed through independently.

## Runtime boundaries

Use the project-private Node 24.23.0 distribution, not a global Node upgrade:
`/opt/pixel-art/runtime/node-v24.23.0-linux-x64/bin/node`. The official Linux x64
archive SHA-256 is `2fc22187ff0f84142061112bb34fa8e1f5161172f0735b8aa98ba45917fa2369`.
Its download and checksum are from `https://nodejs.org/dist/v24.23.0/`.

Root-owned releases live under `/opt/pixel-art/releases/`; `current` selects a
release. The runtime user `pixelart` has no login shell, no supplementary groups,
no capabilities and no TCP networking. The existing AppArmor container-socket
denials remain active. Systemd bounds memory, CPU, tasks and descriptors.

Nginx reaches `/run/pixel-art/server.sock` through a per-user ACL. Other ordinary
VPS accounts cannot connect directly and forge proxy headers. Database/WAL files
live in the private `/var/lib/pixel-art/` directory, separate from executable code.
In local development the same entry point defaults to loopback TCP.

## Preparing a release

1. Run backend/engine/browser tests, lint, dependency audits and a production
   frontend build. Commit the reviewed source. Do not build over the served assets.
2. `python3 ops/prepare-release.py` builds `.preview-dist`, copies reviewed backend
   files and installs production-only dependencies in `.releases/<commit>/`.
3. `sudo python3 ops/deploy.py <commit>` validates release/database compatibility,
   preserves a consistent backup and migrates while the service is stopped.
   Protected account and room fields are compared before clients can reconnect.
   It publishes immutable files and switches only Pixel Art's service/vhost.
4. Verify readiness, public headers, the anonymous gallery/editor, socket upgrade
   and preserved account/room counts. Production checks must never draw on existing
   artwork or use existing accounts as test fixtures.

The first migration adds tables/columns and keeps old passwords, room IDs and grid
JSON intact. Old bearer tokens are intentionally invalidated; users sign in again.
The legacy server has no shutdown flush: cutover requires no connected clients and
a 31-second quiet interval before stopping it, or a separately designed migration
capture. Do not force a cutover during active drawing.

## Backup and restore

`pixel-art-backup.timer` takes a daily consistent SQLite backup and checks integrity.
Fourteen local snapshots are retained in `/srv/backups/pixelart/snapshots/`.
The initial legacy baseline is preserved separately in the same backup root.
The application cannot read its backups. A shared file lock prevents local
rotation from removing a snapshot while the offsite worker stages its copy.

### Encrypted Google Drive recovery

The existing `gdrive-vps-crypt` remote wraps `gdrive:VPS-Backups-Encrypted`.
Pixel Art exclusively uses `gdrive-vps-crypt:apps/pixel-art/`, with `snapshots/`
and `metadata/latest.json`. Content, filenames and directories are encrypted
before transfer. No plaintext database, credential file or encryption key is
uploaded. Credentials are excluded from Git and from the app runtime.

`sudo python3 -B ops/configure-offsite.py` imports only the existing Drive and
crypt sections into `/var/lib/pixel-art-offsite/rclone.conf`, owned by root with
0600 permissions inside a 0700 directory. The private copy can refresh its OAuth
token without writing to other projects' rclone configuration. Existing keys
are preserved; `--refresh-auth` imports renewed Drive authorization only when
the encryption parameters match. Never print this file or commit it.
The copied OAuth credential retains the source remote's provider permissions;
the project-specific path guards do not change Google's account permissions.

`pixel-art-backup.service` starts `pixel-art-offsite.service` after a successful
local backup. `pixel-art-offsite.timer` also retries every six hours. The worker
stages only the newest completed snapshot and rejects recovery points older
than 36 hours. It performs an immutable copy, `rclone cryptcheck`, a fresh
download, SHA-256 comparison, SQLite integrity/foreign-key checks and a session/
invitation revocation rehearsal on the disposable downloaded database. The live
database is inaccessible to this worker. Local backup rotation never waits for
network operations. Concurrent uploads are prevented by a private lock.
Copy retries compare existing file sizes to tolerate provider timestamp changes;
the mandatory cryptographic check and downloaded SHA-256 comparison still reject
same-size corruption before any retention changes.

Only after those checks pass does retention reduce matching timestamped files to
30 active remote recovery points. Unrecognized files and other project paths are
untouched. Older points move to Google Drive trash, whose retention also applies;
there is no remote `sync`, recursive purge or permanent deletion. A failed copy,
check or restore leaves the previous local success record unchanged and cannot
trigger retention. See [rclone crypt](https://rclone.org/crypt/),
[cryptcheck](https://rclone.org/commands/rclone_cryptcheck/) and
[Drive trash behavior](https://rclone.org/drive/#deleting-files).

The network-enabled worker has no capabilities, read-only system files, a
read-only bind mount of completed snapshots, private temporary storage and
bounded memory/CPU/tasks. It cannot reach the live database, app socket, user
homes or container sockets. Its only writable persistent directory is its
private state, which contains credentials and `last-success.json`.
`pixel-art-offsite-check.timer` checks both the backup and verification age
hourly. Failures are visible in systemd/journal; no external notification service
is configured. A healthy local record proves the last completed check, not
continuous availability of the provider between checks.

After initial setup/deployment, verify the real services:

```sh
sudo systemctl start pixel-art-backup.service
sudo systemctl start pixel-art-offsite.service
sudo systemctl start pixel-art-offsite-check.service
sudo systemctl list-timers 'pixel-art-*'
```

Keep the existing crypt passwords/configuration in a separate secure recovery
location outside this VPS. Losing those keys makes the Drive copies unreadable;
the cloud backups deliberately do not contain their own decryption keys.

To retrieve a recovery point on a trusted machine with the existing crypt
configuration, first list `gdrive-vps-crypt:apps/pixel-art/snapshots`, then download
one exact timestamped filename with `rclone copyto` into a private directory.
Read `metadata/latest.json` for the latest verified filename, SHA-256 and release
commit; recompute the downloaded file's hash before proceeding. The metadata and
database must come through the crypt remote, not the underlying raw Drive path.

To restore: stop Pixel Art; preserve the current database with the backup helper;
restore a chosen snapshot to a **new** file and run `PRAGMA integrity_check` and
`PRAGMA foreign_key_check`. Delete sessions and invitations from the restored copy,
set `pixelart:pixelart` ownership and 0600 permissions, then atomically replace the
stopped database, removing only its stopped WAL/SHM sidecars. Restart and verify
readiness and counts. Never restore only the main file while the service is running.

The seven isolated offsite tests use actual rclone encryption on a temporary local
backend: successful round trip, 30-point retention and path isolation, revoked
restore sessions, timestamp changes, same-size cloud corruption, damaged download,
network failure, plaintext/unsafe config
rejection, stale recovery checks and snapshot/rotation locking. They never use
real cloud credentials or production data:
`python3 -B ops/test_offsite.py` (requires rclone).

## Rollback and incidents

Preserve the current database before every rollback. Studio 2.2 uses schema 3;
Studio 2.1/schema 2 and Studio 2.0/schema 1 cannot operate animation projects safely.
The deploy helper rejects older schemas before stopping a live service, and also
refuses incompatible automatic rollback after migration. Keep the service stopped
for repair if no compatible previous release exists. Select a reviewed compatible
release using the `current` symlink, then restart. Stopped-service checks can create root-owned SQLite WAL sidecars;
the deploy helper returns the database and sidecars to the app account using
file descriptors with no symlink following before migration and startup.
Do not roll back to the unauthenticated legacy server
on the public domain. If the first upgrade fails, keep Pixel Art stopped and repair
or restore in maintenance; unrelated projects continue serving normally.

For account/session compromise: restrict this vhost, revoke sessions and invitations,
preserve private evidence and follow [SECURITY.md](SECURITY.md). For artwork recovery,
prefer owner-created checkpoints or an exported project before a database-wide
restore. Session revocation and restart recovery are rehearsed on synthetic data.

## Monitoring

`/api/health` checks database access and identifies the application version.
`pixel-art-health.timer` exercises readiness through the same socket permissions as
Nginx every five minutes. Failures are visible in systemd/journal; no email or chat
notifications are configured. The VPS operator owns response. Review HTTP 429s,
socket rejections, database errors and restarts. Do not log request bodies, passwords,
cookies, CSRF values, invite fragments, chat contents or artwork.
