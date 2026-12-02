# Templates and device projects (Studio 2.3)

## Curated starting points

`/templates` contains twelve code-native pixel art projects: three worlds, three
sprites, three patterns and three four-frame animations. Every project has two
editable layers per frame. Four palettes (Daylight, Twilight, Handheld, Candy)
and two nearest-neighbor canvas sizes provide 96 bounded variants. No external
asset service, account or paid API is needed. Preview animation starts manually
and stops when the tab becomes hidden. Users can edit the supplied artwork.

The library has keyword/category filters and browser-local template favorites.
Shared links contain only a known template ID, palette and scale; they open a
customization preview and never replace a draft automatically. Unknown IDs fall
back to the library. Downloads use the existing credential-free v3 format.
Every generated variant passes both client and server project validators.

The daily creative prompt rotates through twelve authored prompts at midnight
UTC, using the device clock. It links to a matching starter. This is inspiration,
not a submission system, contest or leaderboard; no moderation queue or new user
content publication is introduced.

## Keeping local work

`/projects` stores up to eight named device copies, with a combined 3 MB UTF-8
serialized limit and a 1 MB per-project limit. Each entry keeps every frame,
duration and layer, including hidden layers. The editor's “Save on this device”
action creates a separate copy of the current project. Copies can be renamed,
duplicated, downloaded, opened and explicitly removed. Saved server rooms and
the active local canvas are separate from these copies.

Opening a template/device copy, importing a project into the demo or starting a
new local canvas archives the previous valid draft before replacement. Identical
copies already in the library are reused. The write order is archive, verify,
replace draft, verify. A full/corrupt library or quota failure keeps the old draft;
a failure at the final write may leave an extra safe copy. The UI offers download
as a fallback. Corrupt local data is never silently cleared or reset.

Library operations use the Web Locks API when available, plus expected serialized
state checks. Older browsers use synchronous checks. Local-editor autosave checks
its last observed draft before writing; if another tab opened a different project,
the old tab stops autosaving and offers keeping its version through device copies
or export. This reduces accidental overwrites; browser storage is not a transactional
server database and has no cross-device synchronization guarantee.

Entries are independently parsed/validated and exports reconstruct an explicit
allowlist of project fields. Sessions, owner information, invitations, operation
history and pixel version counters are excluded. Limits are checked before writes.
Storage event listeners react only to the relevant key, avoiding full library
reparsing on unrelated drawing updates. Lock callbacks return promises so failure
paths release locks consistently in the tested native runtime and browsers.

## Privacy and operations

Device copies are stored in the browser profile's localStorage, not encrypted by
the application. Anyone using that profile can access them. Clearing browser data
removes them, and VPS/Drive backups do not cover local copies. Download editable
files or save private server rooms for a separate recovery path. Privacy copy and
the library explain this. Template/device pages send no analytics events; the
existing initial landing/demo visit policy and DNT/GPC behavior are preserved.

`/templates` has server-rendered public metadata, canonical URL, social tags,
descriptive fallback HTML and a sitemap entry. `/projects`, account/workspace and
unknown pages use noindex/nofollow; route transitions update the same client tags.
Neither page titles nor share tags include arbitrary query values, room IDs or
user artwork. Template rendering uses Canvas, never injected HTML/SVG or remote URLs.

SQLite stays at schema 3. No new server storage, vendors or public mutation endpoints
are introduced. The existing immutable deployment, protected-field verification,
private runtime, backups and offsite restore checks remain in use. Local data
failures are shown in the UI; readiness/offsite detection remains in systemd and
the journal, with no external alert delivery added.

Verification covers all 96 variants, independent copies, UTC boundaries, byte/slot
quotas, damaged/unavailable storage, final-write failure, stale tab actions,
archival/reopen, rename/duplicate/delete/download, shared links, manual preview,
both themes at 320px and direct/client metadata parity. All browser fixtures are
synthetic and production artwork is never used for drawing tests.
