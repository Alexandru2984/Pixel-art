"use strict";
const { test } = require("node:test");
const T = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { createApplication } = require("../application");
const { io } = require("socket.io-client");
const A = require("../animation");
const L = require("../layers");
async function fixture(t) {
  const origin = "http://animation.test",
    app = createApplication({ database: ":memory:", origin, bcryptRounds: 4 });
  await app.ready;
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + app.server.address().port,
    sockets = [];
  t.after(async () => {
    sockets.forEach((s) => s.disconnect());
    await app.close();
  });
  async function req(route, method = "GET", body, user) {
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
      data: await r.json(),
      cookie: r.headers.get("set-cookie"),
    };
  }
  async function register(username) {
    const r = await req("/register", "POST", {
      username,
      password: "synthetic secure password",
    });
    T.equal(r.status, 200);
    return { ...r.data, cookie: r.cookie.split(";")[0] };
  }
  async function room(user, fields = {}) {
    const r = await req(
      "/rooms",
      "POST",
      { name: "Animated world", width: 16, height: 16, ...fields },
      user,
    );
    T.equal(r.status, 201);
    return r.data;
  }
  async function action(user, roomId, action, frameId = "base", fields = {}) {
    const r = await req("/rooms/" + roomId, "GET", undefined, user);
    return req(
      `/rooms/${roomId}/frames`,
      "POST",
      {
        action,
        frameId,
        operationId: randomUUID(),
        expectedRevision: r.data.layersRevision,
        ...fields,
      },
      user,
    );
  }
  async function socket(user, roomId) {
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
    await emit(s, "join_room", { roomId });
    return s;
  }
  return { ...app, req, register, room, action, socket };
}
const emit = (s, event, data) =>
  new Promise((resolve, reject) =>
    s
      .timeout(2000)
      .emit(event, data, (error, result) =>
        error ? reject(error) : resolve(result),
      ),
  );
const paint = (s, roomId, frameId, color, index = 0) =>
  emit(s, "paint", {
    roomId,
    frameId,
    layerId: "base",
    operationId: randomUUID(),
    pixels: [{ i: index, color }],
  });
const frame = (id = "base", length = 256) => ({
  id,
  name: "Frame",
  duration: 125,
  layers: [
    {
      id: "base",
      name: "Background",
      visible: true,
      locked: false,
      state: Array(length).fill(null),
    },
  ],
});

test("frames are owner-managed, stale-safe, idempotent and reject hostile directions", async (t) => {
  const f = await fixture(t),
    owner = await f.register("owner"),
    other = await f.register("friend"),
    room = await f.room(owner);
  T.equal((await f.action(other, room.id, "add")).status, 403);
  const packet = {
    action: "duplicate",
    frameId: "base",
    operationId: randomUUID(),
    expectedRevision: 0,
  };
  const first = await f.req(`/rooms/${room.id}/frames`, "POST", packet, owner);
  T.equal(first.status, 200);
  T.equal(first.data.room.frameCount, 2);
  T.equal(
    (await f.req(`/rooms/${room.id}/frames`, "POST", packet, owner)).data
      .duplicate,
    true,
  );
  T.equal(
    (
      await f.req(
        `/rooms/${room.id}/frames`,
        "POST",
        { ...packet, action: "delete" },
        owner,
      )
    ).status,
    409,
  );
  T.equal(
    (
      await f.req(
        `/rooms/${room.id}/frames`,
        "POST",
        { ...packet, operationId: randomUUID() },
        owner,
      )
    ).status,
    409,
  );
  for (const direction of [0, "__proto__", "constructor", {}, 1.5])
    T.equal(
      (await f.action(owner, room.id, "move", "base", { direction })).status,
      400,
    );
  for (const duration of [0, 39, 2001, 125.5, "125"])
    T.equal(
      (
        await f.action(owner, room.id, "settings", "base", {
          name: "Good",
          duration,
        })
      ).status,
      400,
    );
  const changed = await f.action(owner, room.id, "settings", "base", {
    name: "First pose",
    duration: 250,
  });
  T.equal(changed.status, 200);
  T.equal(changed.data.room.frames[0].duration, 250);
  const before = changed.data.room.layersRevision;
  T.equal(
    (
      await f.req(
        `/rooms/${room.id}/layers`,
        "POST",
        {
          action: "rename",
          layerId: "base",
          name: "Old client",
          operationId: randomUUID(),
          expectedRevision: before,
        },
        owner,
      )
    ).status,
    409,
  );
});

