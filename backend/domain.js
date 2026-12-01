"use strict";
const {
  assert,
  object,
  text,
  integer,
  id,
  operationId,
  color,
  readCanvas,
} = require("./security");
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
    return { ...meta(r), state: readCanvas(r).state };
  }
  function create(user, input, initial) {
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
        "INSERT INTO rooms(name,description,owner_id,width,height,state_json,visibility,collaboration,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",
        name,
        description,
        user.id,
        width,
        height,
        JSON.stringify(pixels),
        visibility,
        collaboration,
        new Date().toISOString(),
      );
      return meta(roomFor(Number(result.lastInsertRowid), user));
    });
  }
  function paint(user, room, packet, target) {
    object(packet);
    const opId = operationId(packet.operationId);
    return store.transaction(() => {
      const repeated = store.get(
        "SELECT room_id,user_id,revision FROM operations WHERE id=?",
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
        };
      }
      room = roomFor(room.id, user);
      editable(room);
      const { state, versions } = readCanvas(room),
        changes = [],
        seen = new Set();
      let candidates = packet.pixels;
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
        candidates = JSON.parse(previous.changes_json)
          .filter((p) => versions[p.i] === previous.revision)
          .map((p) => ({ i: p.i, color: p.before }));
        store.run("UPDATE operations SET undone=1 WHERE id=?", target);
      }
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
        "UPDATE rooms SET state_json=?,versions_json=?,revision=?,updated_at=? WHERE id=?",
        JSON.stringify(state),
        JSON.stringify(versions),
        revision,
        new Date().toISOString(),
        room.id,
      );
      store.run(
        "INSERT INTO operations(id,room_id,user_id,revision,changes_json,created_at) VALUES(?,?,?,?,?,?)",
        opId,
        room.id,
        user.id,
        revision,
        JSON.stringify(changes),
        Date.now(),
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
      };
    });
  }
  return { roomFor, editable, owned, meta, state, create, paint };
}
module.exports = { createDomain };
