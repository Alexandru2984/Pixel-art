import { parseProject, projectFile } from "./editor.ts";
import type { Project } from "./editor.ts";

export const LIBRARY_KEY = "pixel-device-projects",
  DRAFT_KEY = "pixel-draft";
export const MAX_DEVICE_PROJECTS = 8,
  MAX_DEVICE_BYTES = 3000000;
type StoragePort = Pick<Storage, "getItem" | "setItem">;
export type DeviceProject = {
  id: string;
  createdAt: string;
  updatedAt: string;
  project: Project & { frames: NonNullable<Project["frames"]> };
};
export type DeviceLibrary = {
  entries: DeviceProject[];
  raw: string | null;
  error: string | null;
};
const bytes = (s: string) => new TextEncoder().encode(s).length;
const uuid = (id: unknown): id is string =>
  typeof id === "string" && /^[a-f0-9-]{36}$/.test(id);
function browserStorage(): StoragePort {
  try {
    return globalThis.localStorage;
  } catch {
    throw new Error(
      "Browser storage is unavailable. Download your project to keep it.",
    );
  }
}
function normalized(p: Project) {
  const project = projectFile(parseProject(p));
  if (bytes(JSON.stringify(project)) > 1000000)
    throw new Error("This project is larger than 1 MB. Download it instead.");
  return project;
}
function name(value: string) {
  const n = value.trim();
  if (
    !n ||
    n.length > 60 ||
    Array.from(n).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  )
    throw new Error("Use 1–60 characters for the project name.");
  return n;
}
export function readLibrary(storage?: StoragePort): DeviceLibrary {
  let raw: string | null = null;
  try {
    storage ||= browserStorage();
    raw = storage.getItem(LIBRARY_KEY);
    if (raw === null) return { entries: [], raw, error: null };
    if (bytes(raw) > MAX_DEVICE_BYTES) throw Error();
    const data = JSON.parse(raw);
    if (
      !data ||
      data.version !== 1 ||
      !Array.isArray(data.entries) ||
      data.entries.length > MAX_DEVICE_PROJECTS
    )
      throw Error();
    const seen = new Set<string>();
    const entries = data.entries.map((entry: DeviceProject) => {
      if (
        !entry ||
        !uuid(entry.id) ||
        seen.has(entry.id) ||
        typeof entry.createdAt !== "string" ||
        typeof entry.updatedAt !== "string" ||
        !Number.isFinite(Date.parse(entry.createdAt)) ||
        !Number.isFinite(Date.parse(entry.updatedAt))
      )
        throw Error();
      seen.add(entry.id);
      return {
        id: entry.id,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
        project: normalized(entry.project),
      };
    });
    return { entries, raw, error: null };
  } catch {
    return {
      entries: [],
      raw,
      error:
        "Device projects are unavailable or damaged. Existing browser data has been kept. You can still download projects from the editor.",
    };
  }
}
async function lock<T>(fn: () => T): Promise<T> {
  if (globalThis.navigator?.locks)
    return navigator.locks.request("pixel-art-device-projects", async () =>
      fn(),
    );
  return fn();
}
function writeLibrary(
  storage: StoragePort,
  before: DeviceLibrary,
  entries: DeviceProject[],
) {
  if (before.error) throw new Error(before.error);
  if (storage.getItem(LIBRARY_KEY) !== before.raw)
    throw new Error(
      "Device projects changed in another tab. Refresh the list and try again.",
    );
  if (entries.length > MAX_DEVICE_PROJECTS)
    throw new Error(
      "Your device library has 8 projects. Download and remove a saved copy to make space.",
    );
  const raw = JSON.stringify({ version: 1, entries });
  if (bytes(raw) > MAX_DEVICE_BYTES)
    throw new Error(
      "The device library has reached its 3 MB limit. Download and remove a saved copy to make space.",
    );
  try {
    storage.setItem(LIBRARY_KEY, raw);
  } catch {
    throw new Error(
      "Browser storage is full or unavailable. Your previous projects have been kept. Download this project instead.",
    );
  }
  if (storage.getItem(LIBRARY_KEY) !== raw)
    throw new Error(
      "Another tab changed device projects. Reopen the library before continuing.",
    );
}
function snapshot(project: Project): DeviceProject {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
    project: normalized(project),
  };
}
export async function saveDeviceProject(
  project: Project,
  expectedRaw: string | null,
  storage?: StoragePort,
) {
  return lock(() => {
    storage ||= browserStorage();
    const library = readLibrary(storage);
    if (library.raw !== expectedRaw)
      throw new Error(
        "Device projects changed in another tab. Refresh the list and try again.",
      );
    const entry = snapshot(project);
    writeLibrary(storage, library, [entry, ...library.entries]);
    return entry;
  });
}
export async function changeDeviceProject(
  id: string,
  expectedRaw: string | null,
  action:
    | { kind: "rename"; name: string }
    | { kind: "delete" }
    | { kind: "duplicate" },
  storage?: StoragePort,
) {
  return lock(() => {
    storage ||= browserStorage();
    const library = readLibrary(storage);
    if (library.raw !== expectedRaw || library.error)
      throw new Error(
        library.error ||
          "Device projects changed in another tab. Refresh the list and try again.",
      );
    const entry = library.entries.find((e) => e.id === id);
    if (!entry) throw new Error("That device project no longer exists.");
    let entries = library.entries;
    if (action.kind === "delete") entries = entries.filter((e) => e.id !== id);
    else if (action.kind === "rename")
      entries = entries.map((e) =>
        e.id === id
          ? {
              ...e,
              updatedAt: new Date().toISOString(),
              project: { ...e.project, name: name(action.name) },
            }
          : e,
      );
    else
      entries = [
        snapshot({
          ...entry.project,
          name: entry.project.name.slice(0, 55) + " copy",
        }),
        ...entries,
      ];
    writeLibrary(storage, library, entries);
  });
}
export function currentDraft(storage?: StoragePort) {
  return (storage || browserStorage()).getItem(DRAFT_KEY);
}
export async function openDeviceProject(
  project: Project,
  expectedDraft: string | null,
  storage?: StoragePort,
) {
  return lock(() => {
    storage ||= browserStorage();
    const next = JSON.stringify(normalized(project));
    const previous = storage.getItem(DRAFT_KEY);
    if (previous !== expectedDraft)
      throw new Error(
        "The local canvas changed in another tab. Review it before replacing it.",
      );
    if (previous && previous !== next) {
      let existing: Project;
      try {
        if (bytes(previous) > 1000000) throw Error();
        existing = JSON.parse(previous);
        normalized(existing);
      } catch {
        throw new Error(
          "The existing local draft is damaged. It has been kept; recover or export it before opening a different project.",
        );
      }
      const library = readLibrary(storage),
        canonical = JSON.stringify(normalized(existing));
      if (library.error) throw new Error(library.error);
      if (!library.entries.some((e) => JSON.stringify(e.project) === canonical))
        writeLibrary(storage, library, [
          snapshot(existing),
          ...library.entries,
        ]);
    }
    // Archive first. A quota failure may leave an extra safe copy, never a lost draft.
    if (storage.getItem(DRAFT_KEY) !== previous)
      throw new Error(
        "The local canvas changed in another tab. Reopen it before continuing.",
      );
    try {
      storage.setItem(DRAFT_KEY, next);
    } catch {
      throw new Error(
        "Browser storage is full or unavailable. The current local canvas has been kept. Download the new project instead.",
      );
    }
    if (storage.getItem(DRAFT_KEY) !== next)
      throw new Error(
        "Another tab changed the local canvas. Reopen it to check the latest saved version.",
      );
  });
}

export function persistLocalDraft(
  project: Project,
  expectedRaw: string | null,
  storage?: StoragePort,
) {
  const target = storage || browserStorage(),
    next = JSON.stringify(normalized(project));
  const previous = target.getItem(DRAFT_KEY);
  if (previous !== expectedRaw && previous !== next)
    throw new Error(
      "The local canvas changed in another tab. Save this version as a device project or download it.",
    );
  if (previous) {
    try {
      if (bytes(previous) > 1000000) throw Error();
      normalized(JSON.parse(previous));
    } catch {
      throw new Error(
        "The saved local draft is damaged and has been kept. Download this canvas to preserve your work.",
      );
    }
  }
  try {
    target.setItem(DRAFT_KEY, next);
  } catch {
    throw new Error(
      "Browser storage is full or unavailable. Download this canvas to preserve your work.",
    );
  }
  if (target.getItem(DRAFT_KEY) !== next)
    throw new Error(
      "Another tab changed the local canvas. Download this version to keep it.",
    );
  return next;
}