test("painting and undo are isolated by frame even when layer IDs match", async (t) => {
  const f = await fixture(t),
    owner = await f.register("owner"),
    other = await f.register("friend"),
    room = await f.room(owner);
  const second = (await f.action(owner, room.id, "duplicate")).data
      .focusFrameId,
    a = await f.socket(owner, room.id),
    b = await f.socket(other, room.id);
  const firstPaint = await paint(a, room.id, "base", "#ff0000");
  const secondPaint = await paint(b, room.id, second, "#0000ff");
  T.equal(firstPaint.frameId, "base");
  T.equal(secondPaint.frameId, second);
  T.equal((await emit(a, "cursor", { x: 0, y: 0, frameId: second })).ok, true);
  T.equal(
    (await emit(a, "cursor", { x: 0, y: 0, frameId: "__proto__" })).status,
    400,
  );
  let state = (await f.req(`/rooms/${room.id}`)).data;
  T.equal(state.state[0], "#ff0000");
  T.equal(state.frames[1].layers[0].state[0], "#0000ff");
  T.equal(state.frames[0].layers, undefined);
  const moved = await f.action(owner, room.id, "move", second, {
    direction: -1,
  });
  T.equal(moved.data.room.state[0], "#0000ff");
  const undo = await emit(a, "history", {
    roomId: room.id,
    frameId: "base",
    layerId: "base",
    operationId: randomUUID(),
    target: firstPaint.operationId,
  });
  T.equal(undo.changed, 1);
  state = (await f.req(`/rooms/${room.id}`)).data;
  T.equal(state.state[0], "#0000ff");
  T.equal(state.frames[1].layers[0].state[0], null);
  const own = await paint(a, room.id, second, "#ffffff");
  await paint(b, room.id, second, "#00ff00");
  T.equal(
    (
      await emit(a, "history", {
        roomId: room.id,
        frameId: second,
        layerId: "base",
        operationId: randomUUID(),
        target: own.operationId,
      })
    ).changed,
    0,
  );
  T.equal(
    (
      await emit(a, "paint", {
        roomId: room.id,
        layerId: "base",
        operationId: randomUUID(),
        pixels: [{ i: 0, color: null }],
      })
    ).status,
    409,
  );
});

test("frame count and total cel pixels are bounded independently", async (t) => {
  T.equal(A.work({ width: 16, height: 16, frames_count: 1 }), 2048);
  T.equal(A.work({ width: 16, height: 16, frames_count: 16 }), 32768);
  T.equal(A.work({ width: 32, height: 32, frames_count: 16 }), 65536);
  T.equal(A.work({ width: 128, height: 128, frames_count: 4 }), 65536);
  const f = await fixture(t),
    owner = await f.register("owner"),
    room = await f.room(owner);
  for (let i = 0; i < 15; i++)
    T.equal((await f.action(owner, room.id, "add")).status, 200);
  T.equal((await f.action(owner, room.id, "add")).status, 409);
  const large = await f.room(owner, { width: 128, height: 128 });
  for (let i = 0; i < 3; i++)
    T.equal((await f.action(owner, large.id, "add")).status, 200);
  T.equal((await f.action(owner, large.id, "duplicate")).status, 409);
  const full = (await f.req(`/rooms/${large.id}`)).data;
  T.equal(full.frameLimit, 4);
  T.equal(full.layerLimit, 1);
  T.equal(
    (
      await f.req(
        `/rooms/${large.id}/layers`,
        "POST",
        {
          action: "add",
          frameId: "base",
          operationId: randomUUID(),
          expectedRevision: full.layersRevision,
        },
        owner,
      )
    ).status,
    400,
  );
});

