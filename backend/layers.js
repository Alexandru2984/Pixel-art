"use strict";
const { randomUUID } = require("node:crypto");
const S = require("./security");
const MAX_LAYER_PIXELS = 65536;
function layerLimit(width, height) {
  return Math.min(8, Math.floor(MAX_LAYER_PIXELS / (width * height)));
}
function layerId(value) {
  S.assert(
    typeof value === "string" &&
      (value === "base" || /^[a-f0-9-]{36}$/.test(value)),
    "Invalid layer identifier",
  );
  return value;
}
function pixels(value, length) {
  S.assert(
    Array.isArray(value) && value.length === length,
    "Invalid layer pixels",
  );
  return Array.from(value, S.color);
}
function layerName(value) {
  const name = S.text(value, 32, 1);
  S.assert(
    !Array.from(name).some(
      (c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127,
    ),
    "Invalid layer name",
  );
  return name;
}
function composite(layers, length) {
  const result = Array(length).fill(null);
  for (const layer of layers)
    if (layer.visible)
      for (let i = 0; i < length; i++)
        if (layer.state[i] !== null) result[i] = layer.state[i];
  return result;
}
function validate(layers, width, height, internal = false) {
  const length = width * height;
  S.assert(
    Array.isArray(layers) &&
      layers.length > 0 &&
      layers.length <= layerLimit(width, height),
    "This canvas has reached its layer limit",
  );
  const seen = new Set();
  return layers.map((raw) => {
    const p = S.object(raw),
      id = layerId(p.id);
    S.assert(!seen.has(id), "Duplicate layer identifier");
    seen.add(id);
    S.assert(
      typeof p.visible === "boolean" && typeof p.locked === "boolean",
      "Invalid layer settings",
    );
    const result = {
      id,
      name: layerName(p.name),
      visible: p.visible,
      locked: p.locked,
      state: pixels(p.state, length),
    };
    if (internal) {
      S.assert(
        Array.isArray(p.versions) &&
          p.versions.length === length &&
          p.versions.every((v) => Number.isSafeInteger(v) && v >= 0),
        "Invalid layer history",
      );
      result.versions = p.versions.slice();
    } else result.versions = Array(length).fill(0);
    return result;
  });
}
function read(room) {
  if (!room.layers_json) {
    const canvas = S.readCanvas(room);
    return [
      {
        id: "base",
        name: "Background",
        visible: true,
        locked: false,
        state: canvas.state,
        versions: canvas.versions.map((v) =>
          Number.isSafeInteger(v) && v >= 0 ? v : 0,
        ),
      },
    ];
  }
  try {
    return validate(
      JSON.parse(room.layers_json),
      room.width,
      room.height,
      true,
    );
  } catch {
    throw new S.Problem(
      503,
      "Saved layers are unavailable. Contact the server operator before editing.",
    );
  }
}
function publicLayers(layers) {
  return layers.map(({ versions: _versions, ...layer }) => layer);
}
function project(input) {
  const b = S.object(input),
    width = S.integer(b.width, 16, 128),
    height = S.integer(b.height, 16, 128);
  S.assert(
    ["pixel-art-v1", "pixel-art-v2"].includes(b.format),
    "Unsupported project format",
  );
  const state = pixels(b.state, width * height);
  const layers =
    b.format === "pixel-art-v2"
      ? validate(b.layers, width, height)
      : [
          {
            id: "base",
            name: "Background",
            visible: true,
            locked: false,
            state,
            versions: Array(state.length).fill(0),
          },
        ];
  const flat = composite(layers, state.length);
  S.assert(
    flat.every((c, i) => c === state[i]),
    "Project image does not match its layers",
  );
  return { width, height, state: flat, layers };
}
function change(layers, action, width, height) {
  const next = layers.map((l) => ({
    ...l,
    state: l.state.slice(),
    versions: l.versions.slice(),
  }));
  const index =
    action.layerId === undefined
      ? -1
      : next.findIndex((l) => l.id === layerId(action.layerId));
  let focusLayerId = action.layerId;
  if (action.action === "add" || action.action === "duplicate") {
    S.assert(
      next.length < layerLimit(width, height),
      "This canvas has reached its layer limit",
      409,
    );
    if (action.action === "duplicate")
      S.assert(index >= 0, "Layer not found", 404);
    const source = index >= 0 ? next[index] : null;
    const layer = {
      id: randomUUID(),
      name:
        action.action === "duplicate"
          ? source.name.slice(0, 25) + " copy"
          : "Layer " + (next.length + 1),
      visible: true,
      locked: false,
      state:
        action.action === "duplicate"
          ? source.state.slice()
          : Array(width * height).fill(null),
      versions: Array(width * height).fill(0),
    };
    next.splice(index >= 0 ? index + 1 : next.length, 0, layer);
    focusLayerId = layer.id;
  } else {
    S.assert(index >= 0, "Layer not found", 404);
    const layer = next[index];
    if (action.action === "rename") layer.name = layerName(action.name);
    else if (action.action === "visibility" || action.action === "lock") {
      const field = action.action === "visibility" ? "visible" : "locked";
      S.assert(typeof action[field] === "boolean", "Invalid layer setting");
      layer[field] = action[field];
    } else if (action.action === "move") {
      S.assert(
        action.direction === 1 || action.direction === -1,
        "Invalid layer direction",
      );
      // Use literal numeric offsets, never a request value as an array property.
      const destination = action.direction === 1 ? index + 1 : index - 1;
      S.assert(
        destination >= 0 && destination < next.length,
        "Layer is already at the edge",
        409,
      );
      [next[index], next[destination]] = [next[destination], next[index]];
    } else if (action.action === "delete") {
      S.assert(next.length > 1, "Keep at least one layer", 409);
      next.splice(index, 1);
      focusLayerId = next[Math.min(index, next.length - 1)].id;
    } else S.assert(false, "Unknown layer action");
  }
  return { layers: next, focusLayerId };
}
module.exports = {
  MAX_LAYER_PIXELS,
  layerLimit,
  layerId,
  composite,
  validate,
  read,
  publicLayers,
  project,
  change,
};
