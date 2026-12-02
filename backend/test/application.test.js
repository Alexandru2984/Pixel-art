"use strict";
const { test } = require("node:test");
const A = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { mkdtempSync, rmSync, writeFileSync, readFileSync } = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { io } = require("socket.io-client");
const { createApplication } = require("../application");
const { openDatabase } = require("../storage");
const S = require("../security");
const origin = "http://pixel.test";
test("device and unknown pages are noindex while template metadata is public and parameter-free", async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pixel-metadata-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    path.join(dir, "index.html"),
    readFileSync(path.join(__dirname, "../../frontend/index.html")),
  );
  const f = await fixture(t, ":memory:", { frontend: dir });
  const publicPage = await f.request(
    "/templates?template=%3Cscript%3E&palette=private-token",
  );
  A.equal(publicPage.status, 200);
  A.equal(publicPage.headers.get("x-robots-tag"), null);
  A.ok(publicPage.body.includes("Editable pixel art templates"));
  A.ok(!publicPage.body.includes("private-token"));
  for (const route of [
    "/projects",
    "/projects/",
    "/room/1",
    "/auth",
    "/unknown",
  ]) {
    const r = await f.request(route);
    A.equal(r.headers.get("x-robots-tag"), "noindex, nofollow");
    A.ok(r.body.includes('name="robots" content="noindex, nofollow"'));
  }
});
async function fixture(t, database = ":memory:", options = {}) {
  const instance = createApplication({
    database,
    origin,
    bcryptRounds: 4,
    ...options,
  });
  await instance.ready;
  await new Promise((resolve) =>
    instance.server.listen(0, "127.0.0.1", resolve),
  );
  const base = "http://127.0.0.1:" + instance.server.address().port,
    sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.disconnect();
    await instance.close();
  });
  async function request(route, method = "GET", body, user, headers = {}) {
    const response = await fetch(base + route, {
      method,
      headers: {
        ...(method !== "GET"
          ? { Origin: origin, "Content-Type": "application/json" }
          : {}),
        ...(user ? { Cookie: user.cookie, "X-CSRF-Token": user.csrf } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const type = response.headers.get("content-type") || "";
    return {
      status: response.status,
      body: type.includes("json")
        ? await response.json()
        : await response.text(),
      cookie: response.headers.get("set-cookie"),
      headers: response.headers,
    };
  }
  async function register(username) {
    const r = await request("/api/register", "POST", {
      username,
      password: "correct horse battery",
    });
    A.equal(r.status, 200);
    return { ...r.body, cookie: r.cookie.split(";")[0] };
  }
  async function socket(user, extra = {}) {
    const s = io(base, {
      transports: ["websocket"],
      reconnection: false,
      auth: { csrf: user?.csrf },
      extraHeaders: {
        Origin: origin,
        ...(user ? { Cookie: user.cookie } : {}),
        ...extra,
      },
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
      "/api/rooms",
      "POST",
      { name: "Test art", width: 16, height: 16, ...fields },
      user,
    );
    A.equal(r.status, 201);
    return r.body;
  }
  return { ...instance, request, register, socket, room, base };
}
const emit = (socket, event, body) =>
  new Promise((resolve, reject) =>
    socket
      .timeout(2000)
      .emit(event, body, (error, result) =>
        error ? reject(error) : resolve(result),
      ),
  );
const paint = (socket, roomId, pixels) =>
  emit(socket, "paint", { roomId, operationId: randomUUID(), pixels });

test("security primitives reject malformed data and bound identities", () => {
  for (const value of [null, [], 1, "bad"]) A.throws(() => S.object(value));
  for (const value of [0.1, NaN, Infinity, -1, "1"])
    A.throws(() => S.integer(value, 0, 10));
  for (const value of [
    "red",
    "#fff",
    "url(https://evil.test)",
    "__proto__",
    {},
  ])
    A.throws(() => S.color(value));
  A.equal(S.same("é", "aa"), false);
  A.equal(
    S.cookieToken(
      "pixel_session=" + "a".repeat(64) + "; pixel_session=" + "b".repeat(64),
      "pixel_session",
    ),
    null,
  );
  const limit = new S.Limiter(2);
  A.equal(limit.allow("a", 1), true);
  A.equal(limit.allow("a", 1), false);
  A.equal(limit.allow("b", 1), true);
  A.equal(limit.allow("c", 1), false);
  A.equal(limit.buckets.size, 2);
});
test("HTTP rate budgets cover HTML and static files, group IPv6 and bound memory", async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pixel-http-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, "index.html"), "<title>Pixel Art</title>");
  writeFileSync(path.join(dir, "robots.txt"), "User-agent: *");
  const f = await fixture(t, ":memory:", { frontend: dir });
  for (let i = 0; i < 600; i++) {
    const r = await f.request(
      i % 2 ? "/demo" : "/robots.txt",
      "GET",
      undefined,
      null,
      {
        "X-Real-IP": i % 2 ? "2001:db8:abcd:1200::1" : "2001:db8:abcd:12ff::2",
      },
    );
    A.equal(r.status, 200);
  }
  for (const route of ["/api/session", "/robots.txt", "/demo"]) {
    const r = await f.request(route, "GET", undefined, null, {
      "X-Real-IP": "2001:db8:abcd:1201::3",
    });
    A.equal(r.status, 429);
    A.equal(r.headers.get("cache-control"), "no-store");
    A.equal(r.headers.get("x-content-type-options"), "nosniff");
    A.ok(Number(r.headers.get("retry-after")) > 0);
  }
  A.equal((await f.request("/api/health")).status, 200);
  const store = new S.HttpRateStore(2);
  store.init({ windowMs: 60000 });
  A.equal((await store.increment("a")).totalHits, 1);
  A.equal((await store.increment("b")).totalHits, 1);
  await A.rejects(store.increment("c"), { status: 429 });
  A.equal(store.limiter.buckets.size, 2);
  await store.decrement("a");
  A.equal((await store.increment("a")).totalHits, 1);
  await store.resetKey("a");
  A.equal((await store.increment("c")).totalHits, 1);
  store.shutdown();
  A.equal(store.limiter.buckets.size, 0);
});
test("legacy migration preserves synthetic accounts and grid artwork", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pixel-migrate-")),
    file = path.join(dir, "test.sqlite");
  try {
    const db = new DatabaseSync(file);
    db.exec(
      "CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,password_hash TEXT,created_at TEXT); CREATE TABLE rooms(id INTEGER PRIMARY KEY,name TEXT,owner_id INTEGER,width INTEGER,height INTEGER,state_json TEXT,created_at TEXT);",
    );
    db.prepare("INSERT INTO users VALUES(1,?,?,?)").run(
      "legacy",
      "synthetic-hash",
      "2026-01-01",
    );
    const grid = Array.from({ length: 16 }, () => Array(16).fill("#aa22bb"));
    db.prepare("INSERT INTO rooms VALUES(1,?,1,16,16,?,?)").run(
      "Kept",
      JSON.stringify(grid),
      "2026-01-01",
    );
    db.close();
    const store = openDatabase(file);
    A.equal(store.get("SELECT count(*) AS n FROM users").n, 1);
    const room = store.get("SELECT * FROM rooms");
    A.equal(S.readCanvas(room).state[200], "#aa22bb");
    A.equal(room.visibility, "public");
    A.equal(store.get("PRAGMA integrity_check").integrity_check, "ok");
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test("origin, CSRF, secure cookies and legacy bearer rejection", async (t) => {
  const f = await fixture(t),
    user = await f.register("owner");
  A.match(user.cookie, /pixel_session=/);
  A.equal(
    (
      await f.request("/api/rooms", "POST", { name: "x" }, user, {
        "X-CSRF-Token": "wrong",
      })
    ).status,
    403,
  );
  A.equal(
    (
      await f.request(
        "/api/register",
        "POST",
        { username: "evil", password: "long enough password" },
        null,
        { Origin: "https://evil.test" },
      )
    ).status,
    403,
  );
  A.equal(
    (
      await f.request("/api/rooms", "POST", { name: "x" }, null, {
        Authorization: "Bearer forged",
      })
    ).status,
    401,
  );
  A.equal((await f.request("/api/session", "GET")).body.user, null);
  A.equal(
    (
      await f.request("/api/login", "POST", {
        username: "owner",
        password: "wrong",
      })
    ).body.error,
    "Username or password is incorrect.",
  );
  A.equal(
    (
      await f.request("/api/login", "POST", {
        username: "nobody",
        password: "wrong",
      })
    ).body.error,
    "Username or password is incorrect.",
  );
  const secure = createApplication({
    database: ":memory:",
    origin: "https://pixel.test",
    bcryptRounds: 4,
  });
  await secure.ready;
  await new Promise((resolve) => secure.server.listen(0, "127.0.0.1", resolve));
  try {
    const r = await fetch(
      "http://127.0.0.1:" + secure.server.address().port + "/api/register",
      {
        method: "POST",
        headers: {
          Origin: "https://pixel.test",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          username: "secure",
          password: "long enough password",
        }),
      },
    );
    A.match(
      r.headers.get("set-cookie"),
      /^__Host-pixel_session=.*HttpOnly; SameSite=Strict; Max-Age=604800; Secure$/,
    );
  } finally {
    await secure.close();
  }
});
test("private rooms, invite roles, owner controls and revocation", async (t) => {
  const f = await fixture(t),
    owner = await f.register("owner"),
    viewer = await f.register("viewer"),
    room = await f.room(owner, { visibility: "private" });
  A.equal((await f.request("/api/rooms/" + room.id)).status, 404);
  A.equal(
    (await f.request("/api/rooms/" + room.id, "GET", undefined, viewer)).status,
    404,
  );
  const inv = await f.request(
      `/api/rooms/${room.id}/invites`,
      "POST",
      { role: "viewer" },
      owner,
    ),
    token = inv.body.url.split("#invite=")[1];
  A.equal(
    (await f.request(`/api/rooms/${room.id}/join`, "POST", { token }, viewer))
      .status,
    200,
  );
  const s = await f.socket(viewer);
  A.equal(
    (await emit(s, "join_room", { roomId: room.id })).room.role,
    "viewer",
  );
  A.equal((await paint(s, room.id, [{ i: 0, color: "#ffffff" }])).status, 403);
  A.equal(
    (
      await f.request(
        "/api/rooms/" + room.id,
        "PATCH",
        { name: "stolen" },
        viewer,
      )
    ).status,
    403,
  );
  await f.request(
    `/api/rooms/${room.id}/members/${viewer.user.id}`,
    "DELETE",
    undefined,
    owner,
  );
  A.equal(
    (await f.request("/api/rooms/" + room.id, "GET", undefined, viewer)).status,
    404,
  );
  await f.request(`/api/rooms/${room.id}/invites`, "DELETE", undefined, owner);
  A.equal(
    (await f.request(`/api/rooms/${room.id}/join`, "POST", { token }, viewer))
      .status,
    404,
  );
});
test("server orders concurrent clients, idempotency and conditional undo", async (t) => {
  const f = await fixture(t),
    a = await f.register("artist_a"),
    b = await f.register("artist_b"),
    room = await f.room(a),
    sa = await f.socket(a),
    sb = await f.socket(b);
  await emit(sa, "join_room", { roomId: room.id });
  await emit(sb, "join_room", { roomId: room.id });
  const first = await paint(sa, room.id, [
    { i: 0, color: "#ff0000" },
    { i: 1, color: "#ff0000" },
  ]);
  A.equal(first.ok, true);
  await paint(sb, room.id, [{ i: 0, color: "#0000ff" }]);
  const undo = await emit(sa, "history", {
    roomId: room.id,
    operationId: randomUUID(),
    target: first.operationId,
  });
  A.equal(undo.changed, 1);
  let state = (await f.request("/api/rooms/" + room.id)).body;
  A.equal(state.state[0], "#0000ff");
  A.equal(state.state[1], null);
  const repeat = await emit(sa, "paint", {
    roomId: room.id,
    operationId: first.operationId,
    pixels: [{ i: 0, color: "#ffffff" }],
  });
  A.equal(repeat.duplicate, true);
  A.equal(
    (
      await emit(sb, "paint", {
        roomId: room.id,
        operationId: first.operationId,
        pixels: [{ i: 0, color: "#ffffff" }],
      })
    ).status,
    409,
  );
  const redo = await emit(sa, "history", {
    roomId: room.id,
    operationId: randomUUID(),
    target: undo.operationId,
  });
  A.equal(redo.changed, 1);
  state = (await f.request("/api/rooms/" + room.id)).body;
  A.equal(state.state[0], "#0000ff");
  A.equal(state.state[1], "#ff0000");
  const stale = await paint(sa, room.id, [
    { i: 0, color: "#ffffff", expected: "#ff0000" },
  ]);
  A.equal(stale.changed, 0);
});
test("malformed packets cannot crash or partially apply a batch", async (t) => {
  const f = await fixture(t),
    user = await f.register("owner"),
    room = await f.room(user),
    s = await f.socket(user);
  await emit(s, "join_room", { roomId: room.id });
  for (const packet of [
    null,
    [],
    {},
    { roomId: room.id, operationId: randomUUID(), pixels: [null] },
    {
      roomId: room.id,
      operationId: randomUUID(),
      pixels: [{ i: 0.5, color: "#ffffff" }],
    },
    {
      roomId: room.id,
      operationId: randomUUID(),
      pixels: [
        { i: 0, color: "#ffffff" },
        { i: 256, color: "#ffffff" },
      ],
    },
    {
      roomId: room.id,
      operationId: randomUUID(),
      pixels: [{ i: 0, color: "#fff" }],
    },
  ])
    A.equal((await emit(s, "paint", packet)).ok, false);
  const state = (await f.request("/api/rooms/" + room.id)).body;
  A.equal(state.revision, 0);
  A.equal(state.state[0], null);
  A.equal((await paint(s, room.id, [{ i: 0, color: "#abcdef" }])).ok, true);
  const guest = await f.socket();
  await emit(guest, "join_room", { roomId: room.id });
  A.equal((await paint(guest, room.id, [{ i: 0, color: null }])).status, 401);
});
test("logout revokes open sockets and locked rooms reject editors", async (t) => {
  const f = await fixture(t),
    a = await f.register("owner"),
    b = await f.register("editor"),
    room = await f.room(a),
    s = await f.socket(b);
  await emit(s, "join_room", { roomId: room.id });
  await f.request("/api/rooms/" + room.id, "PATCH", { locked: true }, a);
  A.equal((await paint(s, room.id, [{ i: 0, color: "#ffffff" }])).status, 403);
  const disconnected = new Promise((resolve) => s.once("disconnect", resolve));
  await f.request("/api/logout", "POST", {}, b);
  await disconnected;
  A.equal(
    (await f.request("/api/session", "GET", undefined, b)).body.user,
    null,
  );
  A.equal((await f.request("/api/rooms", "POST", {}, b)).status, 401);
});
test("acknowledged edits survive reopen; snapshots and gallery are bounded", async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pixel-durable-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "test.sqlite"),
    f = await fixture(t, file),
    user = await f.register("owner"),
    room = await f.room(user),
    s = await f.socket(user);
  await emit(s, "join_room", { roomId: room.id });
  await paint(s, room.id, [{ i: 5, color: "#aabbcc" }]);
  await f.request(
    `/api/rooms/${room.id}/snapshots`,
    "POST",
    { name: "First" },
    user,
  );
  await paint(s, room.id, [{ i: 5, color: null }]);
  const snapshots = await f.request(
    `/api/rooms/${room.id}/snapshots`,
    "GET",
    undefined,
    user,
  );
  A.equal(snapshots.body.length, 1);
  A.equal(
    (
      await f.request(
        `/api/rooms/${room.id}/snapshots/${snapshots.body[0].id}/restore`,
        "POST",
        {},
        user,
      )
    ).status,
    200,
  );
  const other = openDatabase(file);
  A.equal(
    S.readCanvas(other.get("SELECT * FROM rooms WHERE id=?", room.id)).state[5],
    "#aabbcc",
  );
  other.close();
  const gallery = (await f.request("/api/rooms")).body;
  A.equal(gallery.total, 1);
  A.equal("state_json" in gallery.rooms[0], false);
  A.equal("state" in gallery.rooms[0], false);
  A.equal((await f.request("/api/rooms?q=%25")).body.total, 0);
});

