"use strict";
const {
  assert,
  object,
  text,
  integer,
  id,
  operationId,
  color,
  hash,
} = require("./security");
const L = require("./layers");
const A = require("./animation");
function createDomain(store, maxRooms = 500) {
  function roomFor(roomId, user) {
    const r = store.get("SELECT * FROM rooms WHERE id=?", id(roomId));
    assert(r, "Room not found", 404);
    const member =
      user &&
      store.get(
        "SELECT role FROM members WHERE room_id=? AND user_id=?",
        r.id,
        user.id,
      );
    const role =
      user?.id === r.owner_id
        ? "owner"
        : member?.role ||
          (r.visibility === "public"
            ? user && r.collaboration === "open"
              ? "editor"
              : "viewer"
            : null);
    assert(role, "Room not found", 404);
    return { ...r, role };
  }
  function editable(r) {
    assert(
      r.role === "owner" || (r.role === "editor" && !r.locked),
      "This room is read-only for you.",
      403,
    );
  }
  function owned(r) {
    assert(r.role === "owner", "Only the room owner can do that.", 403);
  }
  function meta(r) {
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      width: r.width,
      height: r.height,
      visibility: r.visibility,
      collaboration: r.collaboration,
      locked: !!r.locked,
      revision: r.revision,
      updatedAt: r.updated_at || r.created_at,
      owner:
        r.owner ||
        store.get("SELECT username FROM users WHERE id=?", r.owner_id)
          ?.username ||
        "Unknown",
      role: r.role,
      frameCount: r.frames_count ?? 1,
    };
  }
  function state(r) {
    const frames = A.read(r),
      layers = frames[0].layers;
    return {
      ...meta(r),
      state: L.composite(layers, r.width * r.height),
      layers: L.publicLayers(layers),
      layersRevision: r.layers_revision,
      historyEpoch: r.history_epoch,
      layerLimit: A.layerLimit(frames, frames[0], r.width, r.height),
      frames: A.wire(frames),
      frameLimit: Math.min(
        A.MAX_FRAMES,
        Math.floor(L.MAX_LAYER_PIXELS / (r.width * r.height)),
      ),
    };
  }
  function create(user, input, initial, initialLayers, initialFrames) {
    object(input);
    const name = text(input.name, 60, 1),
      description = text(input.description ?? "", 240);
    const width = integer(input.width, 16, 128),
      height = integer(input.height, 16, 128);
    const visibility = input.visibility ?? "public",
      collaboration = input.collaboration ?? "open";
    assert(
      ["public", "private"].includes(visibility) &&
        ["open", "invite"].includes(collaboration),
    );
    const pixels = initial ?? Array(width * height).fill(null);
    assert(Array.isArray(pixels) && pixels.length === width * height);
    pixels.forEach(color);
    let layers = initialLayers
      ? L.validate(L.publicLayers(initialLayers), width, height)
      : null;
    const frames = initialFrames
      ? A.validate(A.publicFrames(initialFrames), width, height)
      : null;
    if (frames) layers = frames[0].layers;
    assert(
      !layers ||
        L.composite(layers, width * height).every((c, i) => c === pixels[i]),
      "Layer image does not match the project",
    );
    return store.transaction(() => {
      assert(
        store.get("SELECT count(*) AS n FROM rooms").n < maxRooms,
        "The gallery is at capacity.",
        409,
      );
      assert(
        store.get("SELECT count(*) AS n FROM rooms WHERE owner_id=?", user.id)
          .n < 40,
        "You can own up to 40 rooms.",
        409,
      );
      const result = store.run(
        "INSERT INTO rooms(name,description,owner_id,width,height,state_json,visibility,collaboration,updated_at,layers_json,animation_json,frames_count) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
        name,
        description,
        user.id,
        width,
        height,
        JSON.stringify(pixels),
        visibility,
        collaboration,
        new Date().toISOString(),
        layers ? JSON.stringify(layers) : null,
        frames ? JSON.stringify(frames) : null,
        frames?.length || 1,
      );
      return meta(roomFor(Number(result.lastInsertRowid), user));
    });
  }
  function paint(user, room, packet, target) {
    object(packet);
    const opId = operationId(packet.operationId);
    return store.transaction(() => {
      const repeated = store.get(
        "SELECT room_id,user_id,revision,layer_id,frame_id FROM operations WHERE id=?",
        opId,
      );
      if (repeated) {
        assert(
          repeated.room_id === room.id && repeated.user_id === user.id,
          "Operation conflict",
          409,
        );
        return {
          duplicate: true,
          operationId: opId,
          revision: repeated.revision,
          pixels: [],
          layerId: repeated.layer_id,
          frameId: repeated.frame_id,
          changed: 0,
          skipped: 0,
        };
      }
      room = roomFor(room.id, user);
      editable(room);
      const frames = A.read(room),
        changes = [],
        seen = new Set();
      let frame = A.selected(frames, packet.frameId),
        layers = frame.layers;
      assert(
        packet.layerId !== undefined ||
          (layers.length === 1 && layers[0].id === "base"),
        "Refresh this page to edit a layered project.",
        409,
      );
      let candidates = packet.pixels,
        selectedId = packet.layerId ?? "base";
      if (target !== undefined) {
        const previous = store.get(
          "SELECT * FROM operations WHERE id=? AND room_id=? AND user_id=?",
          operationId(target),
          room.id,
          user.id,
        );
        assert(
          previous && !previous.undone,
          "This history action is no longer available.",
          409,
        );
        assert(
          packet.layerId === undefined || packet.layerId === previous.layer_id,
          "History belongs to another layer",
          409,
        );
        selectedId = previous.layer_id;
        assert(
          packet.frameId === undefined || packet.frameId === previous.frame_id,
          "History belongs to another frame",
          409,
        );
        frame = A.selected(frames, previous.frame_id);
        layers = frame.layers;
        const previousLayer = layers.find((l) => l.id === selectedId);
        assert(previousLayer, "That layer no longer exists.", 409);
        candidates = JSON.parse(previous.changes_json)
          .filter((p) => previousLayer.versions[p.i] === previous.revision)
          .map((p) => ({ i: p.i, color: p.before }));
        store.run("UPDATE operations SET undone=1 WHERE id=?", target);
      }
      const layer = layers.find((l) => l.id === L.layerId(selectedId));
      assert(layer, "Layer not found", 404);
      assert(
        layer.visible && !layer.locked,
        "Choose a visible, unlocked layer before editing.",
        403,
      );
      const { state, versions } = layer;
      assert(
        Array.isArray(candidates) &&
          candidates.length <= room.width * room.height &&
          (target !== undefined || candidates.length > 0),
        "Invalid pixel batch",
      );
      for (const raw of candidates) {
        const p = object(raw),
          i = integer(p.i, 0, state.length - 1),
          next = color(p.color);
        assert(!seen.has(i), "Duplicate pixel");
        seen.add(i);
        if (p.expected !== undefined) {
          color(p.expected);
          if (state[i] !== p.expected) continue;
        }
        if (state[i] !== next)
          changes.push({ i, before: state[i], after: next });
      }
      const revision = room.revision + 1;
      for (const p of changes) {
        state[p.i] = p.after;
        versions[p.i] = revision;
      }
      persistFrames(room, frames);
      store.run(
        "INSERT INTO operations(id,room_id,user_id,revision,changes_json,created_at,layer_id,frame_id) VALUES(?,?,?,?,?,?,?,?)",
        opId,
        room.id,
        user.id,
        revision,
        JSON.stringify(changes),
        Date.now(),
        layer.id,
        frame.id,
      );
      store.run(
        "DELETE FROM operations WHERE room_id=? AND revision<=?",
        room.id,
        revision - 200,
      );
      store.run(
        "DELETE FROM operations WHERE room_id=? AND id IN (SELECT id FROM (SELECT id,sum(length(changes_json)) OVER(ORDER BY revision DESC) AS bytes FROM operations WHERE room_id=?) WHERE bytes>2097152)",
        room.id,
        room.id,
      );
      return {
        operationId: opId,
        revision,
        pixels: changes.map((p) => ({ i: p.i, color: p.after })),
        changed: changes.length,
        skipped: candidates.length - changes.length,
        userId: user.id,
        layerId: layer.id,
        frameId: frame.id,
      };
    });
  }
  function saveSnapshot(room, name) {
    const frames = A.read(room),
      layers = frames[0].layers;
    const result = store.run(
      "INSERT INTO snapshots(room_id,name,state_json,layers_json,animation_json) VALUES(?,?,?,?,?)",
      room.id,
      text(name, 60, 1),
      JSON.stringify(L.composite(layers, room.width * room.height)),
      null,
      JSON.stringify(A.publicFrames(frames)),
    );
    store.run(
      "DELETE FROM snapshots WHERE room_id=? AND id NOT IN (SELECT id FROM snapshots WHERE room_id=? ORDER BY id DESC LIMIT 8)",
      room.id,
      room.id,
    );
    return Number(result.lastInsertRowid);
  }
  function checkpoint(user, room, name) {
    return store.transaction(() => {
      room = roomFor(room.id, user);
      owned(room);
      return saveSnapshot(room, name);
    });
  }
  function persistFrames(room, frames, structure = false, reset = false) {
    const revision = room.revision + 1;
    A.validate(frames, room.width, room.height, true);
    if (reset) {
      for (const frame of frames)
        for (const layer of frame.layers) layer.versions.fill(revision);
      store.run("DELETE FROM operations WHERE room_id=?", room.id);
    }
    const layers = frames[0].layers;
    store.run(
      "UPDATE rooms SET animation_json=?,frames_count=?,layers_json=?,state_json=?,versions_json=?,revision=?,layers_revision=layers_revision+?,history_epoch=history_epoch+?,updated_at=? WHERE id=?",
      JSON.stringify(frames),
      frames.length,
      JSON.stringify(layers),
      JSON.stringify(L.composite(layers, room.width * room.height)),
      JSON.stringify(layers.find((l) => l.id === "base")?.versions || []),
      revision,
      Number(structure),
      Number(reset),
      new Date().toISOString(),
      room.id,
    );
    return revision;
  }
  function layerAction(user, room, packet) {
    object(packet);
    const opId = operationId(packet.operationId),
      fingerprint = hash(
        JSON.stringify([
          packet.action,
          packet.layerId,
          packet.name,
          packet.visible,
          packet.locked,
          packet.direction,
          packet.expectedRevision,
          ...(packet.frameId === undefined ? [] : [packet.frameId]),
        ]),
      );
    return store.transaction(() => {
      room = roomFor(room.id, user);
      owned(room);
      const previous = store.get(
        "SELECT * FROM layer_actions WHERE id=?",
        opId,
      );
      if (previous) {
        assert(
          previous.room_id === room.id &&
            previous.user_id === user.id &&
            previous.request_hash === fingerprint,
          "Operation conflict",
          409,
        );
        return {
          room: state(room),
          focusLayerId: previous.focus_id,
          duplicate: true,
        };
      }
      assert(
        integer(packet.expectedRevision, 0, Number.MAX_SAFE_INTEGER) ===
          room.layers_revision,
        "Layers changed in another window. Review the latest version and try again.",
        409,
      );
      const frames = A.read(room),
        frame = A.selected(frames, packet.frameId);
      const result = L.change(frame.layers, packet, room.width, room.height);
      frame.layers = result.layers;
      if (packet.action === "delete") {
        saveSnapshot(room, "Before deleting a layer");
        store.run(
          "DELETE FROM operations WHERE room_id=? AND layer_id=? AND frame_id=?",
          room.id,
          packet.layerId,
          frame.id,
        );
      }
      const revision = persistFrames(room, frames, true);
      store.run(
        "INSERT INTO layer_actions(id,room_id,user_id,request_hash,revision,focus_id,created_at) VALUES(?,?,?,?,?,?,?)",
        opId,
        room.id,
        user.id,
        fingerprint,
        revision,
        result.focusLayerId,
        Date.now(),
      );
      store.run(
        "DELETE FROM layer_actions WHERE room_id=? AND id NOT IN (SELECT id FROM layer_actions WHERE room_id=? ORDER BY revision DESC LIMIT 64)",
        room.id,
        room.id,
      );
      return {
        room: state(roomFor(room.id, user)),
        focusLayerId: result.focusLayerId,
      };
    });
  }
  function replace(user, room, input, expectedRevision, label, projectVersion) {
    return store.transaction(() => {
      room = roomFor(room.id, user);
      owned(room);
      const existing = A.read(room);
      assert(
        existing.length === 1 ||
          input.format === "pixel-art-v3" ||
          projectVersion === 3,
        "Refresh this page before replacing an animation.",
        409,
      );
      if (expectedRevision !== undefined)
        assert(
          integer(expectedRevision, 0, Number.MAX_SAFE_INTEGER) ===
            room.revision,
          "The canvas changed. Review it and try again.",
          409,
        );
      else
        assert(
          existing.length === 1 && existing[0].layers.length === 1,
          "Refresh this page before restoring a layered project.",
          409,
        );
      const project = A.project(input);
      assert(
        project.width === room.width && project.height === room.height,
        "Import a different canvas size from the gallery.",
      );
      saveSnapshot(room, label);
      persistFrames(room, project.frames, true, true);
      return state(roomFor(room.id, user));
    });
  }
  function frameAction(user, room, packet) {
    object(packet);
    const opId = operationId(packet.operationId),
      fingerprint = hash(
        JSON.stringify([
          "frame",
          packet.action,
          packet.frameId,
          packet.name,
          packet.duration,
          packet.direction,
          packet.expectedRevision,
        ]),
      );
    return store.transaction(() => {
      room = roomFor(room.id, user);
      owned(room);
      const previous = store.get(
        "SELECT * FROM layer_actions WHERE id=?",
        opId,
      );
      if (previous) {
        assert(
          previous.room_id === room.id &&
            previous.user_id === user.id &&
            previous.request_hash === fingerprint,
          "Operation conflict",
          409,
        );
        return {
          room: state(room),
          focusFrameId: previous.frame_focus_id,
          duplicate: true,
        };
      }
      assert(
        integer(packet.expectedRevision, 0, Number.MAX_SAFE_INTEGER) ===
          room.layers_revision,
        "Frames changed in another window. Review the latest version and try again.",
        409,
      );
      const result = A.change(A.read(room), packet, room.width, room.height);
      if (packet.action === "delete") {
        saveSnapshot(room, "Before deleting a frame");
        store.run(
          "DELETE FROM operations WHERE room_id=? AND frame_id=?",
          room.id,
          packet.frameId,
        );
      }
      const revision = persistFrames(room, result.frames, true);
      store.run(
        "INSERT INTO layer_actions(id,room_id,user_id,request_hash,revision,focus_id,created_at,frame_focus_id) VALUES(?,?,?,?,?,?,?,?)",
        opId,
        room.id,
        user.id,
        fingerprint,
        revision,
        null,
        Date.now(),
        result.focusFrameId,
      );
      store.run(
        "DELETE FROM layer_actions WHERE room_id=? AND id NOT IN (SELECT id FROM layer_actions WHERE room_id=? ORDER BY revision DESC LIMIT 64)",
        room.id,
        room.id,
      );
      return {
        room: state(roomFor(room.id, user)),
        focusFrameId: result.focusFrameId,
      };
    });
  }
  return {
    roomFor,
    editable,
    owned,
    meta,
    state,
    create,
    paint,
    layerAction,
    checkpoint,
    replace,
    frameAction,
  };
}
module.exports = { createDomain };
