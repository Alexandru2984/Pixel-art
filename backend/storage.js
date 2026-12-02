"use strict";
const { DatabaseSync } = require("node:sqlite");
const { mkdirSync, chmodSync } = require("node:fs");
const path = require("node:path");
const SCHEMA_VERSION = 3;
function openDatabase(filename) {
  if (filename !== ":memory:")
    mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(filename);
  if (db.prepare("PRAGMA user_version").get().user_version > SCHEMA_VERSION) {
    db.close();
    throw new Error("This application cannot open a newer database schema");
  }
  db.exec(
    "PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;",
  );
  db.exec(`CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT,username TEXT UNIQUE NOT NULL,password_hash TEXT NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS rooms(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,owner_id INTEGER REFERENCES users(id),width INTEGER NOT NULL,height INTEGER NOT NULL,state_json TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);`);
  const columns = new Set(
    db
      .prepare("PRAGMA table_info(rooms)")
      .all()
      .map((row) => row.name),
  );
  const additions = {
    description: "TEXT NOT NULL DEFAULT ''",
    visibility: "TEXT NOT NULL DEFAULT 'public'",
    collaboration: "TEXT NOT NULL DEFAULT 'open'",
    locked: "INTEGER NOT NULL DEFAULT 0",
    revision: "INTEGER NOT NULL DEFAULT 0",
    versions_json: "TEXT",
    updated_at: "TEXT NOT NULL DEFAULT ''",
    layers_json: "TEXT",
    layers_revision: "INTEGER NOT NULL DEFAULT 0",
    history_epoch: "INTEGER NOT NULL DEFAULT 0",
    animation_json: "TEXT",
    frames_count: "INTEGER NOT NULL DEFAULT 1",
  };
  for (const [name, type] of Object.entries(additions))
    if (!columns.has(name))
      db.exec(`ALTER TABLE rooms ADD COLUMN ${name} ${type}`);
  db.exec(`CREATE INDEX IF NOT EXISTS rooms_owner ON rooms(owner_id);
    CREATE INDEX IF NOT EXISTS rooms_updated ON rooms(updated_at,id);
    CREATE INDEX IF NOT EXISTS users_lower_name ON users(lower(username));
    CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires_at INTEGER NOT NULL,created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
    CREATE TABLE IF NOT EXISTS members(room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,role TEXT NOT NULL CHECK(role IN ('editor','viewer')),PRIMARY KEY(room_id,user_id));
    CREATE TABLE IF NOT EXISTS invites(token_hash TEXT PRIMARY KEY,room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,role TEXT NOT NULL CHECK(role IN ('editor','viewer')),expires_at INTEGER NOT NULL,uses INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS operations(id TEXT PRIMARY KEY,room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,revision INTEGER NOT NULL,changes_json TEXT NOT NULL,undone INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS operations_room ON operations(room_id,revision DESC);
    CREATE TABLE IF NOT EXISTS snapshots(id INTEGER PRIMARY KEY AUTOINCREMENT,room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,name TEXT NOT NULL,state_json TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS layer_actions(id TEXT PRIMARY KEY,room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,request_hash TEXT NOT NULL,revision INTEGER NOT NULL,focus_id TEXT,created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS layer_actions_room ON layer_actions(room_id,revision DESC);`);
  for (const [table, column, type] of [
    ["operations", "layer_id", "TEXT NOT NULL DEFAULT 'base'"],
    ["snapshots", "layers_json", "TEXT"],
    ["snapshots", "animation_json", "TEXT"],
    ["operations", "frame_id", "TEXT NOT NULL DEFAULT 'base'"],
    ["layer_actions", "frame_focus_id", "TEXT"],
  ]) {
    if (
      !db
        .prepare(`PRAGMA table_info(${table})`)
        .all()
        .some((c) => c.name === column)
    )
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
  db.exec(`PRAGMA user_version=${SCHEMA_VERSION}`);
  if (filename !== ":memory:") chmodSync(filename, 0o600);
  return {
    db,
    get: (sql, ...args) => db.prepare(sql).get(...args),
    all: (sql, ...args) => db.prepare(sql).all(...args),
    run: (sql, ...args) => db.prepare(sql).run(...args),
    transaction(fn) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = fn();
        db.exec("COMMIT");
        return result;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    close() {
      db.close();
    },
  };
}
module.exports = { openDatabase, SCHEMA_VERSION };
