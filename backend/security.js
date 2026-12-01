"use strict";
const crypto = require("node:crypto");
const { isIP } = require("node:net");
class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function assert(ok, message = "Invalid request", status = 400) {
  if (!ok) throw new Problem(status, message);
}
function object(value) {
  assert(value && typeof value === "object" && !Array.isArray(value));
  return value;
}
function text(value, max, min = 0) {
  assert(typeof value === "string", "Expected text");
  const s = value.trim();
  assert(
    s.length >= min &&
      s.length <= max &&
      !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(s),
    "Invalid text length or characters",
  );
  return s;
}
function integer(value, min, max) {
  assert(
    Number.isSafeInteger(value) && value >= min && value <= max,
    "Invalid integer",
  );
  return value;
}
function id(value) {
  assert(
    (typeof value === "number" || typeof value === "string") &&
      /^[1-9]\d{0,8}$/.test(String(value)),
    "Invalid identifier",
  );
  return Number(value);
}
function operationId(value) {
  assert(
    typeof value === "string" && /^[a-f0-9-]{36}$/.test(value),
    "Invalid operation identifier",
  );
  return value;
}
function color(value) {
  assert(
    value === null ||
      (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)),
    "Invalid color",
  );
  return value === null ? null : value.toLowerCase();
}
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");
const randomToken = () => crypto.randomBytes(32).toString("hex");
const csrfFor = (token) =>
  crypto.createHmac("sha256", token).update("pixel-art-csrf-v1").digest("hex");
function same(a, b) {
  return (
    typeof a === "string" &&
    typeof b === "string" &&
    Buffer.byteLength(a) === Buffer.byteLength(b) &&
    crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))
  );
}
function cookieToken(header, name) {
  if (typeof header !== "string" || header.length > 8192) return null;
  const matches = header
    .split(";")
    .map((x) => x.trim())
    .filter((x) => x.startsWith(name + "="));
  if (matches.length !== 1) return null;
  const token = matches[0].slice(name.length + 1);
  return /^[a-f0-9]{64}$/.test(token) ? token : null;
}
function clientIp(req) {
  const remote = req.socket.remoteAddress || "";
  const forwarded = req.headers["x-real-ip"];
  return ["", "127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(remote) &&
    typeof forwarded === "string" &&
    isIP(forwarded)
    ? forwarded
    : remote;
}
class Limiter {
  constructor(capacity = 4096) {
    this.buckets = new Map();
    this.capacity = capacity;
  }
  allow(key, maximum, window = 60000, cost = 1) {
    const now = Date.now();
    if (this.buckets.size >= this.capacity)
      for (const [k, b] of this.buckets)
        if (b.until <= now) this.buckets.delete(k);
    let b = this.buckets.get(key);
    if (!b || b.until <= now) {
      if (!b && this.buckets.size >= this.capacity) return false;
      b = { count: 0, until: now + window };
      this.buckets.set(key, b);
    }
    b.count += cost;
    return b.count <= maximum;
  }
}
// Store adapter keeps HTTP source bookkeeping bounded, including during floods.
class HttpRateStore {
  localKeys = true;
  constructor(capacity = 4096) {
    this.limiter = new Limiter(capacity);
  }
  init(options) {
    this.windowMs = options.windowMs;
  }
  async increment(key) {
    assert(
      this.limiter.allow(key, Number.MAX_SAFE_INTEGER, this.windowMs),
      "Too many requests. Please try again later.",
      429,
    );
    const bucket = this.limiter.buckets.get(key);
    return { totalHits: bucket.count, resetTime: new Date(bucket.until) };
  }
  async decrement(key) {
    const bucket = this.limiter.buckets.get(key);
    if (bucket) bucket.count = Math.max(0, bucket.count - 1);
  }
  async resetKey(key) {
    this.limiter.buckets.delete(key);
  }
  shutdown() {
    this.limiter.buckets.clear();
  }
}
function readCanvas(room) {
  const length = integer(room.width, 16, 128) * integer(room.height, 16, 128);
  let state, versions;
  try {
    state = JSON.parse(room.state_json || "null");
  } catch {
    state = null;
  }
  if (Array.isArray(state) && Array.isArray(state[0])) state = state.flat();
  if (!Array.isArray(state) || state.length !== length)
    state = Array(length).fill(null);
  state = state.map((c) =>
    c === null || (typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c))
      ? c
      : null,
  );
  try {
    versions = JSON.parse(room.versions_json || "null");
  } catch {
    versions = null;
  }
  if (!Array.isArray(versions) || versions.length !== length)
    versions = Array(length).fill(0);
  return { state, versions };
}
module.exports = {
  Problem,
  assert,
  object,
  text,
  integer,
  id,
  operationId,
  color,
  hash,
  randomToken,
  csrfFor,
  same,
  cookieToken,
  clientIp,
  Limiter,
  HttpRateStore,
  readCanvas,
};
