import { test } from "node:test";
import A from "node:assert/strict";
import { makeTemplate } from "../src/templates.ts";
import {
  LIBRARY_KEY,
  DRAFT_KEY,
  readLibrary,
  saveDeviceProject,
  changeDeviceProject,
  openDeviceProject,
  persistLocalDraft,
} from "../src/deviceProjects.ts";
function memory() {
  const map = new Map();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, String(v)),
    map,
  };
}
test("device projects preserve editable frames through save, rename, duplicate and delete", async () => {
  const s = memory(),
    file = makeTemplate("campfire");
  const entry = await saveDeviceProject(file, null, s);
  A.deepEqual(readLibrary(s).entries[0].project, file);
  await changeDeviceProject(
    entry.id,
    readLibrary(s).raw,
    { kind: "rename", name: "A warm night" },
    s,
  );
  A.equal(readLibrary(s).entries[0].project.name, "A warm night");
  await changeDeviceProject(
    entry.id,
    readLibrary(s).raw,
    { kind: "duplicate" },
    s,
  );
  A.equal(readLibrary(s).entries.length, 2);
  A.notEqual(readLibrary(s).entries[0].id, entry.id);
  await changeDeviceProject(
    entry.id,
    readLibrary(s).raw,
    { kind: "delete" },
    s,
  );
  A.equal(readLibrary(s).entries.length, 1);
  A.equal(readLibrary(s).entries[0].project.frames.length, 4);
});
test("opening a new project archives the prior draft once before replacement", async () => {
  const s = memory(),
    first = makeTemplate("cozy-cat"),
    second = makeTemplate("tiny-robot");
  s.setItem(DRAFT_KEY, JSON.stringify(first));
  await openDeviceProject(second, s.getItem(DRAFT_KEY), s);
  A.deepEqual(readLibrary(s).entries[0].project, first);
  A.deepEqual(JSON.parse(s.getItem(DRAFT_KEY)), second);
  await openDeviceProject(first, s.getItem(DRAFT_KEY), s);
  await openDeviceProject(second, s.getItem(DRAFT_KEY), s);
  A.equal(readLibrary(s).entries.length, 2);
});
test("slot and byte quotas reject replacements while keeping the active draft", async () => {
  const s = memory();
  for (let i = 0; i < 8; i++)
    await saveDeviceProject(
      { ...makeTemplate("cozy-cat"), name: "Cat " + i },
      readLibrary(s).raw,
      s,
    );
  const old = JSON.stringify(makeTemplate("pine-island"));
  s.setItem(DRAFT_KEY, old);
  const before = s.getItem(LIBRARY_KEY);
  await A.rejects(
    openDeviceProject(makeTemplate("campfire"), old, s),
    /8 projects/,
  );
  A.equal(s.getItem(DRAFT_KEY), old);
  A.equal(s.getItem(LIBRARY_KEY), before);
  const large = memory(),
    state = Array(16384).fill("#abcdef");
  const file = {
    format: "pixel-art-v2",
    name: "Large",
    width: 128,
    height: 128,
    state,
    layers: Array.from({ length: 4 }, (_, i) => ({
      id: i ? "00000000-0000-4000-8000-" + String(i).padStart(12, "0") : "base",
      name: "Layer " + i,
      visible: true,
      locked: false,
      state,
    })),
  };
  for (let i = 0; i < 3; i++)
    await saveDeviceProject(file, readLibrary(large).raw, large);
  const stable = large.getItem(LIBRARY_KEY);
  await A.rejects(
    saveDeviceProject(file, readLibrary(large).raw, large),
    /3 MB/,
  );
  A.equal(large.getItem(LIBRARY_KEY), stable);
});
test("corrupt storage and quota failures do not erase old projects or a current draft", async () => {
  const s = memory();
  s.setItem(LIBRARY_KEY, "{broken");
  const old = JSON.stringify(makeTemplate("cozy-cat"));
  s.setItem(DRAFT_KEY, old);
  A.ok(readLibrary(s).error);
  await A.rejects(
    openDeviceProject(makeTemplate("campfire"), old, s),
    /damaged/,
  );
  A.equal(s.getItem(LIBRARY_KEY), "{broken");
  A.equal(s.getItem(DRAFT_KEY), old);
  const full = memory();
  full.setItem(DRAFT_KEY, old);
  const failing = {
    getItem: full.getItem,
    setItem() {
      throw Error("quota");
    },
  };
  await A.rejects(
    openDeviceProject(makeTemplate("tiny-robot"), old, failing),
    /storage/,
  );
  A.equal(full.getItem(DRAFT_KEY), old);
  const draftFail = {
    getItem: full.getItem,
    setItem(k, v) {
      if (k === DRAFT_KEY) throw Error("quota");
      full.setItem(k, v);
    },
  };
  await A.rejects(
    openDeviceProject(makeTemplate("tiny-robot"), old, draftFail),
    /storage/,
  );
  A.equal(full.getItem(DRAFT_KEY), old);
  A.equal(readLibrary(full).entries.length, 1);
  const bad = memory();
  bad.setItem(DRAFT_KEY, "{broken");
  await A.rejects(
    openDeviceProject(makeTemplate("cozy-cat"), "{broken", bad),
    /damaged/,
  );
  A.equal(bad.getItem(DRAFT_KEY), "{broken");
});
test("stale tab actions and autosaves cannot replace a newer visible draft", async () => {
  const s = memory(),
    old = JSON.stringify(makeTemplate("cozy-cat"));
  s.setItem(DRAFT_KEY, old);
  await openDeviceProject(makeTemplate("tiny-robot"), old, s);
  const newer = s.getItem(DRAFT_KEY);
  await A.rejects(
    openDeviceProject(makeTemplate("campfire"), old, s),
    /another tab/,
  );
  A.throws(
    () => persistLocalDraft(makeTemplate("campfire"), old, s),
    /another tab/,
  );
  A.equal(s.getItem(DRAFT_KEY), newer);
  const stale = readLibrary(s).raw;
  await saveDeviceProject(makeTemplate("campfire"), stale, s);
  await A.rejects(
    changeDeviceProject(
      readLibrary(s).entries[0].id,
      stale,
      { kind: "delete" },
      s,
    ),
    /another tab/,
  );
  A.equal(readLibrary(s).entries.length, 2);
});
test("unavailable storage and malformed entry metadata fail closed", async () => {
  A.ok(
    readLibrary({
      getItem() {
        throw Error("denied");
      },
      setItem() {},
    }).error,
  );
  const s = memory();
  await saveDeviceProject(makeTemplate("cozy-cat"), null, s);
  const entry = readLibrary(s).entries[0];
  for (const value of [
    { version: 2, entries: [] },
    { version: 1, entries: [entry, entry] },
    { version: 1, entries: [{ ...entry, id: "__proto__" }] },
    { version: 1, entries: [{ ...entry, updatedAt: "garbage" }] },
  ]) {
    s.setItem(LIBRARY_KEY, JSON.stringify(value));
    A.ok(readLibrary(s).error);
  }
});
