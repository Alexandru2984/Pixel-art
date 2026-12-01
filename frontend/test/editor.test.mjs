import { test } from "node:test";
import A from "node:assert/strict";
import {
  line,
  marks,
  flood,
  moveSelection,
  parseProject,
  transform,
  sampleArt,
} from "../src/editor.ts";
test("continuous lines cover each step in every octant", () => {
  for (const end of [
    { x: 15, y: 4 },
    { x: 4, y: 15 },
    { x: 0, y: 0 },
    { x: 3, y: 12 },
  ]) {
    const points = line({ x: 8, y: 8 }, end);
    A.deepEqual(points.at(-1), end);
    for (let i = 1; i < points.length; i++) {
      A.ok(Math.abs(points[i].x - points[i - 1].x) <= 1);
      A.ok(Math.abs(points[i].y - points[i - 1].y) <= 1);
    }
  }
});
test("brush, shapes and mirrors stay inside the canvas without duplicates", () => {
  for (const tool of ["pencil", "rectangle", "ellipse"])
    for (const filled of [true, false]) {
      const result = marks(
        tool,
        { x: 0, y: 0 },
        { x: 15, y: 15 },
        16,
        16,
        5,
        filled,
        true,
        true,
      );
      A.ok(result.every((i) => i >= 0 && i < 256));
      A.equal(result.length, new Set(result).size);
    }
  A.deepEqual(
    marks(
      "pencil",
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      16,
      16,
      1,
      false,
      true,
      false,
    ),
    [0, 15],
  );
});
test("fill respects barriers and handles the whole canvas", () => {
  const state = Array(256).fill(null);
  for (let y = 0; y < 16; y++) state[y * 16 + 8] = "#ffffff";
  A.equal(flood(state, 16, 16, { x: 0, y: 0 }, "#ff0000").length, 128);
  A.equal(flood(state, 16, 16, { x: 8, y: 0 }, "#ffffff").length, 0);
  A.equal(
    flood(Array(16384).fill(null), 128, 128, { x: 0, y: 0 }, "#abcdef").length,
    16384,
  );
});
test("selection moves use a stable source when ranges overlap", () => {
  const state = Array(256).fill(null);
  state[0] = "#ff0000";
  state[1] = "#0000ff";
  const result = moveSelection(state, 16, 16, { x: 0, y: 0, w: 2, h: 1 }, 1, 0);
  const next = state.slice();
  for (const p of result) next[p.i] = p.color;
  A.equal(next[0], null);
  A.equal(next[1], "#ff0000");
  A.equal(next[2], "#0000ff");
});
test("flip is reversible and projects reject invalid colors/dimensions", () => {
  const state = sampleArt(16, 16),
    next = state.slice();
  for (const p of transform(state, 16, { x: 0, y: 0, w: 16, h: 16 }, "flipX"))
    next[p.i] = p.color;
  for (const p of transform(next, 16, { x: 0, y: 0, w: 16, h: 16 }, "flipX"))
    next[p.i] = p.color;
  A.deepEqual(next, state);
  A.equal(
    parseProject({
      format: "pixel-art-v1",
      width: 16,
      height: 16,
      state,
      name: "demo",
    }).state.length,
    256,
  );
  for (const p of [
    { width: 1, height: 16, state },
    { width: 16, height: 16, state: ["url(evil)"] },
    { width: 16.5, height: 16, state },
  ])
    A.throws(() => parseProject({ format: "pixel-art-v1", ...p }));
});

test("rectangular selections rotate ninety degrees without rescaling", () => {
  const state = Array(256).fill(null);
  state[0] = "#ff0000";
  state[1] = "#0000ff";
  const next = state.slice();
  for (const p of transform(state, 16, { x: 0, y: 0, w: 2, h: 1 }, "rotate"))
    next[p.i] = p.color;
  A.equal(next[0], "#ff0000");
  A.equal(next[16], "#0000ff");
  A.equal(next[1], null);
});
