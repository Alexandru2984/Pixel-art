import { test } from "node:test";
import A from "node:assert/strict";
import {
  baseFrame,
  baseLayer,
  changeFrames,
  parseProject,
  projectFile,
  sheetLayout,
  availableLayerLimit,
  animationFrameAt,
} from "../src/editor.ts";
const first = () => baseFrame([baseLayer(Array(256).fill(null))]);
test("animation timing selects frames at exact boundaries and wraps after each loop", () => {
  const a = { ...first(), duration: 100 };
  const b = { ...first(), id: "second", duration: 300 };
  const c = { ...first(), id: "third", duration: 40 };
  const frames = [a, b, c];
  for (const [elapsed, expected] of [
    [0, a],
    [99, a],
    [100, b],
    [399, b],
    [400, c],
    [439, c],
    [440, a],
    [540, b],
    [880, a],
  ])
    A.equal(animationFrameAt(frames, elapsed), expected);
  A.equal(animationFrameAt([a], 5000), a);
});
test("frames duplicate independent stacks, preserve durations and keep a final frame", () => {
  const source = first();
  source.layers[0].state[0] = "#ff0000";
  const copied = changeFrames(
    [source],
    { action: "duplicate", frameId: "base" },
    16,
    16,
  );
  copied.frames[1].layers[0].state[0] = "#0000ff";
  A.equal(source.layers[0].state[0], "#ff0000");
  A.equal(copied.frames[0].layers[0].state[0], "#ff0000");
  const settings = changeFrames(
    copied.frames,
    {
      action: "settings",
      frameId: copied.focusFrameId,
      name: "Blink",
      duration: 250,
    },
    16,
    16,
  );
  const moved = changeFrames(
    settings.frames,
    { action: "move", frameId: copied.focusFrameId, direction: -1 },
    16,
    16,
  );
  A.equal(moved.frames[0].name, "Blink");
  A.equal(moved.frames[0].duration, 250);
  A.throws(() =>
    changeFrames([source], { action: "delete", frameId: "base" }, 16, 16),
  );
  A.throws(() =>
    changeFrames(
      [source],
      { action: "settings", frameId: "base", name: "Bad", duration: 0 },
      16,
      16,
    ),
  );
  A.throws(() =>
    changeFrames(
      copied.frames,
      { action: "move", frameId: "base", direction: "__proto__" },
      16,
      16,
    ),
  );
});
test("editable v3 exports preserve every frame and hidden layer without alias duplication", () => {
  const frames = changeFrames(
    [first()],
    { action: "duplicate", frameId: "base" },
    16,
    16,
  ).frames;
  frames[1].duration = 320;
  frames[1].layers[0].visible = false;
  frames[1].layers[0].locked = true;
  frames[1].layers[0].state[0] = "#abcdef";
  const file = projectFile({
    name: "Blink",
    width: 16,
    height: 16,
    state: Array(256).fill(null),
    frames,
  });
  A.equal(file.layers, undefined);
  const normalized = parseProject(JSON.parse(JSON.stringify(file)));
  A.deepEqual(normalized.frames, frames);
  A.deepEqual(projectFile(normalized), file);
  for (const bad of [
    [],
    [frames[0], frames[0]],
    [{ ...frames[0], duration: 39 }],
    [{ ...frames[0], id: "__proto__" }],
  ])
    A.throws(() => parseProject({ ...file, frames: bad }));
});
test("animation and per-frame layer capacities share one bounded pixel allocation", () => {
  const frame = baseFrame([baseLayer(Array(16384).fill("#abcdef"))]);
  let frames = [frame];
  for (let i = 0; i < 3; i++)
    frames = changeFrames(
      frames,
      { action: "duplicate", frameId: "base" },
      128,
      128,
    ).frames;
  A.equal(availableLayerLimit(frames, frames[0], 128, 128), 1);
  A.throws(() =>
    changeFrames(frames, { action: "add", frameId: "base" }, 128, 128),
  );
  const file = projectFile({
    name: "Full",
    width: 128,
    height: 128,
    state: frame.layers[0].state,
    frames,
  });
  A.ok(Buffer.byteLength(JSON.stringify(file)) < 1000000);
  A.equal(parseProject(file).frames.length, 4);
  A.throws(() =>
    parseProject({
      ...file,
      frames: [
        ...frames,
        { ...frame, id: "11111111-1111-4111-8111-111111111111" },
      ],
    }),
  );
});
test("sprite sheet map uses scaled tile coordinates, durations and bounded image allocation", () => {
  let frames = [first()];
  for (let i = 0; i < 4; i++)
    frames = changeFrames(
      frames,
      { action: "add", frameId: "base" },
      16,
      16,
    ).frames;
  frames[4].duration = 600;
  const map = sheetLayout(frames, 16, 32, 3, 2);
  A.equal(map.width, 96);
  A.equal(map.height, 128);
  A.deepEqual(
    [
      map.frames[4].x,
      map.frames[4].y,
      map.frames[4].width,
      map.frames[4].height,
      map.frames[4].duration,
    ],
    [32, 64, 32, 64, 600],
  );
  for (const [columns, scale] of [
    [0, 1],
    [6, 1],
    [2, 9],
    [1.5, 1],
  ])
    A.throws(() => sheetLayout(frames, 16, 16, columns, scale));
  A.throws(() => sheetLayout(Array(16).fill(frames[0]), 128, 128, 16, 8));
  A.throws(() => sheetLayout([], 16, 16, 1, 1));
});
