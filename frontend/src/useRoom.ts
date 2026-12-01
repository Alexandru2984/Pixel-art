import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import type { Socket } from "socket.io-client";
import { api } from "./api";
import type { Change, Pixel, Project } from "./editor";
import { parseProject, sampleArt } from "./editor";
import { readLocal, writeLocal, useApp } from "./state";
import type { RoomMeta } from "./components/Gallery";
export type RoomData = RoomMeta & { state: Pixel[] };
type History = { id?: string; pixels?: Change[] };
type Result = {
  ok: boolean;
  error?: string;
  operationId: string;
  changed: number;
  skipped: number;
  revision: number;
  pixels: Change[];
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
  username: string;
  x: number;
  y: number;
  at: number;
};
function demoRoom(): RoomData {
  let project: Project = {
    format: "pixel-art-v1",
    name: "My little world",
    width: 32,
    height: 32,
    state: sampleArt(),
  };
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
    [people, setPeople] = useState<Participant[]>([]),
    [messages, setMessages] = useState<Message[]>([]),
    [cursors, setCursors] = useState<Record<string, Cursor>>({});
  const userId = session.user?.id;
  const socket = useRef<Socket | null>(null),
    current = useRef(room),
    busy = useRef(false),
    lastCursor = useRef(0);
  function update(next: RoomData) {
    current.current = next;
    setRoom(next);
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
          const next = current.current.state.slice();
          for (const p of result.pixels) next[p.i] = p.color;
          update({
            ...current.current,
            state: next,
            revision: result.revision,
          });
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
      setLocalSaved(
        writeLocal(
          "draft",
          JSON.stringify({
            format: "pixel-art-v1",
            name: room.name,
            width: room.width,
            height: room.height,
            state: room.state,
          }),
        ),
      );
    }
  }, [isDemo, room]);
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
              ? reject(new Error(result?.error || "The operation failed."))
              : resolve(result),
        ),
    );
  }
  async function commit(changes: Change[]) {
    const r = current.current;
    if (!r || !changes.length || busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      if (isDemo) {
        const next = r.state.slice(),
          inverse: Change[] = [];
        for (const p of changes)
          if (p.color !== next[p.i]) {
            inverse.push({ i: p.i, color: next[p.i] });
            next[p.i] = p.color;
          }
        update({ ...r, state: next, revision: r.revision + 1 });
        setUndo((old) => [...old.slice(-99), { pixels: inverse }]);
      } else {
        const result = await send("paint", {
          roomId,
          operationId: crypto.randomUUID(),
          pixels: changes,
        });
        if (result.changed)
          setUndo((old) => [...old.slice(-199), { id: result.operationId }]);
        if (result.skipped)
          notify(`${result.skipped} pixels kept their newer changes.`);
      }
      setRedo([]);
    } catch (e) {
      notify((e as Error).message);
      if (!isDemo) {
        setConnection("offline");
        socket.current?.disconnect();
      }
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
      let opposite: History;
      if (isDemo) {
        const next = r.state.slice(),
          inverse: Change[] = [];
        for (const p of entry.pixels || []) {
          inverse.push({ i: p.i, color: next[p.i] });
          next[p.i] = p.color;
        }
        update({ ...r, state: next, revision: r.revision + 1 });
        opposite = { pixels: inverse };
      } else {
        const result = await send("history", {
          roomId,
          operationId: crypto.randomUUID(),
          target: entry.id,
        });
        opposite = { id: result.operationId };
        if (!result.changed)
          notify("Newer contributions were kept. Nothing was overwritten.");
      }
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
    socket.current.emit("cursor", { x, y }, () => {});
  }
  async function chat(message: string) {
    await send("chat", { text: message });
  }
  function replaceDemo(project: Project) {
    if (!isDemo) return;
    const r = current.current!;
    update({ ...r, ...project, revision: r.revision + 1 });
    setUndo([]);
    setRedo([]);
  }
  function reconnect() {
    setError("");
    setConnection("connecting");
    socket.current?.connect();
  }
  return {
    room,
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
  };
}