test("imports, private remixes and checkpoints preserve every frame and its timing", async (t) => {
  const f = await fixture(t),
    owner = await f.register("owner"),
    other = await f.register("friend");
  const frames = [frame(), frame("11111111-1111-4111-8111-111111111111")];
  frames[0].layers[0].state[0] = "#ff0000";
  frames[1].layers[0].state[0] = "#0000ff";
  frames[1].duration = 500;
  const project = {
    format: "pixel-art-v3",
    name: "Two poses",
    width: 16,
    height: 16,
    state: L.composite(frames[0].layers, 256),
    frames,
    visibility: "public",
  };
  const imported = await f.req("/import", "POST", project, owner);
  T.equal(imported.status, 201);
  const id = imported.data.id;
  const fork = await f.req(
    `/rooms/${id}/fork`,
    "POST",
    { name: "Private animation", visibility: "private" },
    other,
  );
  T.equal(fork.status, 201);
  T.equal((await f.req(`/rooms/${fork.data.id}`)).status, 404);
  T.equal(
    (await f.req(`/rooms/${fork.data.id}`, "GET", undefined, other)).data
      .frames[1].duration,
    500,
  );
  await f.req(`/rooms/${id}/snapshots`, "POST", { name: "Two frames" }, owner);
  const checkpoint = (
    await f.req(`/rooms/${id}/snapshots`, "GET", undefined, owner)
  ).data[0];
  await f.action(owner, id, "delete", frames[1].id);
  const before = (await f.req(`/rooms/${id}`)).data;
  const restored = await f.req(
    `/rooms/${id}/snapshots/${checkpoint.id}/restore`,
    "POST",
    { expectedRevision: before.revision, projectVersion: 3 },
    owner,
  );
  T.equal(restored.status, 200);
  T.equal(restored.data.frameCount, 2);
  T.equal(restored.data.frames[1].duration, 500);
  T.deepEqual(
    restored.data.frames[1].layers[0].state,
    frames[1].layers[0].state,
  );
  T.equal(restored.data.historyEpoch, 1);
  const version2 = {
    format: "pixel-art-v2",
    width: 16,
    height: 16,
    state: restored.data.state,
    layers: restored.data.layers,
    expectedRevision: restored.data.revision,
  };
  T.equal(
    (await f.req(`/rooms/${id}/project`, "POST", version2, owner)).status,
    409,
  );
});

test("malformed animations and corrupt saved frame data fail closed", async (t) => {
  const f = await fixture(t),
    owner = await f.register("owner"),
    room = await f.room(owner),
    first = frame();
  const project = {
    format: "pixel-art-v3",
    name: "Unsafe",
    width: 16,
    height: 16,
    state: Array(256).fill(null),
    frames: [first],
  };
  for (const frames of [
    [],
    [first, first],
    [{ ...first, id: "__proto__" }],
    [{ ...first, duration: -1 }],
    [{ ...first, name: "bad\nname" }],
    [{ ...first, layers: [] }],
  ])
    T.equal(
      (await f.req("/import", "POST", { ...project, frames }, owner)).status,
      400,
    );
  T.equal(f.store.get("SELECT count(*) AS n FROM rooms").n, 1);
  f.store.run("UPDATE rooms SET animation_json=? WHERE id=?", "{bad", room.id);
  T.equal((await f.req(`/rooms/${room.id}`)).status, 503);
  T.throws(
    () =>
      f.domain.paint(owner.user, f.domain.roomFor(room.id, owner.user), {
        frameId: "base",
        layerId: "base",
        operationId: randomUUID(),
        pixels: [{ i: 0, color: "#ffffff" }],
      }),
    { status: 503 },
  );
  T.equal(
    f.store.get("SELECT revision FROM rooms WHERE id=?", room.id).revision,
    0,
  );
  for (const [json, count] of [
    [null, 2],
    ["", 1],
    [JSON.stringify(A.validate([first], 16, 16)), 2],
  ]) {
    f.store.run(
      "UPDATE rooms SET animation_json=?,frames_count=? WHERE id=?",
      json,
      count,
      room.id,
    );
    T.equal((await f.req(`/rooms/${room.id}`)).status, 503);
    T.throws(
      () =>
        f.domain.paint(owner.user, f.domain.roomFor(room.id, owner.user), {
          frameId: "base",
          layerId: "base",
          operationId: randomUUID(),
          pixels: [{ i: 0, color: "#ffffff" }],
        }),
      { status: 503 },
    );
    T.equal(
      f.store.get("SELECT revision FROM rooms WHERE id=?", room.id).revision,
      0,
    );
  }
});

test("maximum animations fit the wire budget without repeating the first stack", async (t) => {
  const f = await fixture(t),
    owner = await f.register("owner");
  const frames = Array.from({ length: 8 }, (_, i) =>
    frame(
      i === 0
        ? "base"
        : `11111111-1111-4111-8111-${String(i).padStart(12, "0")}`,
      128 * 64,
    ),
  );
  frames.forEach((f) => f.layers[0].state.fill("#abcdef"));
  const project = {
    format: "pixel-art-v3",
    name: "Full atlas",
    width: 128,
    height: 64,
    state: frames[0].layers[0].state,
    frames,
  };
  const r = await f.req("/import", "POST", project, owner);
  T.equal(r.status, 201);
  const state = (await f.req(`/rooms/${r.data.id}`)).data;
  T.equal(state.frames.length, 8);
  T.equal(state.frames[0].layers, undefined);
  T.ok(Buffer.byteLength(JSON.stringify(state)) < 1000000);
  T.equal(
    A.cells(
      A.read(f.store.get("SELECT * FROM rooms WHERE id=?", r.data.id)),
      128,
      64,
    ),
    65536,
  );
});
