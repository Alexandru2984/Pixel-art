"use strict";
const { randomUUID } = require("node:crypto");
const S = require("./security");
const L = require("./layers");
const MAX_FRAMES = 16;
const DEFAULT_DURATION = 125;
const cells = (frames, width, height) =>
  frames.reduce((n, f) => n + f.layers.length * width * height, 0);
// Charge a conservative bound before parsing/copying stored frame stacks.
const work = (room) =>
  Math.min(
    L.MAX_LAYER_PIXELS,
    room.width *
      room.height *
      L.layerLimit(room.width, room.height) *
      (room.frames_count || 1),
  );
function name(value) {
  const result = S.text(value, 32, 1);
  S.assert(
    !Array.from(result).some(
      (c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127,
    ),
    "Invalid frame name",
  );
  return result;
}
function validate(frames, width, height, internal = false) {
  S.assert(
    Array.isArray(frames) && frames.length > 0 && frames.length <= MAX_FRAMES,
    "Keep 1–16 animation frames",
  );
  const seen = new Set();
  // Check allocation budgets before copying any pixel arrays.
  S.assert(
    frames.every((f) => f && Array.isArray(f.layers)) &&
      cells(frames, width, height) <= L.MAX_LAYER_PIXELS,
    "Animation pixel budget reached",
  );
  return frames.map((raw) => {
    const f = S.object(raw),
      id = L.layerId(f.id);
    S.assert(!seen.has(id), "Duplicate frame identifier");
    seen.add(id);
    return {
      id,
      name: name(f.name),
      duration: S.integer(f.duration, 40, 2000),
      layers: L.validate(f.layers, width, height, internal),
    };
  });
}
function read(room) {
  try {
    if (room.animation_json === null || room.animation_json === undefined) {
      S.assert(room.frames_count === undefined || room.frames_count === 1);
      return [
        {
          id: "base",
          name: "Frame 1",
          duration: DEFAULT_DURATION,
          layers: L.read(room),
        },
      ];
    }
    const frames = validate(
      JSON.parse(room.animation_json),
      room.width,
      room.height,
      true,
    );
    S.assert(
      room.frames_count === undefined || room.frames_count === frames.length,
    );
    return frames;
  } catch {
    throw new S.Problem(
      503,
      "Saved animation is unavailable. Contact the server operator before editing.",
    );
  }
}
const publicFrames = (frames) =>
  frames.map((f) => ({
    id: f.id,
    name: f.name,
    duration: f.duration,
    layers: L.publicLayers(f.layers),
  }));
function wire(frames) {
  // The first stack already appears in the legacy top-level layers field.
  return frames.map((f, index) =>
    index === 0
      ? { id: f.id, name: f.name, duration: f.duration }
      : {
          id: f.id,
          name: f.name,
          duration: f.duration,
          layers: L.publicLayers(f.layers),
        },
  );
}
function project(input) {
  const b = S.object(input);
  if (b.format !== "pixel-art-v3") {
    const p = L.project(b);
    return {
      ...p,
      frames: [
        {
          id: "base",
          name: "Frame 1",
          duration: DEFAULT_DURATION,
          layers: p.layers,
        },
      ],
    };
  }
  const width = S.integer(b.width, 16, 128),
    height = S.integer(b.height, 16, 128),
    frames = validate(b.frames, width, height);
  S.assert(
    Array.isArray(b.state) && b.state.length === width * height,
    "Invalid poster pixels",
  );
  const state = Array.from(b.state, S.color),
    flat = L.composite(frames[0].layers, state.length);
  S.assert(
    flat.every((c, i) => c === state[i]),
    "Project poster does not match the first frame",
  );
  return { width, height, state: flat, layers: frames[0].layers, frames };
}
function selected(frames, frameId) {
  S.assert(
    frameId !== undefined || (frames.length === 1 && frames[0].id === "base"),
    "Refresh this page to edit an animation.",
    409,
  );
  const frame = frames.find((f) => f.id === L.layerId(frameId ?? "base"));
  S.assert(frame, "Frame not found", 404);
  return frame;
}
function layerLimit(frames, frame, width, height) {
  return Math.min(
    L.layerLimit(width, height),
    frame.layers.length +
      Math.floor(
        (L.MAX_LAYER_PIXELS - cells(frames, width, height)) / (width * height),
      ),
  );
}
function change(frames, packet, width, height) {
  const next = validate(frames, width, height, true);
  const index = next.findIndex((f) => f.id === L.layerId(packet.frameId));
  S.assert(index >= 0, "Frame not found", 404);
  const frame = next[index];
  let focusFrameId = frame.id;
  if (packet.action === "add" || packet.action === "duplicate") {
    S.assert(next.length < MAX_FRAMES, "Animation frame limit reached", 409);
    const layers =
      packet.action === "duplicate"
        ? L.validate(L.publicLayers(frame.layers), width, height)
        : L.project({
            format: "pixel-art-v1",
            width,
            height,
            state: Array(width * height).fill(null),
          }).layers;
    S.assert(
      cells(next, width, height) + layers.length * width * height <=
        L.MAX_LAYER_PIXELS,
      "Animation pixel budget reached",
      409,
    );
    const created = {
      id: randomUUID(),
      name: "Frame " + (next.length + 1),
      duration: frame.duration,
      layers,
    };
    next.splice(index + 1, 0, created);
    focusFrameId = created.id;
  } else if (packet.action === "settings") {
    frame.name = name(packet.name);
    frame.duration = S.integer(packet.duration, 40, 2000);
  } else if (packet.action === "move") {
    S.assert(
      packet.direction === 1 || packet.direction === -1,
      "Invalid frame direction",
    );
    const destination = packet.direction === 1 ? index + 1 : index - 1;
    S.assert(
      destination >= 0 && destination < next.length,
      "Frame is already at the edge",
      409,
    );
    [next[index], next[destination]] = [next[destination], next[index]];
  } else if (packet.action === "delete") {
    S.assert(next.length > 1, "Keep at least one frame", 409);
    next.splice(index, 1);
    focusFrameId = next[Math.min(index, next.length - 1)].id;
  } else S.assert(false, "Unknown frame action");
  return { frames: next, focusFrameId };
}
module.exports = {
  MAX_FRAMES,
  DEFAULT_DURATION,
  cells,
  work,
  validate,
  read,
  publicFrames,
  wire,
  project,
  selected,
  layerLimit,
  change,
};
