"use strict";
const { test } = require("node:test");
const A = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { mkdtempSync, rmSync } = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { io } = require("socket.io-client");
const { createApplication } = require("../application");
const L = require("../layers");
const { openDatabase } = require("../storage");
const origin = "http://layers.test";
async function fixture(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pixel-layers-"));
  const app = createApplication({
    database: path.join(dir, "layers.sqlite"),
    origin,
    bcryptRounds: 4,
  });
  await app.ready;
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + app.server.address().port,
    sockets = [];
  t.after(async () => {
    sockets.forEach((s) => s.disconnect());
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  async function request(route, method = "GET", body, user) {
    const r = await fetch(base + "/api" + route, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json", Origin: origin } : {}),
        ...(user ? { Cookie: user.cookie, "X-CSRF-Token": user.csrf } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return {
      status: r.status,
      data: (r.headers.get("content-type") || "").includes("json")
        ? await r.json()
        : await r.text(),
      cookie: r.headers.get("set-cookie"),
    };
  }
  async function register(name) {
    const r = await request("/register", "POST", {
      username: name,
      password: "synthetic secure password",
    });
    A.equal(r.status, 200);
    return { ...r.data, cookie: r.cookie.split(";")[0] };
  }
  async function socket(user) {
    const s = io(base, {
      transports: ["websocket"],
      reconnection: false,
      auth: { csrf: user.csrf },
      extraHeaders: { Origin: origin, Cookie: user.cookie },
    });
    sockets.push(s);
    await new Promise((resolve, reject) => {
      s.once("connect", resolve);
      s.once("connect_error", reject);
    });
    return s;
  }
  async function room(user, fields = {}) {
    const r = await request(
      "/rooms",
      "POST",
      { name: "Layered art", width: 16, height: 16, ...fields },
      user,
    );
    A.equal(r.status, 201);
    return r.data;
  }
  async function action(user, roomId, action, fields = {}) {
    const r = await request("/rooms/" + roomId, "GET", undefined, user);
    return request(
      `/rooms/${roomId}/layers`,
      "POST",
      {
        operationId: randomUUID(),
        expectedRevision: r.data.layersRevision,
        action,
        ...fields,
      },
      user,
    );
  }
  return {
    ...app,
    database: path.join(dir, "layers.sqlite"),
    request,
    register,
    socket,
    room,
    action,
  };
}
const emit = (s, name, data) =>
  new Promise((resolve, reject) =>
    s
      .timeout(2000)
      .emit(name, data, (error, result) =>
        error ? reject(error) : resolve(result),
      ),
  );
const paint = (s, roomId, layerId, color, index = 0) =>
  emit(s, "paint", {
    roomId,
    layerId,
    operationId: randomUUID(),
    pixels: [{ i: index, color }],
  });

test("layer edits are owner-only, revision-checked, idempotent and bounded", async (t) => {
  const f = await fixture(t),
    owner = await f.register("owner"),
    other = await f.register("editor"),
    room = await f.room(owner);
  A.equal((await f.action(other, room.id, "add")).status, 403);
  const packet = {
    operationId: randomUUID(),
    expectedRevision: 0,
    action: "add",
  };
  const first = await f.request(
    `/rooms/${room.id}/layers`,
    "POST",
    packet,
    owner,
  );
  A.equal(first.status, 200);
  A.equal(first.data.room.layers.length, 2);
  A.equal(
    (await f.request(`/rooms/${room.id}/layers`, "POST", packet, owner)).data
      .duplicate,
    true,
  );
  A.equal(
    (
      await f.request(
        `/rooms/${room.id}/layers`,
        "POST",
        { ...packet, action: "duplicate", layerId: "base" },
        owner,
      )
    ).status,
    409,
  );
  A.equal(
    (
      await f.request(
        `/rooms/${room.id}/layers`,
        "POST",
        { ...packet, operationId: randomUUID() },
        owner,
      )
    ).status,
    409,
  );
  for (let i = 0; i < 6; i++)
    A.equal((await f.action(owner, room.id, "add")).status, 200);
  A.equal((await f.action(owner, room.id, "add")).status, 409);
  A.equal(
    (
      await f.action(owner, room.id, "rename", {
        layerId: "base",
        name: "__proto__",
      })
    ).status,
    200,
  );
  for (const direction of [100, 1.5, "__proto__", "constructor", {}, null])
    A.equal(
      (await f.action(owner, room.id, "move", { layerId: "base", direction }))
        .status,
      400,
    );
  const large = await f.room(owner, { width: 128, height: 128 });
  A.equal(
    (await f.request(`/rooms/${large.id}`, "GET", undefined, owner)).data
      .layerLimit,
    4,
  );
});

test("two clients paint isolated layers and undo preserves newer collaborators", async (t) => {
  const f = await fixture(t),
    a = await f.register("owner"),
    b = await f.register("friend"),
    room = await f.room(a);
  const top = (await f.action(a, room.id, "add")).data.focusLayerId;
  const sa = await f.socket(a),
    sb = await f.socket(b);
  await emit(sa, "join_room", { roomId: room.id });
  await emit(sb, "join_room", { roomId: room.id });
  const first = await paint(sa, room.id, "base", "#ff0000");
  await paint(sb, room.id, top, "#0000ff");
  A.equal((await f.request(`/rooms/${room.id}`)).data.state[0], "#0000ff");
  const lowered = await f.action(a, room.id, "move", {
    layerId: top,
    direction: -1,
  });
  A.equal(lowered.status, 200);
  A.equal(lowered.data.room.state[0], "#ff0000");
  const raised = await f.action(a, room.id, "move", {
    layerId: top,
    direction: 1,
  });
  A.equal(raised.status, 200);
  A.equal(raised.data.room.state[0], "#0000ff");
  const result = await emit(sa, "history", {
    roomId: room.id,
    layerId: "base",
    operationId: randomUUID(),
    target: first.operationId,
  });
  A.equal(result.changed, 1);
  let state = (await f.request(`/rooms/${room.id}`)).data;
  A.equal(state.layers[0].state[0], null);
  A.equal(state.layers[1].state[0], "#0000ff");
  A.equal(state.state[0], "#0000ff");
  const own = await paint(sa, room.id, top, "#ff0000");
  await paint(sb, room.id, top, "#00ff00");
  A.equal(
    (
      await emit(sa, "history", {
        roomId: room.id,
        layerId: top,
        operationId: randomUUID(),
        target: own.operationId,
      })
    ).changed,
    0,
  );
  A.equal(
    (
      await emit(sa, "paint", {
        roomId: room.id,
        operationId: randomUUID(),
        pixels: [{ i: 0, color: null }],
      })
    ).status,
    409,
  );
  await f.action(a, room.id, "lock", { layerId: top, locked: true });
  A.equal((await paint(sb, room.id, top, "#ffffff")).status, 403);
  A.equal((await paint(sa, room.id, top, "#ffffff")).status, 403);
  await f.action(a, room.id, "lock", { layerId: top, locked: false });
  await f.action(a, room.id, "visibility", { layerId: top, visible: false });
  A.equal((await paint(sb, room.id, top, "#ffffff")).status, 403);
  state = (await f.request(`/rooms/${room.id}`)).data;
  A.equal(state.state[0], null);
  A.equal(state.layers[1].state[0], "#00ff00");
  A.equal("versions" in state.layers[0], false);
});

test("layered projects, private remixes and checkpoints preserve every layer", async (t) => {
  const f = await fixture(t),
    owner = await f.register("owner"),
    outsider = await f.register("outsider"),
    room = await f.room(owner);
  const top = (await f.action(owner, room.id, "add")).data.focusLayerId,
    s = await f.socket(owner);
  await emit(s, "join_room", { roomId: room.id });
  await paint(s, room.id, "base", "#ff0000");
  await paint(s, room.id, top, "#0000ff");
  await f.action(owner, room.id, "visibility", {
    layerId: top,
    visible: false,
  });
  const saved = (await f.request(`/rooms/${room.id}`)).data;
  const project = {
    ...saved,
    format: "pixel-art-v2",
    visibility: "private",
    collaboration: "invite",
  };
  const imported = await f.request("/import", "POST", project, owner);
  A.equal(imported.status, 201);
  A.equal((await f.request(`/rooms/${imported.data.id}`)).status, 404);
  A.deepEqual(
    (await f.request(`/rooms/${imported.data.id}`, "GET", undefined, owner))
      .data.layers,
    saved.layers,
  );
  const fork = await f.request(
    `/rooms/${room.id}/fork`,
    "POST",
    { name: "Private remix", visibility: "private" },
    outsider,
  );
  A.equal(fork.status, 201);
  A.equal((await f.request(`/rooms/${fork.data.id}`)).status, 404);
  A.deepEqual(
    (await f.request(`/rooms/${fork.data.id}`, "GET", undefined, outsider)).data
      .layers,
    saved.layers,
  );
  await f.request(
    `/rooms/${room.id}/snapshots`,
    "POST",
    { name: "All layers" },
    owner,
  );
  const checkpoints = (
    await f.request(`/rooms/${room.id}/snapshots`, "GET", undefined, owner)
  ).data;
  await f.action(owner, room.id, "delete", { layerId: top });
  const before = (await f.request(`/rooms/${room.id}`)).data;
  A.equal(before.layers.length, 1);
  const restored = await f.request(
    `/rooms/${room.id}/snapshots/${checkpoints[0].id}/restore`,
    "POST",
    { expectedRevision: before.revision },
    owner,
  );
  A.equal(restored.status, 200);
  A.deepEqual(restored.data.layers, saved.layers);
  A.equal(restored.data.historyEpoch, 1);
  const reopened = openDatabase(f.database);
  try {
    A.deepEqual(
      L.publicLayers(
        L.read(reopened.get("SELECT * FROM rooms WHERE id=?", room.id)),
      ),
      saved.layers,
    );
  } finally {
    reopened.close();
  }
  A.equal(
    f.store.get("SELECT count(*) AS n FROM operations WHERE room_id=?", room.id)
      .n,
    0,
  );
  A.equal(
    (await f.request(`/rooms/${room.id}/project`, "POST", project, outsider))
      .status,
    403,
  );
  const stale = await f.request(
    `/rooms/${room.id}/project`,
    "POST",
    { ...project, expectedRevision: 0 },
    owner,
  );
  A.equal(stale.status, 409);
});

test("maximum layered projects fit HTTP and socket budgets without flattening hidden data", async (t) => {
  const f = await fixture(t),
    owner = await f.register("owner");
  const layers = Array.from({ length: 8 }, (_, i) => ({
    id:
      i === 0
        ? "base"
        : `11111111-1111-4111-8111-${String(i).padStart(12, "0")}`,
    name: "Layer " + i,
    visible: i !== 7,
    locked: i === 7,
    state: Array(128 * 64).fill(i === 7 ? "#ff0000" : "#abcdef"),
  }));
  const project = {
    format: "pixel-art-v2",
    name: "At capacity",
    width: 128,
    height: 64,
    state: L.composite(layers, 128 * 64),
    layers,
  };
  const result = await f.request("/import", "POST", project, owner);
  A.equal(result.status, 201);
  const socket = await f.socket(owner),
    joined = await emit(socket, "join_room", { roomId: result.data.id });
  A.equal(joined.ok, true);
  A.equal(joined.room.layers.length, 8);
  A.equal(joined.room.state[0], "#abcdef");
  A.equal(joined.room.layers[7].state[0], "#ff0000");
  A.equal((await f.action(owner, result.data.id, "add")).status, 409);
});

test("invalid layers cannot create rooms or overwrite saved state", async (t) => {
  const f = await fixture(t),
    owner = await f.register("owner"),
    room = await f.room(owner);
  const state = Array(256).fill(null),
    layer = { id: "base", name: "Safe", visible: true, locked: false, state };
  const project = {
    format: "pixel-art-v2",
    name: "Import",
    width: 16,
    height: 16,
    state,
    layers: [layer],
  };
  for (const layers of [
    [],
    [layer, layer],
    [{ ...layer, id: "__proto__" }],
    [{ ...layer, state: ["bad"] }],
    [{ ...layer, locked: "false" }],
  ])
    A.equal(
      (await f.request("/import", "POST", { ...project, layers }, owner))
        .status,
      400,
    );
  A.equal(
    (
      await f.request(
        "/import",
        "POST",
        { ...project, state: ["#ffffff", ...state.slice(1)] },
        owner,
      )
    ).status,
    400,
  );
  A.equal(f.store.get("SELECT count(*) AS n FROM rooms").n, 1);
  const before = f.store.get(
    "SELECT state_json FROM rooms WHERE id=?",
    room.id,
  ).state_json;
  f.store.run("UPDATE rooms SET layers_json=? WHERE id=?", "{broken", room.id);
  A.equal((await f.request(`/rooms/${room.id}`)).status, 503);
  A.throws(
    () =>
      f.domain.paint(owner.user, f.domain.roomFor(room.id, owner.user), {
        operationId: randomUUID(),
        pixels: [{ i: 0, color: "#ffffff" }],
      }),
    { status: 503 },
  );
  A.equal(
    f.store.get("SELECT state_json FROM rooms WHERE id=?", room.id).state_json,
    before,
  );
  A.equal(L.layerLimit(128, 128), 4);
});
