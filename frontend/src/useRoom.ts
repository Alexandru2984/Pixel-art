import { useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import type { Socket } from "socket.io-client";
import { api } from "./api";
import type {
  Change,
  Pixel,
  Project,
  Layer,
  LayerAction,
  Frame,
  FrameAction,
} from "./editor";
import {
  parseProject,
  sampleArt,
  composite,
  changeLayers,
  layerLimit,
  baseFrame,
  availableLayerLimit,
  changeFrames,
  frameCells,
  projectFile,
} from "./editor";
import { readLocal, useApp } from "./state";
import { openDeviceProject, persistLocalDraft } from "./deviceProjects";
import type { RoomMeta } from "./components/Gallery";
export type RoomData = RoomMeta & {
  state: Pixel[];
  layers: Layer[];
  layersRevision: number;
  historyEpoch: number;
  layerLimit: number;
  frames: Frame[];
  frameCount: number;
  frameLimit: number;
  activeFrameId: string;
};
type History = {
  id?: string;
  pixels?: Change[];
  layerId: string;
  frameId: string;
};
type Result = {
  ok: boolean;
  error?: string;
  operationId: string;
  changed: number;
  skipped: number;
  revision: number;
  pixels: Change[];
  layerId: string;
  frameId: string;
  status?: number;
};
export type Participant = {
  id: string;
  username: string;
  userId: number | null;
};
export type Message = {
  id: string;
  username: string;
  text: string;
  at: number;
};
export type Cursor = {
  id: string;
  frameId: string;
  username: string;
  x: number;
  y: number;
  at: number;
};
function withFrames(room: RoomData, frames: Frame[]): RoomData {
  return {
    ...room,
    frames,
    frameCount: frames.length,
    activeFrameId: frames[0].id,
    layers: frames[0].layers,
    state: composite(frames[0].layers, room.width * room.height),
    layerLimit: availableLayerLimit(frames, frames[0], room.width, room.height),
    frameLimit: Math.min(16, Math.floor(65536 / (room.width * room.height))),
  };
}
function normalizeRoom(room: RoomData): RoomData {
  const frames = room.frames?.map((f, index) => ({
    ...f,
    layers: f.layers || (index === 0 ? room.layers : []),
  })) || [baseFrame(room.layers)];
  return withFrames(room, frames);
}
function demoRoom(): RoomData {
  let project = parseProject({
    format: "pixel-art-v1",
    name: "My little world",
    width: 32,
    height: 32,
    state: sampleArt(),
  });
  try {
    const saved = readLocal("draft", "");
    if (saved) project = parseProject(JSON.parse(saved));
  } catch {
    /* Recover to the example when storage is corrupt. */
  }
  return {
    id: 0,
    name: project.name,
    description: "Your own little corner of the internet.",
    width: project.width,
    height: project.height,
    state: project.state,
    layers: project.layers,
    frames: project.frames,
    frameCount: project.frames.length,
    frameLimit: Math.min(
      16,
      Math.floor(65536 / (project.width * project.height)),
    ),
    activeFrameId: project.frames[0].id,
    layersRevision: 0,
    historyEpoch: 0,
    layerLimit: layerLimit(project.width, project.height),
    visibility: "private",
    collaboration: "invite",
    locked: false,
    revision: 0,
    updatedAt: "",
    owner: "You",
    role: "owner",
  };
}
export function useRoom(roomId: number, isDemo: boolean) {
  const { session, notify } = useApp(),
    [room, setRoom] = useState<RoomData | null>(() =>
      isDemo ? demoRoom() : null,
    ),
    [connection, setConnection] = useState(isDemo ? "local" : "connecting"),
    [error, setError] = useState(""),
    [pending, setPending] = useState(false),
    [localSaved, setLocalSaved] = useState(true),
    [undo, setUndo] = useState<History[]>([]),
    [redo, setRedo] = useState<History[]>([]),
    [activeLayerId, setActiveLayerId] = useState(
      () => room?.layers.at(-1)?.id || "base",
    ),
    [activeFrameId, setActiveFrameId] = useState(
      () => room?.frames[0].id || "base",
    ),
    [people, setPeople] = useState<Participant[]>([]),
    [messages, setMessages] = useState<Message[]>([]),
    [cursors, setCursors] = useState<Record<string, Cursor>>({});
  const userId = session.user?.id;
  const socket = useRef<Socket | null>(null),
    current = useRef(room),
    busy = useRef(false),
    selected = useRef(activeLayerId),
    selectedFrame = useRef(activeFrameId),
    rememberedLayers = useRef(new Map<string, string>()),
    draftSource = useRef(readLocal("draft", "") || null),
    draftWarning = useRef(false),
    routeId = useRef(isDemo ? 0 : roomId),
    lastCursor = useRef(0);
  routeId.current = isDemo ? 0 : roomId;
  function update(next: RoomData) {
    if (next.id !== routeId.current) return;
    next = normalizeRoom(next);
    const old = current.current;
    if (old?.id === next.id && old.revision > next.revision) return;
    if (old && old.historyEpoch !== next.historyEpoch) {
      setUndo([]);
      setRedo([]);
    } else {
      const keep = (entries: History[]) =>
        entries.filter((entry) =>
          next.frames.some(
            (f) =>
              f.id === entry.frameId &&
              f.layers.some((l) => l.id === entry.layerId),
          ),
        );
      setUndo(keep);
      setRedo(keep);
    }
    const frame =
      next.frames.find((f) => f.id === selectedFrame.current) || next.frames[0];
    selectedFrame.current = frame.id;
    setActiveFrameId(frame.id);
    for (const id of rememberedLayers.current.keys())
      if (!next.frames.some((f) => f.id === id))
        rememberedLayers.current.delete(id);
    const chosen =
      frame.layers.find(
        (l) =>
          l.id === (rememberedLayers.current.get(frame.id) || selected.current),
      ) ||
      frame.layers
        .slice()
        .reverse()
        .find((l) => l.visible && !l.locked) ||
      frame.layers.at(-1)!;
    selected.current = chosen.id;
    setActiveLayerId(chosen.id);
    current.current = next;
    setRoom(next);
  }
  function selectLayer(id: string) {
    const frame = current.current?.frames.find(
      (f) => f.id === selectedFrame.current,
    );
    if (busy.current || !frame?.layers.some((l) => l.id === id)) return;
    selected.current = id;
    setActiveLayerId(id);
    rememberedLayers.current.set(frame.id, id);
  }
  function focusFrame(id: string, layerId?: string) {
    const frame = current.current?.frames.find((f) => f.id === id);
    if (!frame) return;
    rememberedLayers.current.set(selectedFrame.current, selected.current);
    selectedFrame.current = id;
    setActiveFrameId(id);
    const chosen =
      frame.layers.find(
        (l) =>
          l.id ===
          (layerId || rememberedLayers.current.get(id) || selected.current),
      ) ||
      frame.layers
        .slice()
        .reverse()
        .find((l) => l.visible && !l.locked) ||
      frame.layers.at(-1)!;
    selected.current = chosen.id;
    setActiveLayerId(chosen.id);
  }
  function selectFrame(id: string) {
    if (!busy.current) focusFrame(id);
  }
  async function resync() {
    if (!isDemo) update(await api<RoomData>(`/rooms/${roomId}`));
  }
  useEffect(() => {
    if (isDemo) return;
    let active = true;
    let s: Socket | null = null;
    async function connect() {
      try {
        const token = new URLSearchParams(location.hash.slice(1)).get("invite");
        if (token && userId) {
          await api(`/rooms/${roomId}/join`, "POST", { token });
          history.replaceState(null, "", location.pathname);
        }
        if (!active) return;
        s = io({
          autoConnect: false,
          auth: { csrf: session.csrf },
          reconnectionAttempts: Infinity,
          reconnectionDelay: 1000,
          reconnectionDelayMax: 10000,
        });
        socket.current = s;
        s.on("room_state", (data: RoomData) => {
          if (!active) return;
          update(data);
          setError("");
        });
        s.on("painted", (result: Result) => {
          if (
            !active ||
            !current.current ||
            result.revision <= current.current.revision
          )
            return;
          const r = current.current,
            frame = r.frames.find((f) => f.id === (result.frameId || "base")),
            target = frame?.layers.find((l) => l.id === result.layerId);
          if (!target || result.revision !== r.revision + 1) {
            void api<RoomData>(`/rooms/${roomId}`)
              .then((data) => {
                if (active) update(data);
              })
              .catch(() => {
                if (active) setConnection("offline");
              });
            return;
          }
          const pixels = target.state.slice();
          for (const p of result.pixels) pixels[p.i] = p.color;
          const layers = frame!.layers.map((l) =>
            l.id === target.id ? { ...l, state: pixels } : l,
          );
          update(
            withFrames(
              { ...r, revision: result.revision },
              r.frames.map((f) => (f.id === frame!.id ? { ...f, layers } : f)),
            ),
          );
        });
        s.on("connect", () => {
          s!
            .timeout(10000)
            .emit(
              "join_room",
              { roomId },
              (
                err: Error | null,
                result: { ok: boolean; error?: string; room: RoomData },
              ) => {
                if (!active) return;
                if (err || !result?.ok) {
                  setError(result?.error || "Could not open this room.");
                  setConnection("offline");
                  return;
                }
                update(result.room);
                setConnection("live");
                setUndo([]);
                setRedo([]);
              },
            );
        });
        s.on("disconnect", () => {
          if (active) setConnection("offline");
        });
        s.on("connect_error", () => {
          if (active) {
            setConnection("offline");
            setError(
              "Connection unavailable. Reconnect, or sign in again if your session expired.",
            );
          }
        });
        s.on("room_removed", () => {
          if (active) {
            setError("This room is no longer available to you.");
            setConnection("offline");
            update({ ...current.current!, role: "viewer" });
            s?.disconnect();
          }
        });
        s.on("presence", (value: Participant[]) => {
          if (active) {
            setPeople(value);
            setCursors((old) =>
              Object.fromEntries(
                Object.entries(old).filter(([id]) =>
                  value.some((p) => p.id === id),
                ),
              ),
            );
          }
        });
        s.on(
          "chat_history",
          (value: Message[]) => active && setMessages(value.slice(-50)),
        );
        s.on(
          "chat_message",
          (value: Message) =>
            active && setMessages((old) => [...old.slice(-49), value]),
        );
        s.on(
          "cursor",
          (value: Cursor) =>
            active &&
            setCursors((old) => ({
              ...old,
              [value.id]: { ...value, at: Date.now() },
            })),
        );
        s.connect();
      } catch (e) {
        if (active) {
          setError((e as Error).message);
          setConnection("offline");
        }
      }
    }
    void connect();
    const offline = () => {
      s?.disconnect();
      setConnection("offline");
    };
    const online = () => {
      if (active) {
        setConnection("connecting");
        s?.connect();
      }
    };
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    const interval = setInterval(
      () =>
        setCursors((old) =>
          Object.fromEntries(
            Object.entries(old).filter(([, c]) => Date.now() - c.at < 5000),
          ),
        ),
      2000,
    );
    return () => {
      active = false;
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      clearInterval(interval);
      s?.disconnect();
      socket.current = null;
    };
  }, [roomId, isDemo, session.csrf, userId]);
  useEffect(() => {
    if (isDemo && room) {
      try {
        draftSource.current = persistLocalDraft(
          projectFile(room),
          draftSource.current,
        );
        setLocalSaved(true);
      } catch (e) {
        setLocalSaved(false);
        if (!draftWarning.current) {
          draftWarning.current = true;
          notify((e as Error).message);
        }
      }
    }
  }, [isDemo, room, notify]);
  async function send(event: string, packet: unknown): Promise<Result> {
    const s = socket.current;
    if (!s?.connected) throw new Error("Reconnect before editing.");
    return new Promise((resolve, reject) =>
      s
        .timeout(10000)
        .emit(event, packet, (err: Error | null, result: Result) =>
          err
            ? reject(
                new Error(
                  "Confirmation timed out. Reconnect to load the saved canvas.",
                ),
              )
            : !result?.ok
              ? reject(
                  Object.assign(
                    new Error(result?.error || "The operation failed."),
                    { status: result?.status },
                  ),
                )
              : resolve(result),
        ),
    );
  }
  async function commit(
    changes: Change[],
    requestedLayer = selected.current,
    requestedFrame = selectedFrame.current,
  ) {
    const r = current.current;
    if (!r || !changes.length || busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      const frame = r.frames.find((f) => f.id === requestedFrame),
        layer = frame?.layers.find((l) => l.id === requestedLayer);
      if (requestedFrame !== selectedFrame.current)
        throw Object.assign(
          new Error("The selected frame changed. Start that action again."),
          { status: 409 },
        );
      if (!layer || !layer.visible || layer.locked)
        throw Object.assign(
          new Error("Choose a visible, unlocked layer before editing."),
          { status: 403 },
        );
      if (isDemo) {
        const next = layer.state.slice(),
          inverse: Change[] = [];
        for (const p of changes)
          if (p.color !== next[p.i]) {
            inverse.push({ i: p.i, color: next[p.i] });
            next[p.i] = p.color;
          }
        const layers = frame!.layers.map((l) =>
          l.id === layer.id ? { ...l, state: next } : l,
        );
        update(
          withFrames(
            { ...r, revision: r.revision + 1 },
            r.frames.map((f) => (f.id === frame!.id ? { ...f, layers } : f)),
          ),
        );
        setUndo((old) => [
          ...old.slice(-99),
          { pixels: inverse, layerId: layer.id, frameId: frame!.id },
        ]);
      } else {
        const result = await send("paint", {
          roomId,
          operationId: crypto.randomUUID(),
          pixels: changes,
          layerId: layer.id,
          frameId: frame!.id,
        });
        if (routeId.current !== r.id) return;
        if (result.changed)
          setUndo((old) => [
            ...old.slice(-199),
            {
              id: result.operationId,
              layerId: result.layerId,
              frameId: result.frameId,
            },
          ]);
        if (result.skipped)
          notify(`${result.skipped} pixels kept their newer changes.`);
      }
      setRedo([]);
    } catch (e) {
      notify((e as Error).message);
      if (
        !isDemo &&
        (!(e as { status?: number }).status ||
          [401, 429].includes((e as { status: number }).status))
      ) {
        setConnection("offline");
        socket.current?.disconnect();
      } else if (!isDemo) await resync().catch(() => setConnection("offline"));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  async function historyAction(direction: "undo" | "redo") {
    const r = current.current,
      stack = direction === "undo" ? undo : redo,
      entry = stack.at(-1);
    if (!entry || !r || busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      const frame = r.frames.find((f) => f.id === entry.frameId),
        target = frame?.layers.find((l) => l.id === entry.layerId);
      if (!target || !target.visible || target.locked)
        throw new Error(
          target
            ? `Show and unlock “${target.name}” before using its history.`
            : "That layer no longer exists.",
        );
      let opposite: History;
      if (isDemo) {
        const layer = frame?.layers.find((l) => l.id === entry.layerId);
        if (!layer || !layer.visible || layer.locked)
          throw new Error(
            "Unlock and show that layer before using its history.",
          );
        const next = layer.state.slice(),
          inverse: Change[] = [];
        for (const p of entry.pixels || []) {
          inverse.push({ i: p.i, color: next[p.i] });
          next[p.i] = p.color;
        }
        const layers = frame!.layers.map((l) =>
          l.id === layer.id ? { ...l, state: next } : l,
        );
        update(
          withFrames(
            { ...r, revision: r.revision + 1 },
            r.frames.map((f) => (f.id === frame!.id ? { ...f, layers } : f)),
          ),
        );
        opposite = { pixels: inverse, layerId: layer.id, frameId: frame!.id };
      } else {
        const result = await send("history", {
          roomId,
          operationId: crypto.randomUUID(),
          target: entry.id,
          layerId: entry.layerId,
          frameId: entry.frameId,
        });
        if (routeId.current !== r.id) return;
        opposite = {
          id: result.operationId,
          layerId: result.layerId,
          frameId: result.frameId,
        };
        if (!result.changed)
          notify("Newer contributions were kept. Nothing was overwritten.");
      }
      focusFrame(opposite.frameId, opposite.layerId);
      if (direction === "undo") {
        setUndo((old) => old.slice(0, -1));
        setRedo((old) => [...old, opposite]);
      } else {
        setRedo((old) => old.slice(0, -1));
        setUndo((old) => [...old, opposite]);
      }
    } catch (e) {
      notify((e as Error).message);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  function cursor(x: number, y: number) {
    if (Date.now() - lastCursor.current < 90 || !socket.current?.connected)
      return;
    lastCursor.current = Date.now();
    socket.current.emit(
      "cursor",
      { x, y, frameId: selectedFrame.current },
      () => {},
    );
  }
  async function chat(message: string) {
    await send("chat", { text: message });
  }
  async function replaceDemo(project: Project) {
    if (!isDemo || busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      const r = current.current!;
      const normalized = parseProject(project);
      await openDeviceProject(projectFile(normalized), draftSource.current);
      draftSource.current = JSON.stringify(projectFile(normalized));
      update(
        withFrames(
          {
            ...r,
            ...normalized,
            revision: r.revision + 1,
            layersRevision: r.layersRevision + 1,
            historyEpoch: r.historyEpoch + 1,
            layerLimit: layerLimit(normalized.width, normalized.height),
          },
          normalized.frames,
        ),
      );
      setUndo([]);
      setRedo([]);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  async function editLayers(action: LayerAction) {
    const r = current.current;
    if (!r || busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      let focus: string;
      const frame = r.frames.find((f) => f.id === selectedFrame.current)!;
      if (isDemo) {
        const result = changeLayers(frame.layers, action, r.width, r.height),
          frames = r.frames.map((f) =>
            f.id === frame.id ? { ...f, layers: result.layers } : f,
          );
        if (frameCells(frames, r.width, r.height) > 65536)
          throw new Error("Animation pixel budget reached.");
        update(
          withFrames(
            {
              ...r,
              revision: r.revision + 1,
              layersRevision: r.layersRevision + 1,
            },
            frames,
          ),
        );
        focus = result.focusLayerId;
      } else {
        const result = await api<{ room: RoomData; focusLayerId: string }>(
          `/rooms/${roomId}/layers`,
          "POST",
          {
            ...action,
            operationId: crypto.randomUUID(),
            expectedRevision: r.layersRevision,
            frameId: frame.id,
          },
        );
        update(result.room);
        focus = result.focusLayerId;
      }
      if (routeId.current === r.id && selectedFrame.current === frame.id)
        focusFrame(frame.id, focus);
    } catch (e) {
      notify((e as Error).message);
      if (!isDemo) await resync().catch(() => setConnection("offline"));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  async function replaceProject(project: Project) {
    const r = current.current;
    if (!r || busy.current) return;
    if (isDemo) {
      await replaceDemo(project);
      return;
    }
    busy.current = true;
    setPending(true);
    try {
      update(
        await api<RoomData>(`/rooms/${roomId}/project`, "POST", {
          ...projectFile(project),
          expectedRevision: r.revision,
        }),
      );
      notify("Project opened. The previous layers are saved in a checkpoint.");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  async function editFrames(action: FrameAction): Promise<boolean> {
    const r = current.current;
    if (!r || busy.current) return false;
    busy.current = true;
    setPending(true);
    try {
      let focus: string;
      if (isDemo) {
        const result = changeFrames(r.frames, action, r.width, r.height);
        update(
          withFrames(
            {
              ...r,
              revision: r.revision + 1,
              layersRevision: r.layersRevision + 1,
            },
            result.frames,
          ),
        );
        focus = result.focusFrameId;
      } else {
        const result = await api<{ room: RoomData; focusFrameId: string }>(
          `/rooms/${roomId}/frames`,
          "POST",
          {
            ...action,
            operationId: crypto.randomUUID(),
            expectedRevision: r.layersRevision,
          },
        );
        if (routeId.current !== r.id) return false;
        update(result.room);
        focus = result.focusFrameId;
      }
      focusFrame(focus);
      return true;
    } catch (e) {
      notify((e as Error).message);
      if (!isDemo) await resync().catch(() => setConnection("offline"));
      return false;
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  function reconnect() {
    setError("");
    setConnection("connecting");
    socket.current?.connect();
  }
  const visibleRoom = useMemo(() => {
    if (!room) return null;
    const frame =
      room.frames.find((f) => f.id === activeFrameId) || room.frames[0];
    return {
      ...room,
      activeFrameId: frame.id,
      layers: frame.layers,
      state: composite(frame.layers, room.width * room.height),
      layerLimit: availableLayerLimit(
        room.frames,
        frame,
        room.width,
        room.height,
      ),
    };
  }, [room, activeFrameId]);
  return {
    room: visibleRoom,
    connection,
    error,
    pending,
    localSaved,
    undo: undo.length,
    redo: redo.length,
    people,
    messages,
    cursors,
    commit,
    historyAction,
    cursor,
    chat,
    replaceDemo,
    reconnect,
    activeLayerId,
    selectLayer,
    editLayers,
    replaceProject,
    activeFrameId,
    selectFrame,
    editFrames,
  };
}
