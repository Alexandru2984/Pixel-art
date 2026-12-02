# Collaborative layers, project format and recovery

Each animation frame has a bottom-to-top stack of independent RGB/transparent pixel arrays.
The visible image takes the topmost non-transparent pixel from visible layers.
PNG can export that image or the selected layer. A layer's visibility is a drawing
setting: every authorized viewer can inspect/export hidden layers. Private-room
roles continue to enforce access to the whole project.

Owners add, duplicate, rename, reorder, show/hide, lock and delete layers. Editors
paint visible, unlocked layers; a locked layer must be explicitly unlocked even
by its owner. Local demos expose the same controls without saving server data.
The editor supports mouse/touch, and its layer panel works at 320px.

## Persistence and history

Existing room rows retain their original image bytes during migration and read as
one Background layer in its first frame. SQLite schema 2 introduced room layer JSON, structural revision,
history epoch, layer-scoped operation records and bounded idempotency records.
The cached visible image is updated atomically with every accepted mutation.
Per-pixel version numbers belong to a frame and layer: undo on one layer cannot affect a
different layer or overwrite a later collaborator's paint on that same layer.

Owner structure requests require an operation UUID and the latest structural
revision. Retries are idempotent while retained; changing a packet while reusing
its ID is rejected. Reordering or renaming preserves paint histories. Deletion
removes that layer's history and creates a full checkpoint first. Full project
replacement/restoration creates a recovery checkpoint and advances the history
epoch; all participants then discard obsolete undo stacks. Corrupt stored layer
data fails closed instead of being silently flattened or overwritten.

## File/API contract

`pixel-art-v1` files remain supported and normalize to Background. The supported `pixel-art-v2` layer format uses `name`, `width`, `height`, the visible `state` array
and ordered `layers`. Each layer contains a stable `id`, `name`, boolean `visible`
and `locked`, and a full `state` array. Internal pixel versions, account identity,
sessions, invitations and operation history are excluded. New exports now use
`pixel-art-v3` with animation frames; see [ANIMATION.md](ANIMATION.md). The supplied composite
must match the layer stack. IDs, names, flags, colors, array lengths and budgets
are checked independently on both client and server.

PNG imports replace pixels in the active editable layer. Owners can import a full
project into a same-sized room after confirmation; a pre-import checkpoint is
automatic. Different-sized projects open from the gallery as new rooms. Editors
cannot replace a room's structure. Private remixes retain every layer.

Limits: eight layers per frame, 65,536 total layer pixels across all frames, dimensions 16–128 each, 1 MB
editable files and 1 MiB HTTP bodies. Thus a 128×128 canvas supports four layers;
128×64 supports eight. Structural requests and drawing/history work have additional
source/room/global budgets. Snapshot retention stays at eight, operation history
at 200 / 2 MiB per room, and structure idempotency at 64 records per room.

## Upgrade and verification

The release manifest obtains its schema version from the storage module. Deploy
checks compatibility before stopping the service, migrates while stopped, then
checks protected account/room fields before clients can reconnect. Older releases
are refused once their supported schema is exceeded; automatic rollback also checks compatibility.
Legacy clients can continue a single Background layer but must reload before
writing a layered project. A consistent backup and a migration rehearsal precede
the public cutover. Studio 2.2 uses schema 3; encrypted offsite recovery covers layer and animation JSON.

Coverage includes isolated backend authorization/concurrency/capacity cases,
deterministic composition/import checks, two real browser accounts, full-layer
checkpoint recovery, PNG pixel comparisons, local draft reload and 320px controls.
Production verification uses the local demo and anonymous room reads; production
accounts/artwork are never used as drawing fixtures.

Opacity/blending and merging layers are future work.
