"use strict";
const express = require("express");
const http = require("node:http");
const path = require("node:path");
const { existsSync, readFileSync } = require("node:fs");
const bcrypt = require("bcrypt");
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const { openDatabase } = require("./storage");
const { createDomain } = require("./domain");
const { attachRealtime } = require("./realtime");
const S = require("./security");
const L = require("./layers");
const A = require("./animation");
const {
  assert,
  object,
  text,
  integer,
  id,
  color,
  hash,
  randomToken,
  csrfFor,
  same,
  cookieToken,
  clientIp,
  readCanvas,
  Problem,
} = S;

function createApplication(options = {}) {
  const origin =
      options.origin ||
      process.env.PUBLIC_ORIGIN ||
      "https://pixelart.micutu.com",
    url = new URL(origin);
  assert(
    url.origin === origin &&
      !url.username &&
      !url.password &&
      ["http:", "https:"].includes(url.protocol),
    "Invalid PUBLIC_ORIGIN",
  );
  assert(
    process.env.NODE_ENV !== "production" || url.protocol === "https:",
    "Production requires HTTPS",
  );
  const secure = url.protocol === "https:",
    cookieName = secure ? "__Host-pixel_session" : "pixel_session";
  const store = openDatabase(
    options.database ||
      process.env.DATABASE_PATH ||
      path.join(__dirname, "database.sqlite"),
  );
  const domain = createDomain(store, options.maxRooms || 500),
    app = express();
  app.disable("x-powered-by");
  const server = http.createServer(
    { maxHeaderSize: 16384, requestTimeout: 15000, headersTimeout: 10000 },
    app,
  );
  server.maxConnections = 256;
  const limiter = new S.Limiter(),
    httpRateStore = new S.HttpRateStore();
  let closing = false,
    passwordWork = 0,
    dummyHash;
  const rounds = options.bcryptRounds || 12,
    ready = bcrypt.hash(randomToken(), rounds).then((value) => {
      dummyHash = value;
    });
  const rate = (req, key, max, window) =>
    assert(
      limiter.allow(`${key}:${clientIp(req)}`, max, window),
      "Too many requests. Please try again later.",
      429,
    );
  const cookie = (token, age = 604800) =>
    `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? "; Secure" : ""}`;
  function session(req) {
    const raw = cookieToken(req.headers.cookie, cookieName);
    const row =
      raw &&
      store.get(
        "SELECT s.*,u.username FROM sessions s JOIN users u ON u.id=s.user_id WHERE token_hash=? AND expires_at>?",
        hash(raw),
        Date.now(),
      );
    return row
      ? {
          user: { id: row.user_id, username: row.username },
          hash: row.token_hash,
          csrf: csrfFor(raw),
        }
      : null;
  }
  function requireUser(req) {
    const s = session(req);
    assert(s, "Please sign in again.", 401);
    return s;
  }
  function requireOrigin(req) {
    assert(req.headers.origin === origin, "Origin is not allowed", 403);
    assert(
      !req.headers["sec-fetch-site"] ||
        ["same-origin", "none"].includes(req.headers["sec-fetch-site"]),
      "Cross-site request rejected",
      403,
    );
  }
  function mutate(req) {
    requireOrigin(req);
    const s = requireUser(req);
    assert(
      same(req.headers["x-csrf-token"], s.csrf),
      "Refresh your session and try again.",
      403,
    );
    return s;
  }
  const realtime = attachRealtime(server, {
      origin,
      session,
      limiter,
      domain,
      isClosing: () => closing,
    }),
    { io, refresh } = realtime;
  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Content-Security-Policy": `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ${url.protocol === "https:" ? "wss:" : "ws:"}//${url.host} https://analytics.micutu.com; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'`,
    });
    if (req.path.startsWith("/api/"))
      res.set({
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
      });
    if (req.path.startsWith("/room/") || req.path === "/auth")
      res.set("X-Robots-Tag", "noindex, nofollow");
    next();
  });
  app.use(
    rateLimit({
      windowMs: 60000,
      limit: 600,
      store: httpRateStore,
      keyGenerator: (req) => ipKeyGenerator(clientIp(req)),
      standardHeaders: "draft-8",
      legacyHeaders: false,
      handler: (_req, res) => {
        res.set("Cache-Control", "no-store").status(429).json({
          error: "Too many requests. Please try again later.",
        });
      },
    }),
  );
  app.use("/api", (req, _res, next) => {
    try {
      assert(!closing, "Restart in progress", 503);
      rate(req, "http", 240);
      next();
    } catch (e) {
      next(e);
    }
  });
  app.use(express.json({ limit: "1mb", strict: true }));
  app.get("/api/health", (_req, res) => {
    store.get("SELECT 1");
    res.json({ status: "ok", version: "2.2.0" });
  });
  app.get("/api/session", (req, res) => {
    const s = session(req);
    res.json({ user: s?.user || null, csrf: s?.csrf || null });
  });
  async function authenticate(req, res, registering) {
    requireOrigin(req);
    rate(req, "auth", 12);
    if (registering) rate(req, "register", 4, 3600000);
    const b = object(req.body),
      username = text(b.username, 24, 3).toLowerCase();
    assert(
      /^[a-z0-9_-]+$/.test(username),
      "Use 3–24 letters, numbers, underscores or hyphens.",
    );
    assert(
      typeof b.password === "string" &&
        Buffer.byteLength(b.password) <= 72 &&
        b.password.length >= (registering ? 10 : 1),
      "Use a password of at least 10 characters and at most 72 bytes.",
    );
    assert(passwordWork < 4, "Sign-in is busy. Please try again.", 429);
    passwordWork++;
    try {
      await ready;
      let user = store.get(
        "SELECT * FROM users WHERE lower(username)=?",
        username,
      );
      if (registering) {
        const digest = await bcrypt.hash(b.password, rounds);
        assert(!user, "That username is unavailable.", 409);
        try {
          const result = store.run(
            "INSERT INTO users(username,password_hash) VALUES(?,?)",
            username,
            digest,
          );
          user = { id: Number(result.lastInsertRowid), username };
        } catch (e) {
          if (e.code?.includes("CONSTRAINT"))
            throw new Problem(409, "That username is unavailable.");
          throw e;
        }
      } else {
        const valid = await bcrypt.compare(
          b.password,
          user?.password_hash || dummyHash,
        );
        assert(valid && user, "Username or password is incorrect.", 401);
      }
      const raw = randomToken(),
        now = Date.now();
      store.transaction(() => {
        store.run("DELETE FROM sessions WHERE expires_at<=?", now);
        store.run(
          "DELETE FROM sessions WHERE user_id=? AND token_hash NOT IN (SELECT token_hash FROM sessions WHERE user_id=? ORDER BY created_at DESC LIMIT 7)",
          user.id,
          user.id,
        );
        store.run(
          "INSERT INTO sessions VALUES(?,?,?,?)",
          hash(raw),
          user.id,
          now + 604800000,
          now,
        );
      });
      res.set("Set-Cookie", cookie(raw)).json({
        user: { id: user.id, username: user.username },
        csrf: csrfFor(raw),
      });
    } finally {
      passwordWork--;
    }
  }
  app.post("/api/register", (req, res) => authenticate(req, res, true));
  app.post("/api/login", (req, res) => authenticate(req, res, false));
  function signOut(res, s, all) {
    store.run(
      all
        ? "DELETE FROM sessions WHERE user_id=?"
        : "DELETE FROM sessions WHERE token_hash=?",
      all ? s.user.id : s.hash,
    );
    io.in(all ? "user:" + s.user.id : "session:" + s.hash).disconnectSockets(
      true,
    );
    res.set("Set-Cookie", cookie("", 0)).json({ ok: true });
  }
  app.post("/api/logout", (req, res) => signOut(res, mutate(req), false));
  app.post("/api/logout-all", (req, res) => signOut(res, mutate(req), true));
  app.post("/api/account/password", async (req, res) => {
    const s = mutate(req);
    rate(req, "password", 5);
    const b = object(req.body);
    assert(
      typeof b.currentPassword === "string" &&
        Buffer.byteLength(b.currentPassword) <= 72,
    );
    assert(
      typeof b.password === "string" &&
        b.password.length >= 10 &&
        Buffer.byteLength(b.password) <= 72,
      "Use 10 or more characters (maximum 72 bytes).",
    );
    assert(passwordWork < 4, "Please try again shortly.", 429);
    passwordWork++;
    try {
      const user = store.get(
        "SELECT password_hash FROM users WHERE id=?",
        s.user.id,
      );
      assert(
        await bcrypt.compare(b.currentPassword, user.password_hash),
        "Current password is incorrect.",
        403,
      );
      const digest = await bcrypt.hash(b.password, rounds);
      assert(
        session(req)?.hash === s.hash,
        "Session expired. Please sign in again.",
        401,
      );
      store.run(
        "UPDATE users SET password_hash=? WHERE id=?",
        digest,
        s.user.id,
      );
      signOut(res, s, true);
    } finally {
      passwordWork--;
    }
  });
  app.get("/api/rooms", (req, res) => {
    const s = session(req),
      page = integer(Number(req.query.page || 1), 1, 100000),
      q = text(req.query.q || "", 80),
      scope = req.query.scope || "public",
      sort = req.query.sort || "updated";
    assert(
      ["public", "mine", "shared", "favorites"].includes(scope) &&
        ["updated", "newest", "name"].includes(sort),
    );
    if (!["public", "favorites"].includes(scope))
      assert(s, "Please sign in.", 401);
    let where =
      scope === "public"
        ? "r.visibility='public'"
        : scope === "mine"
          ? "r.owner_id=?"
          : "r.id IN (SELECT room_id FROM members WHERE user_id=?)";
    let params = [
      ...(["public", "favorites"].includes(scope) ? [] : [s.user.id]),
      "%" + q.replace(/[\\%_]/g, "\\$&") + "%",
    ];
    if (scope === "favorites") {
      const raw = text(req.query.ids || "", 600);
      const ids = raw ? [...new Set(raw.split(",").map(id))].slice(0, 60) : [];
      where = ids.length
        ? `(r.visibility='public' OR r.owner_id=? OR r.id IN (SELECT room_id FROM members WHERE user_id=?)) AND r.id IN (${ids.map(() => "?").join(",")})`
        : "0=1";
      params = ids.length
        ? [s?.user.id || 0, s?.user.id || 0, ...ids, params.at(-1)]
        : [params.at(-1)];
    }
    const filter = `${where} AND r.name LIKE ? ESCAPE '\\'`;
    const total = store.get(
      `SELECT count(*) AS n FROM rooms r WHERE ${filter}`,
      ...params,
    ).n;
    const rows = store.all(
      `SELECT r.id,r.name,r.description,r.owner_id,r.width,r.height,r.visibility,r.collaboration,r.locked,r.revision,r.updated_at,r.created_at,r.frames_count,u.username AS owner FROM rooms r LEFT JOIN users u ON u.id=r.owner_id WHERE ${filter} ORDER BY ${sort === "name" ? "r.name COLLATE NOCASE,r.id" : sort === "newest" ? "r.id DESC" : "r.updated_at DESC,r.id DESC"} LIMIT 12 OFFSET ?`,
      ...params,
      (page - 1) * 12,
    );
    res.json({
      rooms: rows.map((r) =>
        domain.meta({
          ...r,
          role: r.owner_id === s?.user.id ? "owner" : undefined,
        }),
      ),
      total,
      page,
      pages: Math.ceil(total / 12),
    });
  });
  app.post("/api/rooms", (req, res) => {
    const s = mutate(req);
    rate(req, "create", 20);
    res.status(201).json(domain.create(s.user, req.body));
  });
  app.get("/api/rooms/:id", (req, res) =>
    res.json(domain.state(domain.roomFor(req.params.id, session(req)?.user))),
  );
  function structureBudget(req, room) {
    domain.owned(room);
    rate(req, "layers", 60);
    assert(
      limiter.allow("structure:" + room.id, 60),
      "Layer controls are busy. Try again shortly.",
      429,
    );
    assert(
      limiter.allow(
        "structure-work",
        16777216,
        60000,
        room.width * room.height * L.layerLimit(room.width, room.height),
      ),
      "Project processing is busy. Try again shortly.",
      429,
    );
  }
  app.post("/api/rooms/:id/layers", (req, res) => {
    const s = mutate(req),
      r = domain.roomFor(req.params.id, s.user);
    structureBudget(req, r);
    const result = domain.layerAction(s.user, r, req.body);
    if (!result.duplicate) refresh(r.id);
    res.json(result);
  });
  app.post("/api/rooms/:id/project", (req, res) => {
    const s = mutate(req),
      r = domain.roomFor(req.params.id, s.user),
      b = object(req.body);
    structureBudget(req, r);
    const result = domain.replace(
      s.user,
      r,
      b,
      b.expectedRevision,
      "Before project import",
    );
    refresh(r.id);
    res.json(result);
  });
  app.post("/api/rooms/:id/frames", (req, res) => {
    const s = mutate(req),
      r = domain.roomFor(req.params.id, s.user);
    structureBudget(req, r);
    const result = domain.frameAction(s.user, r, req.body);
    if (!result.duplicate) refresh(r.id);
    res.json(result);
  });
  app.get("/api/rooms/:id/preview.svg", (req, res) => {
    const r = domain.roomFor(req.params.id, session(req)?.user),
      pixels = readCanvas(r).state,
      step = Math.max(1, Math.ceil(Math.max(r.width, r.height) / 32));
    let shapes = "";
    for (let y = 0; y < r.height; y += step)
      for (let x = 0; x < r.width; x += step) {
        const c = pixels[y * r.width + x];
        if (c)
          shapes += `<rect x="${x}" y="${y}" width="${step}" height="${step}" fill="${c}"/>`;
      }
    res
      .type("svg")
      .send(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r.width} ${r.height}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#e9e9ef"/>${shapes}</svg>`,
      );
  });
  app.patch("/api/rooms/:id", (req, res) => {
    const s = mutate(req),
      r = domain.roomFor(req.params.id, s.user);
    domain.owned(r);
    const b = object(req.body),
      name = text(b.name ?? r.name, 60, 1),
      description = text(b.description ?? r.description, 240),
      visibility = b.visibility ?? r.visibility,
      collaboration = b.collaboration ?? r.collaboration;
    assert(
      ["public", "private"].includes(visibility) &&
        ["open", "invite"].includes(collaboration),
    );
    assert(b.locked === undefined || typeof b.locked === "boolean");
    store.run(
      "UPDATE rooms SET name=?,description=?,visibility=?,collaboration=?,locked=?,updated_at=? WHERE id=?",
      name,
      description,
      visibility,
      collaboration,
      b.locked === undefined ? r.locked : Number(b.locked),
      new Date().toISOString(),
      r.id,
    );
    refresh(r.id);
    res.json(domain.meta(domain.roomFor(r.id, s.user)));
  });
  app.delete("/api/rooms/:id", (req, res) => {
    const s = mutate(req),
      r = domain.roomFor(req.params.id, s.user);
    domain.owned(r);
    store.run("DELETE FROM rooms WHERE id=?", r.id);
    refresh(r.id);
    res.json({ ok: true });
  });
  app.post("/api/rooms/:id/fork", (req, res) => {
    const s = mutate(req);
    rate(req, "create", 20);
    const r = domain.roomFor(req.params.id, s.user);
    res
      .status(201)
      .json(
        domain.create(
          s.user,
          { ...object(req.body), width: r.width, height: r.height },
          domain.state(r).state,
          A.read(r)[0].layers,
          A.read(r),
        ),
      );
  });
  app.post("/api/import", (req, res) => {
    const s = mutate(req);
    rate(req, "create", 20);
    const b = object(req.body);
    const p = A.project(b);
    res.status(201).json(domain.create(s.user, b, p.state, p.layers, p.frames));
  });
  app.get("/api/rooms/:id/members", (req, res) => {
    const s = requireUser(req),
      r = domain.roomFor(req.params.id, s.user);
    domain.owned(r);
    res.json(
      store.all(
        "SELECT m.user_id AS id,u.username,m.role FROM members m JOIN users u ON u.id=m.user_id WHERE m.room_id=?",
        r.id,
      ),
    );
  });
  app.delete("/api/rooms/:id/members/:userId", (req, res) => {
    const s = mutate(req),
      r = domain.roomFor(req.params.id, s.user);
    domain.owned(r);
    store.run(
      "DELETE FROM members WHERE room_id=? AND user_id=?",
      r.id,
      id(req.params.userId),
    );
    refresh(r.id);
    res.json({ ok: true });
  });
  app.post("/api/rooms/:id/invites", (req, res) => {
    const s = mutate(req),
      r = domain.roomFor(req.params.id, s.user);
    domain.owned(r);
    const role = object(req.body).role;
    assert(["editor", "viewer"].includes(role));
    const token = randomToken();
    store.run(
      "DELETE FROM invites WHERE expires_at<=? OR uses>=20",
      Date.now(),
    );
    assert(
      store.get("SELECT count(*) AS n FROM invites WHERE room_id=?", r.id).n <
        10,
      "Revoke old invitations first.",
      409,
    );
    store.run(
      "INSERT INTO invites(token_hash,room_id,role,expires_at) VALUES(?,?,?,?)",
      hash(token),
      r.id,
      role,
      Date.now() + 604800000,
    );
    res.status(201).json({
      url: `${origin}/room/${r.id}#invite=${token}`,
      role,
      expiresInDays: 7,
    });
  });
  app.delete("/api/rooms/:id/invites", (req, res) => {
    const s = mutate(req),
      r = domain.roomFor(req.params.id, s.user);
    domain.owned(r);
    store.run("DELETE FROM invites WHERE room_id=?", r.id);
    res.json({ ok: true });
  });
  app.post("/api/rooms/:id/join", (req, res) => {
    const s = mutate(req);
    rate(req, "invite", 20);
    const token = object(req.body).token;
    assert(typeof token === "string" && /^[a-f0-9]{64}$/.test(token));
    store.transaction(() => {
      const inv = store.get(
        "SELECT * FROM invites WHERE token_hash=? AND room_id=? AND expires_at>? AND uses<20",
        hash(token),
        id(req.params.id),
        Date.now(),
      );
      assert(inv, "Invitation expired or revoked.", 404);
      const r = store.get("SELECT owner_id FROM rooms WHERE id=?", inv.room_id);
      if (r.owner_id !== s.user.id) {
        assert(
          store.get(
            "SELECT count(*) AS n FROM members WHERE room_id=?",
            inv.room_id,
          ).n < 32 ||
            store.get(
              "SELECT 1 FROM members WHERE room_id=? AND user_id=?",
              inv.room_id,
              s.user.id,
            ),
          "Room membership is full.",
          409,
        );
        store.run(
          "INSERT INTO members(room_id,user_id,role) VALUES(?,?,?) ON CONFLICT(room_id,user_id) DO UPDATE SET role=CASE WHEN members.role='editor' THEN 'editor' ELSE excluded.role END",
          inv.room_id,
          s.user.id,
          inv.role,
        );
        store.run(
          "UPDATE invites SET uses=uses+1 WHERE token_hash=?",
          hash(token),
        );
      }
    });
    res.json(domain.state(domain.roomFor(req.params.id, s.user)));
  });
  app.get("/api/rooms/:id/snapshots", (req, res) => {
    const s = requireUser(req),
      r = domain.roomFor(req.params.id, s.user);
    domain.owned(r);
    res.json(
      store.all(
        "SELECT id,name,created_at AS createdAt FROM snapshots WHERE room_id=? ORDER BY id DESC",
        r.id,
      ),
    );
  });
  app.post("/api/rooms/:id/snapshots", (req, res) => {
    const s = mutate(req),
      r = domain.roomFor(req.params.id, s.user);
    domain.owned(r);
    const name = text(object(req.body).name, 60, 1);
    domain.checkpoint(s.user, r, name);
    res.status(201).json({ ok: true });
  });
  app.post("/api/rooms/:id/snapshots/:snapshotId/restore", (req, res) => {
    const s = mutate(req),
      r = domain.roomFor(req.params.id, s.user);
    domain.owned(r);
    const snapshot = store.get(
      "SELECT state_json,layers_json,animation_json FROM snapshots WHERE id=? AND room_id=?",
      id(req.params.snapshotId),
      r.id,
    );
    assert(snapshot, "Snapshot not found", 404);
    structureBudget(req, r);
    const result = domain.replace(
      s.user,
      r,
      {
        format: snapshot.animation_json
          ? "pixel-art-v3"
          : snapshot.layers_json
            ? "pixel-art-v2"
            : "pixel-art-v1",
        width: r.width,
        height: r.height,
        state: JSON.parse(snapshot.state_json),
        layers: snapshot.layers_json
          ? JSON.parse(snapshot.layers_json)
          : undefined,
        frames: snapshot.animation_json
          ? JSON.parse(snapshot.animation_json)
          : undefined,
      },
      object(req.body || {}).expectedRevision,
      "Before checkpoint restore",
      object(req.body || {}).projectVersion,
    );
    refresh(r.id);
    res.json(result);
  });
  const maintenance = setInterval(() => {
    try {
      store.run("DELETE FROM sessions WHERE expires_at<=?", Date.now());
      store.run("DELETE FROM invites WHERE expires_at<=?", Date.now());
      realtime.expire();
    } catch {
      console.error(JSON.stringify({ event: "maintenance_error" }));
    }
  }, 60000);
  maintenance.unref();
  const frontend =
    options.frontend ||
    process.env.FRONTEND_PATH ||
    path.join(__dirname, "../frontend/dist");
  app.use("/api", (_req, _res, next) =>
    next(new Problem(404, "API endpoint not found")),
  );
  app.get("/.well-known/security.txt", (_req, res) =>
    res.sendFile("security.txt", {
      root: path.join(frontend, ".well-known"),
      dotfiles: "deny",
    }),
  );
  app.use(
    express.static(frontend, {
      dotfiles: "deny",
      index: false,
      setHeaders(res, filename) {
        if (filename.includes("/assets/"))
          res.setHeader("Cache-Control", "public,max-age=31536000,immutable");
      },
    }),
  );
  app.get("/{*path}", (req, res) => {
    assert(!path.basename(req.path).includes("."), "Page not found", 404);
    res.set("Cache-Control", "no-cache");
    const index = path.join(frontend, "index.html");
    if (existsSync(index)) {
      const publicPath =
        req.path === "/demo"
          ? "/demo"
          : req.path === "/privacy"
            ? "/privacy"
            : "/";
      const title =
        publicPath === "/demo"
          ? "Create pixel art · Pixel Art Studio"
          : publicPath === "/privacy"
            ? "Privacy and your artwork · Pixel Art Studio"
            : "Pixel Art Studio — Small pixels. Big possibilities.";
      const html = readFileSync(index, "utf8")
        .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
        .replace(
          'rel="canonical" href="https://pixelart.micutu.com/"',
          `rel="canonical" href="https://pixelart.micutu.com${publicPath}"`,
        );
      res.type("html").send(html);
    } else res.status(503).send("Pixel Art Studio is preparing an update.");
  });
  app.use((error, _req, res, _next) => {
    options.reportError?.(error);
    const status =
      error instanceof Problem
        ? error.status
        : error.type === "entity.too.large"
          ? 413
          : error instanceof SyntaxError
            ? 400
            : 500;
    if (status === 500)
      console.error(
        JSON.stringify({
          event: "request_error",
          code: String(error.code || "INTERNAL").slice(0, 60),
        }),
      );
    if (status === 429) res.set("Retry-After", "60");
    res
      .set("Cache-Control", "no-store")
      .status(status)
      .json({
        error:
          error instanceof Problem
            ? error.message
            : status === 413
              ? "Request is too large."
              : status === 400
                ? "Invalid JSON request."
                : "The request could not be completed.",
      });
  });
  async function close() {
    closing = true;
    clearInterval(maintenance);
    httpRateStore.shutdown();
    await new Promise((resolve) => io.close(resolve));
    if (server.listening) await new Promise((resolve) => server.close(resolve));
    store.close();
  }
  return { app, server, io, store, domain, ready, close };
}
module.exports = { createApplication };