test("favorites never reveal private rooms to another account or guest", async (t) => {
  const f = await fixture(t),
    owner = await f.register("owner"),
    outsider = await f.register("outsider");
  const publicRoom = await f.room(owner),
    privateRoom = await f.room(owner, { visibility: "private" });
  const route = `/api/rooms?scope=favorites&ids=${publicRoom.id},${privateRoom.id}`;
  A.equal((await f.request(route)).body.total, 1);
  A.equal((await f.request(route, "GET", undefined, outsider)).body.total, 1);
  A.equal((await f.request(route, "GET", undefined, owner)).body.total, 2);
  A.equal((await f.request("/api/rooms?scope=favorites")).body.total, 0);
  A.equal(
    (await f.request("/api/rooms?scope=favorites&ids=__proto__")).status,
    400,
  );
  A.equal(
    (await f.request(`/api/rooms/${privateRoom.id}/preview.svg`)).status,
    404,
  );
});
test("socket handshake rejects another origin and missing CSRF identity binding", async (t) => {
  const f = await fixture(t),
    user = await f.register("owner");
  for (const headers of [
    { Origin: "https://evil.test", Cookie: user.cookie },
    { Origin: origin, Cookie: user.cookie },
  ]) {
    const socket = io(f.base, {
      transports: ["websocket"],
      reconnection: false,
      timeout: 1500,
      extraHeaders: headers,
    });
    const failed = await new Promise((resolve) => {
      socket.once("connect", () => resolve(false));
      socket.once("connect_error", () => resolve(true));
    });
    socket.disconnect();
    A.equal(failed, true);
  }
});
test("expired sessions stop HTTP and already-connected socket mutations", async (t) => {
  const f = await fixture(t),
    user = await f.register("owner"),
    room = await f.room(user),
    s = await f.socket(user);
  await emit(s, "join_room", { roomId: room.id });
  f.store.run("UPDATE sessions SET expires_at=0");
  A.equal((await paint(s, room.id, [{ i: 0, color: "#ffffff" }])).status, 401);
  A.equal((await f.request("/api/rooms", "POST", {}, user)).status, 401);
  A.equal((await f.request("/api/rooms/" + room.id)).body.revision, 0);
});
test("128-square conditional fills are one durable operation", async (t) => {
  const f = await fixture(t),
    user = await f.register("owner"),
    room = await f.room(user, { width: 128, height: 128 }),
    s = await f.socket(user);
  await emit(s, "join_room", { roomId: room.id });
  const result = await paint(
    s,
    room.id,
    Array.from({ length: 16384 }, (_, i) => ({
      i,
      color: "#abcdef",
      expected: null,
    })),
  );
  A.equal(result.ok, true);
  A.equal(result.changed, 16384);
  const saved = (await f.request("/api/rooms/" + room.id)).body;
  A.equal(saved.revision, 1);
  A.ok(saved.state.every((c) => c === "#abcdef"));
});
test("password changes invalidate previous sessions and old credentials", async (t) => {
  const f = await fixture(t),
    user = await f.register("owner");
  A.equal(
    (
      await f.request(
        "/api/account/password",
        "POST",
        { currentPassword: "incorrect", password: "replacement password" },
        user,
      )
    ).status,
    403,
  );
  A.equal(
    (
      await f.request(
        "/api/account/password",
        "POST",
        {
          currentPassword: "correct horse battery",
          password: "replacement password",
        },
        user,
      )
    ).status,
    200,
  );
  A.equal(
    (await f.request("/api/session", "GET", undefined, user)).body.user,
    null,
  );
  A.equal(
    (
      await f.request("/api/login", "POST", {
        username: "owner",
        password: "correct horse battery",
      })
    ).status,
    401,
  );
  A.equal(
    (
      await f.request("/api/login", "POST", {
        username: "owner",
        password: "replacement password",
      })
    ).status,
    200,
  );
});
test("snapshot retention, pagination, literal search and ownership boundaries", async (t) => {
  const f = await fixture(t),
    owner = await f.register("owner"),
    other = await f.register("other"),
    room = await f.room(owner, { name: "Literal 100% art" });
  for (let i = 0; i < 10; i++)
    A.equal(
      (
        await f.request(
          `/api/rooms/${room.id}/snapshots`,
          "POST",
          { name: "Version " + i },
          owner,
        )
      ).status,
      201,
    );
  A.equal(
    (
      await f.request(
        `/api/rooms/${room.id}/snapshots`,
        "GET",
        undefined,
        owner,
      )
    ).body.length,
    8,
  );
  A.equal(
    (
      await f.request(
        `/api/rooms/${room.id}/snapshots`,
        "GET",
        undefined,
        other,
      )
    ).status,
    403,
  );
  A.equal(
    (await f.request(`/api/rooms/${room.id}`, "DELETE", undefined, other))
      .status,
    403,
  );
  for (let i = 0; i < 13; i++)
    f.domain.create(owner.user, { name: "Extra " + i, width: 16, height: 16 });
  const first = (await f.request("/api/rooms")).body,
    next = (await f.request("/api/rooms?page=2")).body;
  A.equal(first.rooms.length, 12);
  A.equal(next.rooms.length, 2);
  A.equal(first.pages, 2);
  A.equal((await f.request("/api/rooms?q=%25")).body.total, 1);
});
test("authentication floods have bounded work and explicit retry responses", async (t) => {
  const f = await fixture(t);
  for (let i = 0; i < 12; i++)
    A.equal(
      (
        await f.request("/api/login", "POST", {
          username: "unknown",
          password: "incorrect",
        })
      ).status,
      401,
    );
  const denied = await f.request("/api/login", "POST", {
    username: "unknown",
    password: "incorrect",
  });
  A.equal(denied.status, 429);
  A.equal(denied.headers.get("retry-after"), "60");
});

test("missing acknowledgements still consume the socket flood budget", async (t) => {
  const f = await fixture(t),
    user = await f.register("owner"),
    s = await f.socket(user);
  const disconnected = new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error("Flood connection remained open")),
      2500,
    );
    s.once("disconnect", () => {
      clearTimeout(timeout);
      resolve();
    });
  });
  for (let i = 0; i < 42; i++) s.emit("join_room", { roomId: 1 });
  await disconnected;
  A.equal((await f.request("/api/health")).status, 200);
});
