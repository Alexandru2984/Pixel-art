# Animation, timeline and sprite exports

Studio 2.2 adds independent animation frames to the existing collaborative layer
editor. Every project has 1–16 frames; each frame has a stable ID, a name,
40–2000 ms duration and its own bottom-to-top stack of up to eight layers.
Layer IDs can repeat in different frames. A drawing/history target is the room,
frame and layer together. Renaming or reordering frames preserves that history.

## Editing and playback

Use the timeline beneath the canvas to choose a frame. Owners can add blank
frames, duplicate a complete stack, rename frames, adjust duration, move them
earlier/later or delete them. Every frame retains its visibility/lock settings.
Authorized editors can draw on visible, unlocked layers. The first frame supplies
the gallery cover. All frames share one 65,536-layer-pixel allocation: a 128×128
project can hold four single-layer frames, or fewer frames with more layers.
Controls reflect the remaining capacity, and the server independently checks it.

The preview plays only when requested and loops using each frame's duration.
Playback leaves the editable selection unchanged and pauses when the tab becomes
hidden. The onion-skin toggle shows the preceding frame in pink behind transparent
pixels; on the first frame it uses the final frame. This guide changes neither
stored pixels nor exported images. `,` / `.` select the previous/next frame;
Space toggles playback outside text fields, dialogs and native button/link actions.
Mouse/touch controls and the timeline work at 320px.

The studio and template previews choose the frame by elapsed playback time and
repaint when its layer stack changes. Incoming edits to the displayed frame are
rendered during playback. Onion-skin composition is reused until its source
layers or canvas dimensions change. The drawing preview reuses the committed
composite and recomputes layer visibility only at the coordinates in the draft.
See [Canvas preview measurements](benchmarks/canvas-preview.md) for the measured
effect of these changes.

## Editable files and PNG

New `.pixel.json` files use `pixel-art-v3` with `name`, `width`, `height`, `state`
and ordered `frames`. `state` must equal the first frame's visible composite.
Each frame contains `id`, `name`, `duration` and `layers`; each layer contains
`id`, `name`, `visible`, `locked`, `state`. Colors are RGB hex or null. Histories,
pixel version counters, accounts, invitations and sessions are never exported.
Hidden layers are retained and are accessible to every authorized room viewer.

The first frame's layers are not duplicated as a top-level field in files. Room
state packets retain the top-level `layers` for the first frame and omit that
stack in `frames[0]`; clients normalize it locally. Other frames include their
full public stacks. Both forms remain below the existing body/file limits.
Legacy v1/v2 imports become one frame. Owners can replace a same-sized project;
editors can import a flattened single-frame file or PNG into their active layer.
Different-sized projects are imported from the gallery into a new private room.

PNG export offers the current visible frame, active layer or all frames in a sprite
sheet. Sheet columns are selectable and scale is 1–8×. Sheets are limited to 4096
pixels per dimension and 4,194,304 output pixels. Download the matching timing map
separately: `pixel-art-spritesheet-v1` includes output width/height, scale, loop
and each frame's ID, name, x/y, width/height and duration in milliseconds. Coordinates
are output-image pixels. Transparent cells remain transparent. No GIF encoder or
automatic animation playback is introduced.

## Collaboration and recovery

Paint, undo and cursor packets carry `frameId`. Remote paint updates the correct
cached frame even when another frame is selected; cursors appear on their frame.
Conditional undo preserves newer contributions on that same frame/layer. Clients
pin pointer gestures to both IDs and cancel commits after a frame change.
Owners' structure requests use operation UUIDs and the shared `layersRevision`.
The latest 64 structure requests are retained for idempotent retries. Work budgets
charge a conservative bound for all frame stacks before expensive parsing.

Checkpoints and private remixes preserve every frame, duration and layer. A full
checkpoint precedes frame/layer deletion, project replacement and checkpoint
restore. Deletion removes only the target's pixel history; full replacement
clears all operation histories and advances `historyEpoch`. Local frame deletion
has no server checkpoint, so its confirmation recommends an editable export.
Legacy clients must reload before editing multi-frame projects, including full
project replacement/restoration; they cannot silently flatten an animation.

Schema 3 adds nullable animation JSON, frame count and operation frame IDs without
rewriting prior room/account fields. Legacy rooms read as one 125 ms frame.
The immutable release manifest blocks schema downgrades. Deployment verifies old
fields while stopped and restores service ownership of SQLite files/sidecars
without following links. A copied real-data migration, isolated two-account
browser cases and encrypted schema-3 restore checks precede rollout.

Future extensions include GIF/video encoders, per-frame events, custom loop modes,
layer merging and a moderated template library. They are outside this release.
