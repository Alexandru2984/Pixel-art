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
  baseLayer,
  changeLayers,
  composite,
  compositeDraft,
  layerLimit,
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

test("layer composition reveals lower pixels when an upper layer is erased or hidden", () => {
  const bottom = baseLayer(Array(256).fill(null));
  bottom.state[0] = "#ff0000";
  const top = {
    ...baseLayer(Array(256).fill(null)),
    id: "11111111-1111-4111-8111-111111111111",
    name: "Top",
  };
  top.state[0] = "#0000ff";
  A.equal(composite([bottom, top], 256)[0], "#0000ff");
  A.equal(composite([bottom, { ...top, visible: false }], 256)[0], "#ff0000");
  top.state[0] = null;
  A.equal(composite([bottom, top], 256)[0], "#ff0000");
  A.equal(
    composite(
      [
        { ...bottom, visible: false },
        { ...top, visible: false },
      ],
      256,
    )[0],
    null,
  );
});

test("sparse drawing previews match full layer composition without changing source pixels", () => {
  const layers = [
    { ...baseLayer(Array(256).fill("#aa0000")), id: "bottom" },
    { ...baseLayer(Array(256).fill(null)), id: "middle" },
    { ...baseLayer(Array(256).fill("#00aa00")), id: "hidden", visible: false },
    { ...baseLayer(Array(256).fill(null)), id: "top" },
  ];
  layers[1].state[0] = "#00ff00";
  layers[3].state[0] = "#0000ff";
  layers[0].state[3] = null;
  layers[3].state[3] = "#0000ff";
  const base = composite(layers, 256);
  const original = JSON.stringify(layers);
  const draft = new Map([
    [0, null],
    [1, "#abcdef"],
    [3, null],
    [255, "#123456"],
  ]);
  for (const active of layers) {
    const changed = layers.map((layer) =>
      layer.id === active.id
        ? {
            ...layer,
            state: layer.state.map((color, i) =>
              draft.has(i) ? draft.get(i) : color,
            ),
          }
        : layer,
    );
    A.deepEqual(
      compositeDraft(layers, base, active.id, draft),
      composite(changed, 256),
    );
  }
  A.equal(compositeDraft(layers, base, "top", new Map()), base);
  A.equal(JSON.stringify(layers), original);
  A.deepEqual(base, composite(layers, 256));
});

test("layer duplication is independent, ordering is stable and capacity is bounded", () => {
  const source = baseLayer(Array(256).fill(null));
  source.state[0] = "#ff0000";
  const original = JSON.stringify(source);
  const copied = changeLayers(
    [source],
    { action: "duplicate", layerId: "base" },
    16,
    16,
  );
  copied.layers[1].state[0] = "#0000ff";
  A.equal(JSON.stringify(source), original);
  A.equal(copied.layers[0].state[0], "#ff0000");
  const moved = changeLayers(
    copied.layers,
    { action: "move", layerId: copied.focusLayerId, direction: -1 },
    16,
    16,
  );
  A.equal(composite(moved.layers, 256)[0], "#ff0000");
  A.equal(layerLimit(128, 128), 4);
  A.equal(layerLimit(64, 64), 8);
  A.throws(() =>
    changeLayers([source], { action: "delete", layerId: "base" }, 16, 16),
  );
  A.throws(() =>
    changeLayers(
      [source],
      { action: "rename", layerId: "base", name: "bad\nname" },
      16,
      16,
    ),
  );
});

test("v1 and v2 projects normalize safely and preserve hidden layers without histories", () => {
  const state = Array(256).fill(null);
  state[0] = "#ff0000";
  const first = parseProject({
    format: "pixel-art-v1",
    name: "Old art",
    width: 16,
    height: 16,
    state,
  });
  A.equal(first.format, "pixel-art-v3");
  A.equal(first.layers[0].id, "base");
  const hidden = {
    ...baseLayer(Array(256).fill("#00ff00")),
    id: "11111111-1111-4111-8111-111111111111",
    visible: false,
    locked: true,
  };
  const file = {
    ...first,
    format: "pixel-art-v2",
    layers: [...first.layers, hidden],
  };
  delete file.frames;
  A.deepEqual(
    parseProject(JSON.parse(JSON.stringify(file))).layers,
    file.layers,
  );
  for (const layers of [
    [],
    [first.layers[0], first.layers[0]],
    [{ ...hidden, id: "__proto__" }],
    [{ ...hidden, locked: "false" }],
  ])
    A.throws(() => parseProject({ ...file, layers }));
  A.throws(() => parseProject({ ...file, state: Array(256).fill(null) }));
  A.equal(
    "versions" in
      parseProject({
        ...file,
        layers: [{ ...first.layers[0], versions: [999] }],
      }).layers[0],
    false,
  );
});

test("the largest permitted layer project fits the file and request budget", () => {
  const layers = Array.from({ length: 8 }, (_, i) => ({
    id:
      i === 0
        ? "base"
        : `11111111-1111-4111-8111-${String(i).padStart(12, "0")}`,
    name: "Layer " + i,
    visible: true,
    locked: false,
    state: Array(128 * 64).fill("#abcdef"),
  }));
  const project = {
    format: "pixel-art-v2",
    name: "Large",
    width: 128,
    height: 64,
    state: composite(layers, 128 * 64),
    layers,
  };
  A.equal(parseProject(project).layers.length, 8);
  A.ok(Buffer.byteLength(JSON.stringify(project)) < 1000000);
  A.throws(() =>
    parseProject({
      ...project,
      layers: [
        ...layers,
        { ...layers[0], id: "22222222-2222-4222-8222-222222222222" },
      ],
    }),
  );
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
