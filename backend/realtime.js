"use strict";
const { Server } = require("socket.io");
const {
  assert,
  object,
  id,
  integer,
  text,
  same,
  clientIp,
  Problem,
} = require("./security");
const { randomUUID } = require("node:crypto");
const { layerLimit } = require("./layers");
function attachRealtime(
  server,
  { origin, session, limiter, domain, isClosing },
) {
  const live = new Map();
  const io = new Server(server, {
    maxHttpBufferSize: 1280000,
    pingTimeout: 15000,
    connectTimeout: 10000,
    serveClient: false,
    cors: { origin, credentials: true },
    allowRequest: (req, done) =>
      done(
        null,
        !isClosing() &&
          (req.headers.origin === origin ||
            (!req.headers.origin &&
              req.headers["sec-fetch-site"] === "same-origin" &&
              req.headers.host === new URL(origin).host &&
              new URL(req.url, origin).searchParams.get("transport") ===
                "polling")) &&
          limiter.allow("connect:" + clientIp(req), 40),
      ),
  });
  io.use((socket, next) => {
    try {
      const s = session(socket.request);
      assert(io.engine.clientsCount <= 128, "Server is full", 503);
      assert(
        [...io.sockets.sockets.values()].filter(
          (x) => clientIp(x.request) === clientIp(socket.request),
        ).length < 12,
        "Too many connections",
        429,
      );
      if (s)
        assert(
          same(socket.handshake.auth?.csrf, s.csrf),
          "Refresh your session",
          403,
        );
      socket.data.sessionHash = s?.hash;
      socket.data.user = s?.user || null;
      next();
    } catch {
      next(new Error("Connection not authorized"));
    }
  });
  function data(roomId) {
    if (!live.has(roomId)) live.set(roomId, { users: new Map(), chat: [] });
    return live.get(roomId);
  }
  function broadcast(roomId, event, payload) {
    for (const socketId of io.sockets.adapter.rooms.get("room:" + roomId) ||
      []) {
      const peer = io.sockets.sockets.get(socketId);
      if (
        peer &&
        (peer.conn.writeBuffer.length > 8 ||
          (peer.conn.transport.socket?.bufferedAmount || 0) > 524288)
      )
        peer.disconnect(true);
    }
    io.to("room:" + roomId).emit(event, payload);
  }
  function presence(roomId) {
    const d = live.get(roomId);
    if (!d) return;
    io.to("room:" + roomId).emit("presence", [...d.users.values()]);
    if (!d.users.size) live.delete(roomId);
  }
  function leave(socket) {
    const old = socket.data.roomId;
    if (old) {
      live.get(old)?.users.delete(socket.id);
      socket.leave("room:" + old);
      socket.data.roomId = null;
      presence(old);
    }
  }
  function refresh(roomId) {
    for (const socket of io.sockets.sockets.values())
      if (socket.data.roomId === roomId) {
        if (
          socket.conn.writeBuffer.length > 8 ||
          (socket.conn.transport.socket?.bufferedAmount || 0) > 524288
        ) {
          socket.disconnect(true);
          continue;
        }
        try {
          socket.emit(
            "room_state",
            domain.state(domain.roomFor(roomId, session(socket.request)?.user)),
          );
        } catch {
          socket.emit("room_removed");
          leave(socket);
        }
      }
  }
  io.on("connection", (socket) => {
    if (socket.data.sessionHash) {
      socket.join("session:" + socket.data.sessionHash);
      socket.join("user:" + socket.data.user.id);
    }
    const handle = (name, max, fn) =>
      socket.on(name, (packet, ack) => {
        try {
          assert(!isClosing(), "Restart in progress", 503);
          assert(
            limiter.allow(
              "socket:" + name + ":" + clientIp(socket.request),
              max,
            ),
            "Slow down and try again.",
            429,
          );
          assert(typeof ack === "function", "Acknowledgement required");
          const current = session(socket.request);
          if (socket.data.sessionHash)
            assert(
              current?.hash === socket.data.sessionHash,
              "Session expired",
              401,
            );
          ack({ ok: true, ...fn(object(packet), current?.user || null) });
        } catch (e) {
          if (!(e instanceof Problem))
            console.error(
              JSON.stringify({ event: "socket_error", handler: name }),
            );
          if (typeof ack === "function")
            ack({
              ok: false,
              error: e instanceof Problem ? e.message : "The operation failed.",
              status: e.status || 500,
            });
          if (e.status === 401 || e.status === 429) socket.disconnect(true);
        }
      });
    handle("join_room", 40, (packet, user) => {
      const room = domain.roomFor(packet.roomId, user);
      assert(
        (live.get(room.id)?.users.size || 0) < 48 ||
          socket.data.roomId === room.id,
        "This room is full.",
        409,
      );
      leave(socket);
      socket.join("room:" + room.id);
      socket.data.roomId = room.id;
      const d = data(room.id);
      d.users.set(socket.id, {
        id: socket.id,
        username: user?.username || "Visitor",
        userId: user?.id || null,
      });
      socket.emit("room_state", domain.state(room));
      socket.emit("chat_history", d.chat);
      presence(room.id);
      return { room: domain.state(room) };
    });
    handle("paint", 900, (packet, user) => {
      assert(user, "Sign in to draw.", 401);
      assert(
        id(packet.roomId) === socket.data.roomId,
        "Join the room first.",
        403,
      );
      assert(
        Array.isArray(packet.pixels) &&
          packet.pixels.length > 0 &&
          packet.pixels.length <= 16384,
        "Invalid pixel batch",
      );
      assert(
        limiter.allow(
          "pixels:" + clientIp(socket.request),
          262144,
          60000,
          packet.pixels.length,
        ),
        "Pixel budget reached. Try again shortly.",
        429,
      );
      const room = domain.roomFor(packet.roomId, user);
      domain.editable(room);
      assert(
        limiter.allow(
          "drawing-work",
          33554432,
          60000,
          room.width * room.height * layerLimit(room.width, room.height),
        ),
        "Drawing is busy. Reconnect in a moment.",
        429,
      );
      const result = domain.paint(user, room, packet);
      if (!result.duplicate) broadcast(room.id, "painted", result);
      else
        socket.emit("room_state", domain.state(domain.roomFor(room.id, user)));
      return result;
    });
    handle("history", 120, (packet, user) => {
      assert(user, "Sign in to draw.", 401);
      assert(
        id(packet.roomId) === socket.data.roomId,
        "Join the room first.",
        403,
      );
      assert(typeof packet.target === "string", "Missing history target");
      const room = domain.roomFor(packet.roomId, user);
      domain.editable(room);
      assert(
        limiter.allow(
          "drawing-work",
          33554432,
          60000,
          room.width * room.height * layerLimit(room.width, room.height),
        ),
        "Drawing is busy. Reconnect in a moment.",
        429,
      );
      const result = domain.paint(user, room, packet, packet.target);
      if (!result.duplicate) broadcast(room.id, "painted", result);
      return result;
    });
    handle("cursor", 1800, (packet, user) => {
      const room = domain.roomFor(socket.data.roomId, user),
        x = integer(packet.x, 0, room.width - 1),
        y = integer(packet.y, 0, room.height - 1);
      socket.to("room:" + room.id).volatile.emit("cursor", {
        id: socket.id,
        x,
        y,
        username: user?.username || "Visitor",
      });
      return {};
    });
    handle("chat", 30, (packet, user) => {
      assert(user, "Sign in to chat.", 401);
      const room = domain.roomFor(socket.data.roomId, user),
        message = text(packet.text, 300, 1),
        d = data(room.id),
        entry = {
          id: randomUUID(),
          username: user.username,
          text: message,
          at: Date.now(),
        };
      d.chat.push(entry);
      if (d.chat.length > 50) d.chat.shift();
      broadcast(room.id, "chat_message", entry);
      return {};
    });
    socket.on("disconnect", () => leave(socket));
  });
  return {
    io,
    broadcast,
    refresh,
    expire() {
      for (const socket of io.sockets.sockets.values())
        if (socket.data.sessionHash && !session(socket.request))
          socket.disconnect(true);
    },
  };
}
module.exports = { attachRealtime };
