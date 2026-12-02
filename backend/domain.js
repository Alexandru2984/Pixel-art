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
    };
  }
  function state(r) {
    const layers = L.read(r);
    return {
      ...meta(r),
      state: L.composite(layers, r.width * r.height),
      layers: L.publicLayers(layers),
      layersRevision: r.layers_revision,
      historyEpoch: r.history_epoch,
      layerLimit: L.layerLimit(r.width, r.height),
    };
  }
  function create(user, input, initial, initialLayers) {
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
    const layers = initialLayers
      ? L.validate(L.publicLayers(initialLayers), width, height)
      : null;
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
        "INSERT INTO rooms(name,description,owner_id,width,height,state_json,visibility,collaboration,updated_at,layers_json) VALUES(?,?,?,?,?,?,?,?,?,?)",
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
      );
      return meta(roomFor(Number(result.lastInsertRowid), user));
    });
  }
  function paint(user, room, packet, target) {
    object(packet);
    const opId = operationId(packet.operationId);
    return store.transaction(() => {
      const repeated = store.get(
        "SELECT room_id,user_id,revision,layer_id FROM operations WHERE id=?",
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
          changed: 0,
          skipped: 0,
        };
      }
      room = roomFor(room.id, user);
      editable(room);
      const layers = L.read(room),
        changes = [],
        seen = new Set();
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
      store.run(
        "UPDATE rooms SET state_json=?,versions_json=?,layers_json=?,revision=?,updated_at=? WHERE id=?",
        JSON.stringify(L.composite(layers, state.length)),
        JSON.stringify(layers.find((l) => l.id === "base")?.versions || []),
        JSON.stringify(layers),
        revision,
        new Date().toISOString(),
        room.id,
      );
      store.run(
        "INSERT INTO operations(id,room_id,user_id,revision,changes_json,created_at,layer_id) VALUES(?,?,?,?,?,?,?)",
        opId,
        room.id,
        user.id,
        revision,
        JSON.stringify(changes),
        Date.now(),
        layer.id,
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
      };
    });
  }
  function saveSnapshot(room, name) {
    const layers = L.read(room);
    const result = store.run(
      "INSERT INTO snapshots(room_id,name,state_json,layers_json) VALUES(?,?,?,?)",
      room.id,
      text(name, 60, 1),
      JSON.stringify(L.composite(layers, room.width * room.height)),
      JSON.stringify(L.publicLayers(layers)),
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
  function persistStructure(room, layers, reset = false) {
    const revision = room.revision + 1;
    if (reset) {
      for (const layer of layers) layer.versions.fill(revision);
      store.run("DELETE FROM operations WHERE room_id=?", room.id);
    }
    store.run(
      "UPDATE rooms SET layers_json=?,state_json=?,versions_json=?,revision=?,layers_revision=layers_revision+1,history_epoch=history_epoch+?,updated_at=? WHERE id=?",
      JSON.stringify(layers),
      JSON.stringify(L.composite(layers, room.width * room.height)),
      JSON.stringify(layers.find((l) => l.id === "base")?.versions || []),
      revision,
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
      const result = L.change(L.read(room), packet, room.width, room.height);
      if (packet.action === "delete") {
        saveSnapshot(room, "Before deleting a layer");
        store.run(
          "DELETE FROM operations WHERE room_id=? AND layer_id=?",
          room.id,
          packet.layerId,
        );
      }
      const revision = persistStructure(room, result.layers);
      store.run(
        "INSERT INTO layer_actions VALUES(?,?,?,?,?,?,?)",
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
  function replace(user, room, input, expectedRevision, label) {
    return store.transaction(() => {
      room = roomFor(room.id, user);
      owned(room);
      if (expectedRevision !== undefined)
        assert(
          integer(expectedRevision, 0, Number.MAX_SAFE_INTEGER) ===
            room.revision,
          "The canvas changed. Review it and try again.",
          409,
        );
      else
        assert(
          L.read(room).length === 1,
          "Refresh this page before restoring a layered project.",
          409,
        );
      const project = L.project(input);
      assert(
        project.width === room.width && project.height === room.height,
        "Import a different canvas size from the gallery.",
      );
      saveSnapshot(room, label);
      persistStructure(room, project.layers, true);
      return state(roomFor(room.id, user));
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
  };
}
module.exports = { createDomain };
