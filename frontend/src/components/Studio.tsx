import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate, useParams, useLocation } from "react-router-dom";
import {
  Pencil,
  Eraser,
  PaintBucket,
  Pipette,
  Minus,
  Square,
  Circle,
  Scan,
  Hand,
  Undo2,
  Redo2,
  Grid2X2,
  FlipHorizontal2,
  FlipVertical2,
  RotateCw,
  Download,
  Copy,
  Upload,
  Settings2,
  Share2,
  MessageCircle,
  HelpCircle,
  Check,
  Lock,
  Save,
  PanelsTopLeft,
  ChevronDown,
  X,
  Layers,
  FolderOpen,
  Sparkles,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { api, download } from "../api";
import { useApp, readLocal, writeLocal } from "../state";
import {
  PALETTES,
  parseProject,
  transform,
  projectFile,
  composite,
  sheetLayout,
} from "../editor";
import type { Change, Pixel, Project, Rect, Tool } from "../editor";
import { useRoom } from "../useRoom";
import { readLibrary, saveDeviceProject } from "../deviceProjects";
import DrawingCanvas from "./DrawingCanvas";
import LayerPanel from "./LayerPanel";
import AnimationTimeline from "./AnimationTimeline";
import RoomDialog from "./RoomDialog";
import type { DialogMode } from "./RoomDialog";
import { Logo, IconButton, ThemeButton, Modal } from "./UI";
const TOOLS: { id: Tool; label: string; key: string; icon: LucideIcon }[] = [
  { id: "pencil", label: "Pencil", key: "B", icon: Pencil },
  { id: "eraser", label: "Eraser", key: "E", icon: Eraser },
  { id: "fill", label: "Fill", key: "F", icon: PaintBucket },
  { id: "picker", label: "Eyedropper", key: "I", icon: Pipette },
  { id: "line", label: "Line", key: "L", icon: Minus },
  { id: "rectangle", label: "Rectangle", key: "R", icon: Square },
  { id: "ellipse", label: "Ellipse", key: "O", icon: Circle },
  { id: "select", label: "Select & move", key: "M", icon: Scan },
  { id: "pan", label: "Hand", key: "H", icon: Hand },
];
export default function Studio({ demo = false }: { demo?: boolean }) {
  const params = useParams(),
    navigate = useNavigate(),
    location = useLocation(),
    { session, notify } = useApp(),
    state = useRoom(Number(params.id), demo),
    r = state.room;
  const [tool, setTool] = useState<Tool>("pencil"),
    [color, setColor] = useState("#c9ff70"),
    [size, setSize] = useState(1),
    [filled, setFilled] = useState(false),
    [grid, setGrid] = useState(false),
    [mirrorX, setMirrorX] = useState(false),
    [mirrorY, setMirrorY] = useState(false),
    [palette, setPalette] = useState(() => readLocal("palette", "Studio")),
    [recent, setRecent] = useState<string[]>([]),
    [selection, setSelection] = useState<Rect | null>(null),
    [panel, setPanel] = useState<"colors" | "layers" | "chat">("colors"),
    [mobilePanel, setMobilePanel] = useState(false),
    [dialog, setDialog] = useState<DialogMode | null>(null),
    [exporting, setExporting] = useState(false),
    [exportScale, setExportScale] = useState(4),
    [exportScope, setExportScope] = useState<"canvas" | "layer" | "sheet">(
      "canvas",
    ),
    [exportColumns, setExportColumns] = useState(4),
    [playing, setPlaying] = useState(false),
    [onion, setOnion] = useState(false),
    [pendingImport, setPendingImport] = useState<Project | null>(null),
    [chat, setChat] = useState(""),
    [saving, setSaving] = useState(false);
  const file = useRef<HTMLInputElement>(null),
    chatEnd = useRef<HTMLDivElement>(null),
    canvasState = useRef(r);
  canvasState.current = r;
  const activeLayer =
    r?.layers.find((l) => l.id === state.activeLayerId) || r?.layers[0];
  const onionLayers =
    onion && r && r.frames.length > 1
      ? r.frames[
          (r.frames.findIndex((f) => f.id === r.activeFrameId) +
            r.frames.length -
            1) %
            r.frames.length
        ].layers
      : null;
  const pixelCount = r ? r.width * r.height : 0;
  const onionPixels = useMemo(
    () => (onionLayers ? composite(onionLayers, pixelCount) : null),
    [onionLayers, pixelCount],
  );
  const roomEditable =
    !!r &&
    !state.pending &&
    !state.error &&
    (demo ||
      (state.connection === "live" &&
        !!session.user &&
        (r.role === "owner" || (r.role === "editor" && !r.locked))));
  const canEdit = roomEditable && !!activeLayer?.visible && !activeLayer.locked;
  const canManage = roomEditable && r?.role === "owner";
  useEffect(() => {
    setSelection(null);
  }, [state.activeLayerId, state.activeFrameId]);
  const signIn =
    "/auth?next=" +
    encodeURIComponent(demo ? "/demo" : location.pathname) +
    location.hash;
  function chooseColor(c: string) {
    setColor(c);
    setRecent((old) => [c, ...old.filter((x) => x !== c)].slice(0, 8));
    if (tool === "eraser" || tool === "picker") setTool("pencil");
  }
  function project(): Project {
    const room = canvasState.current!;
    return projectFile(room);
  }
  function exportProject() {
    if (!r) return;
    download(
      new Blob([JSON.stringify(project())], { type: "application/json" }),
      (r.name.replace(/[^a-z0-9_-]/gi, "-") || "artwork") + ".pixel.json",
    );
    notify("Project downloaded.");
  }
  function exportPng() {
    if (!r) return;
    if (exportScope === "sheet") {
      try {
        const layout = sheetLayout(
            r.frames,
            r.width,
            r.height,
            Math.min(exportColumns, r.frames.length),
            Math.min(exportScale, 8),
          ),
          canvas = document.createElement("canvas");
        canvas.width = layout.width;
        canvas.height = layout.height;
        const ctx = canvas.getContext("2d")!;
        r.frames.forEach((f, index) => {
          const tile = layout.frames[index];
          composite(f.layers, r.width * r.height).forEach((c, i) => {
            if (!c) return;
            ctx.fillStyle = c;
            ctx.fillRect(
              tile.x + (i % r.width) * layout.scale,
              tile.y + Math.floor(i / r.width) * layout.scale,
              layout.scale,
              layout.scale,
            );
          });
        });
        canvas.toBlob((blob) => {
          if (blob) download(blob, "pixel-art-" + r.id + ".sprites.png");
          else notify("Could not export this image.");
        });
      } catch (e) {
        notify((e as Error).message);
      }
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = r.width * exportScale;
    canvas.height = r.height * exportScale;
    const ctx = canvas.getContext("2d")!;
    (exportScope === "layer" ? activeLayer!.state : r.state).forEach((c, i) => {
      if (c) {
        ctx.fillStyle = c;
        ctx.fillRect(
          (i % r.width) * exportScale,
          Math.floor(i / r.width) * exportScale,
          exportScale,
          exportScale,
        );
      }
    });
    canvas.toBlob((blob) => {
      if (blob) download(blob, "pixel-art-" + r.id + ".png");
      else notify("Could not export this image.");
    });
  }
  function exportTiming() {
    if (!r) return;
    try {
      download(
        new Blob(
          [
            JSON.stringify(
              sheetLayout(
                r.frames,
                r.width,
                r.height,
                Math.min(exportColumns, r.frames.length),
                Math.min(exportScale, 8),
              ),
              null,
              2,
            ),
          ],
          { type: "application/json" },
        ),
        "pixel-art-" + r.id + ".sprites.json",
      );
    } catch (e) {
      notify((e as Error).message);
    }
  }
  async function importFile(selected?: File) {
    if (!selected || !r || (!canEdit && !canManage)) return;
    try {
      let pixels: Pixel[];
      if (selected.name.toLowerCase().endsWith(".json")) {
        if (selected.size > 1000000)
          throw new Error("Choose a project smaller than 1 MB.");
        const p = parseProject(JSON.parse(await selected.text()));
        if (demo) {
          await state.replaceDemo(p);
          notify("Project opened locally.");
          return;
        }
        if (p.width !== r.width || p.height !== r.height)
          throw new Error(
            "This project has a different canvas size. Import it from the gallery to create its own room.",
          );
        if (r.role === "owner") {
          setPendingImport(p);
          return;
        }
        if (p.layers.length > 1 || p.frames.length > 1)
          throw new Error(
            "Only the owner can import all layers. Import a PNG onto your active layer instead.",
          );
        pixels = p.state;
      } else {
        if (!canEdit)
          throw new Error(
            "Choose a visible, unlocked layer before importing a PNG.",
          );
        if (selected.size > 2000000)
          throw new Error("Choose a PNG smaller than 2 MB.");
        const bytes = new Uint8Array(await selected.arrayBuffer()),
          view = new DataView(bytes.buffer);
        if (
          bytes.length < 24 ||
          bytes[0] !== 137 ||
          String.fromCharCode(...bytes.slice(1, 4)) !== "PNG" ||
          view.getUint32(16) > 2048 ||
          view.getUint32(20) > 2048
        )
          throw new Error("Choose a PNG no larger than 2048 × 2048.");
        const image = await createImageBitmap(selected, {
            resizeWidth: r.width,
            resizeHeight: r.height,
            resizeQuality: "pixelated",
          }),
          c = document.createElement("canvas");
        c.width = r.width;
        c.height = r.height;
        const ctx = c.getContext("2d")!;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(image, 0, 0, r.width, r.height);
        image.close();
        const rgba = ctx.getImageData(0, 0, r.width, r.height).data;
        pixels = Array.from({ length: r.width * r.height }, (_, i) =>
          rgba[i * 4 + 3] < 128
            ? null
            : "#" +
              [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]]
                .map((n) => n.toString(16).padStart(2, "0"))
                .join(""),
        );
      }
      await state.commit(
        pixels.flatMap((c, i) =>
          c !== activeLayer!.state[i]
            ? [{ i, color: c, expected: activeLayer!.state[i] }]
            : [],
        ),
        activeLayer!.id,
        r.activeFrameId,
      );
      setSelection(null);
    } catch (e) {
      notify((e as Error).message);
    } finally {
      if (file.current) file.current.value = "";
    }
  }
  async function remix() {
    if (!r || saving || state.pending) return;
    if (!session.user) {
      navigate(signIn);
      return;
    }
    setSaving(true);
    try {
      const result = await api<{ id: number }>(`/rooms/${r.id}/fork`, "POST", {
        name: r.name.slice(0, 51) + " · remix",
        description: "A new take on another canvas.",
        visibility: "private",
        collaboration: "invite",
      });
      navigate("/room/" + result.id);
      notify("Your private remix is ready. Make it your own.");
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  async function saveToRoom() {
    if (!session.user) {
      navigate("/auth?next=/demo");
      return;
    }
    if (saving) return;
    setSaving(true);
    try {
      const result = await api<{ id: number }>("/import", "POST", {
        ...project(),
        visibility: "private",
        collaboration: "invite",
      });
      navigate("/room/" + result.id);
      notify("Saved as a private room. Invite friends when you are ready.");
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  async function saveOnDevice() {
    if (!r || saving || state.pending) return;
    setSaving(true);
    try {
      const library = readLibrary();
      if (library.error) throw new Error(library.error);
      await saveDeviceProject(project(), library.raw);
      notify("A full copy is saved in device projects.");
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  function selectedChanges(color: Pixel): Change[] {
    if (!r || !selection) return [];
    const changes: Change[] = [];
    for (let y = selection.y; y < selection.y + selection.h; y++)
      for (let x = selection.x; x < selection.x + selection.w; x++) {
        const i = y * r.width + x;
        if (activeLayer!.state[i] !== color)
          changes.push({ i, color, expected: activeLayer!.state[i] });
      }
    return changes;
  }
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (
        (e.target as HTMLElement).closest(
          "input,textarea,select,[contenteditable=true]",
        ) ||
        document.querySelector("dialog[open]")
      )
        return;
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && key === "s") {
        e.preventDefault();
        exportProject();
        return;
      }
      if (!e.ctrlKey && !e.metaKey && r) {
        if (key === "," || key === ".") {
          const index = r.frames.findIndex((f) => f.id === r.activeFrameId),
            next =
              r.frames[
                (index + (key === "." ? 1 : r.frames.length - 1)) %
                  r.frames.length
              ];
          state.selectFrame(next.id);
          e.preventDefault();
          return;
        }
        if (
          key === " " &&
          r.frames.length > 1 &&
          !(e.target as HTMLElement).closest("button,a")
        ) {
          setPlaying((v) => !v);
          e.preventDefault();
          return;
        }
      }
      if (!canEdit) return;
      if ((e.ctrlKey || e.metaKey) && key === "a") {
        e.preventDefault();
        setTool("select");
        setSelection({ x: 0, y: 0, w: r!.width, h: r!.height });
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (key === "z" || key === "y")) {
        e.preventDefault();
        void state.historyAction(e.shiftKey || key === "y" ? "redo" : "undo");
        return;
      }
      if (e.ctrlKey || e.metaKey) return;
      const selected = TOOLS.find((t) => t.key.toLowerCase() === key);
      if (selected) {
        setTool(selected.id);
        e.preventDefault();
      }
      if (key === "[") setSize((n) => Math.max(1, n - 1));
      if (key === "]") setSize((n) => Math.min(5, n + 1));
      if (key === "escape") setSelection(null);
      if ((key === "delete" || key === "backspace") && selection) {
        e.preventDefault();
        void state.commit(selectedChanges(null));
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  });
  useEffect(() => {
    if (!state.pending) return;
    const handler = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [state.pending]);
  useEffect(() => {
    chatEnd.current?.scrollIntoView({ block: "nearest" });
  }, [state.messages, panel]);
  async function sendChat(e: FormEvent) {
    e.preventDefault();
    if (!chat.trim()) return;
    try {
      await state.chat(chat);
      setChat("");
    } catch (e) {
      notify((e as Error).message);
    }
  }
  if (!r)
    return (
      <main className="studio-loading">
        <Logo />
        {state.error ? (
          <>
            <h1>This canvas is out of reach.</h1>
            <p role="alert">{state.error}</p>
            <div className="hero-actions">
              <Link className="button primary" to={signIn}>
                Sign in to open an invitation
              </Link>
              <Link className="button secondary" to="/">
                Back to gallery
              </Link>
            </div>
          </>
        ) : (
          <>
            <span className="loading-pixels" />
            <p>Setting out the pixels…</p>
          </>
        )}
      </main>
    );
  const activeTool = TOOLS.find((t) => t.id === tool)!;
  return (
    <main className="studio-shell">
      <header
        className="studio-header"
        onClickCapture={(e) => {
          if (state.pending && (e.target as HTMLElement).closest("a")) {
            e.preventDefault();
            notify("Wait for your edit to finish saving.");
          }
        }}
      >
        <Logo />
        <div className="studio-title">
          <strong title={r.name}>{r.name}</strong>
          <span>
            {demo
              ? "LOCAL CANVAS"
              : r.visibility === "private"
                ? "PRIVATE ROOM"
                : "PUBLIC ROOM"}
            {r.locked ? " · LOCKED" : ""}
          </span>
        </div>
        <div className="studio-top-actions">
          <div
            className="people-stack"
            aria-label={state.people.length + " participants"}
          >
            {state.people.slice(0, 3).map((p) => (
              <span className="avatar" title={p.username} key={p.id}>
                {p.username.slice(0, 1).toUpperCase()}
              </span>
            ))}
          </div>
          <ThemeButton />
          <IconButton label="Editor help" onClick={() => setDialog("help")}>
            <HelpCircle size={18} />
          </IconButton>
          {demo ? (
            <button
              className="button secondary compact"
              aria-label="Save as a room"
              disabled={saving}
              onClick={() => void saveToRoom()}
            >
              <Save size={16} />
              <span>Save room</span>
            </button>
          ) : (
            <button
              className="button secondary compact"
              aria-label="Share room"
              onClick={() => setDialog("share")}
            >
              <Share2 size={16} />
              <span>Share</span>
            </button>
          )}
          {!demo && (
            <button
              className="button secondary compact"
              aria-label="Remix canvas"
              disabled={saving || state.pending}
              onClick={() => void remix()}
            >
              <Copy size={16} />
              <span>Remix</span>
            </button>
          )}
          <button
            className="button primary compact"
            aria-label="Export artwork"
            disabled={state.pending}
            onClick={() => setExporting(true)}
          >
            <Download size={16} />
            <span>Export</span>
          </button>
        </div>
      </header>
      <div className="studio-options">
        <div className="active-tool-name">
          <activeTool.icon size={16} />
          <strong>{activeTool.label}</strong>
        </div>
        <span className="option-divider" />
        <label className="brush-size">
          Size{" "}
          <select
            aria-label="Brush size"
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
          >
            {[1, 2, 3, 4, 5].map((x) => (
              <option value={x} key={x}>
                {x}px
              </option>
            ))}
          </select>
        </label>
        {["rectangle", "ellipse"].includes(tool) && (
          <label className="checkbox-row compact">
            <input
              type="checkbox"
              checked={filled}
              onChange={(e) => setFilled(e.target.checked)}
            />{" "}
            Filled
          </label>
        )}
        <span className="option-divider" />
        <IconButton
          label="Mirror horizontally"
          active={mirrorX}
          onClick={() => setMirrorX(!mirrorX)}
        >
          <FlipHorizontal2 size={17} />
        </IconButton>
        <IconButton
          label="Mirror vertically"
          active={mirrorY}
          onClick={() => setMirrorY(!mirrorY)}
        >
          <FlipVertical2 size={17} />
        </IconButton>
        <span className="option-spacer" />
        <IconButton
          label="Undo"
          disabled={!canEdit || !state.undo}
          onClick={() => void state.historyAction("undo")}
        >
          <Undo2 size={18} />
        </IconButton>
        <IconButton
          label="Redo"
          disabled={!canEdit || !state.redo}
          onClick={() => void state.historyAction("redo")}
        >
          <Redo2 size={18} />
        </IconButton>
        <span className="option-divider" />
        <IconButton
          label="Toggle pixel grid"
          active={grid}
          onClick={() => setGrid(!grid)}
        >
          <Grid2X2 size={17} />
        </IconButton>
        <IconButton
          label="Show colors and chat"
          active={mobilePanel}
          onClick={() => setMobilePanel(!mobilePanel)}
        >
          <PanelsTopLeft size={18} />
        </IconButton>
      </div>
      <div className="studio-body">
        <aside className="tool-rail" aria-label="Drawing tools">
          {TOOLS.map((t) => (
            <IconButton
              key={t.id}
              label={`${t.label} (${t.key})`}
              active={tool === t.id}
              disabled={t.id !== "pan" && !canEdit}
              onClick={() => setTool(t.id)}
            >
              <t.icon size={20} />
            </IconButton>
          ))}
          <span className="rail-separator" />
          <IconButton
            label="Open layers"
            onClick={() => {
              setPanel("layers");
              setMobilePanel(true);
            }}
          >
            <Layers size={20} />
          </IconButton>
          <button
            className="current-color"
            style={{ background: color }}
            aria-label="Open color palette"
            onClick={() => {
              setPanel("colors");
              setMobilePanel(true);
            }}
          />
          {(demo || r.role === "owner") && (
            <IconButton
              label="Room settings"
              onClick={() => setDialog("settings")}
            >
              <Settings2 size={20} />
            </IconButton>
          )}
        </aside>
        <div className="canvas-column">
          {(!canEdit || demo) && (
            <div className={"canvas-notice" + (state.error ? " warning" : "")}>
              {state.error ? (
                <>
                  <span>{state.error}</span>
                  <button className="text-link" onClick={state.reconnect}>
                    Reconnect
                  </button>
                </>
              ) : roomEditable &&
                activeLayer &&
                (!activeLayer.visible || activeLayer.locked) ? (
                <>
                  <span>
                    {activeLayer.locked
                      ? "This layer is locked"
                      : "This layer is hidden"}{" "}
                    · drawing paused
                  </span>
                  <button
                    className="text-link"
                    onClick={() => {
                      setPanel("layers");
                      setMobilePanel(true);
                    }}
                  >
                    Choose a layer
                  </button>
                </>
              ) : demo ? (
                <>
                  <span>
                    Your local canvas ·{" "}
                    {state.localSaved
                      ? "saved on this device"
                      : "export a copy to keep it"}
                  </span>
                  <button
                    className="text-link"
                    onClick={() => void saveToRoom()}
                  >
                    Save a room
                  </button>
                </>
              ) : state.pending ? (
                <span>Saving your changes…</span>
              ) : state.connection !== "live" ? (
                <>
                  <span>Disconnected · drawing paused</span>
                  <button className="text-link" onClick={state.reconnect}>
                    Reconnect
                  </button>
                </>
              ) : (
                <>
                  <span>
                    <Lock size={14} /> Viewing this canvas
                  </span>
                  {!session.user && (
                    <Link className="text-link" to={signIn}>
                      Sign in to draw
                    </Link>
                  )}
                </>
              )}
            </div>
          )}
          <DrawingCanvas
            room={r}
            layer={activeLayer!}
            tool={tool}
            color={color}
            size={size}
            filled={filled}
            mirrorX={mirrorX}
            mirrorY={mirrorY}
            grid={grid}
            onion={onionPixels}
            canEdit={canEdit}
            selection={selection}
            setSelection={setSelection}
            commit={state.commit}
            pick={chooseColor}
            cursor={state.cursor}
            cursors={state.cursors}
          />
          <AnimationTimeline
            room={r}
            select={state.selectFrame}
            action={state.editFrames}
            canManage={!!canManage}
            busy={state.pending}
            demo={demo}
            playing={playing && r.frames.length > 1}
            setPlaying={setPlaying}
            onion={onion}
            setOnion={setOnion}
          />
        </div>
        <aside
          className={"studio-sidebar" + (mobilePanel ? " mobile-open" : "")}
        >
          <div className="sidebar-tabs" role="group" aria-label="Studio panels">
            <button
              className={panel === "colors" ? "selected" : ""}
              aria-pressed={panel === "colors"}
              onClick={() => setPanel("colors")}
            >
              Colors
            </button>
            <button
              className={panel === "layers" ? "selected" : ""}
              aria-pressed={panel === "layers"}
              onClick={() => setPanel("layers")}
            >
              Layers
            </button>
            <button
              className={panel === "chat" ? "selected" : ""}
              aria-pressed={panel === "chat"}
              onClick={() => setPanel("chat")}
            >
              <MessageCircle size={15} /> Chat{" "}
              {state.messages.length > 0 && (
                <span>{state.messages.length}</span>
              )}
            </button>
            <IconButton
              label="Close side panel"
              onClick={() => setMobilePanel(false)}
            >
              <X size={17} />
            </IconButton>
          </div>
          {panel === "colors" ? (
            <div className="color-panel">
              <div className="panel-section">
                <span className="eyebrow">YOUR CURRENT COLOR</span>
                <div className="color-detail">
                  <label className="color-picker" style={{ background: color }}>
                    <input
                      type="color"
                      aria-label="Choose a custom color"
                      value={color}
                      onChange={(e) => chooseColor(e.target.value)}
                    />
                  </label>
                  <div>
                    <strong>{color.toUpperCase()}</strong>
                    <small>
                      {tool === "eraser"
                        ? "Erasing to transparent"
                        : "Ready for your next pixel"}
                    </small>
                  </div>
                </div>
              </div>
              <div className="panel-section">
                <label className="palette-label">
                  Palette
                  <select
                    aria-label="Palette"
                    value={PALETTES[palette] ? palette : "Studio"}
                    onChange={(e) => {
                      setPalette(e.target.value);
                      writeLocal("palette", e.target.value);
                    }}
                  >
                    {Object.keys(PALETTES).map((name) => (
                      <option key={name}>{name}</option>
                    ))}
                  </select>
                </label>
                <div className="swatches">
                  {(PALETTES[palette] || PALETTES.Studio).map((c) => (
                    <button
                      key={c}
                      className={color === c ? "chosen" : ""}
                      style={{ background: c }}
                      aria-label={"Use " + c}
                      aria-pressed={color === c}
                      onClick={() => chooseColor(c)}
                    >
                      {color === c && (
                        <Check
                          size={17}
                          style={{
                            color: [
                              "#ffffff",
                              "#fff9f5",
                              "#c9ff70",
                              "#ffe495",
                            ].includes(c)
                              ? "#111"
                              : "#fff",
                          }}
                        />
                      )}
                    </button>
                  ))}
                </div>
              </div>
              {recent.length > 0 && (
                <div className="panel-section">
                  <span className="eyebrow">RECENT COLORS</span>
                  <div className="swatches small-swatches">
                    {recent.map((c) => (
                      <button
                        key={c}
                        style={{ background: c }}
                        aria-label={"Reuse " + c}
                        onClick={() => chooseColor(c)}
                      />
                    ))}
                  </div>
                </div>
              )}
              <div className="panel-section">
                <span className="eyebrow">CANVAS TOOLS</span>
                <div className="canvas-actions">
                  <button
                    disabled={saving || state.pending}
                    onClick={() => void saveOnDevice()}
                  >
                    <Save size={16} />
                    Save on this device
                  </button>
                  <button onClick={() => navigate("/projects")}>
                    <FolderOpen size={16} />
                    Device projects
                  </button>
                  <button onClick={() => navigate("/templates")}>
                    <Sparkles size={16} />
                    Browse templates
                  </button>
                  <input
                    ref={file}
                    type="file"
                    accept=".json,image/png"
                    hidden
                    onChange={(e) => void importFile(e.target.files?.[0])}
                  />
                  <button
                    disabled={!canEdit && !canManage}
                    onClick={() => file.current?.click()}
                  >
                    <Upload size={16} /> Import PNG / project
                  </button>
                  {(demo || r.role === "owner") && (
                    <button
                      onClick={() => setDialog(demo ? "settings" : "versions")}
                    >
                      <Save size={16} />
                      {demo ? "New local canvas" : "Checkpoints"}
                    </button>
                  )}
                </div>
              </div>
              {selection && (
                <div className="panel-section">
                  <span className="eyebrow">
                    SELECTION · {selection.w} × {selection.h}
                  </span>
                  <div className="selection-actions">
                    {(
                      [
                        ["flipX", "Flip left / right", FlipHorizontal2],
                        ["flipY", "Flip up / down", FlipVertical2],
                        ["rotate", "Rotate selection", RotateCw],
                      ] as const
                    ).map(([kind, label, Icon]) => (
                      <IconButton
                        key={kind}
                        label={label}
                        disabled={!canEdit}
                        onClick={() => {
                          if (
                            kind === "rotate" &&
                            (selection.x + selection.h > r.width ||
                              selection.y + selection.w > r.height)
                          ) {
                            notify(
                              "Move the selection away from the edge before rotating.",
                            );
                            return;
                          }
                          void state.commit(
                            transform(
                              activeLayer!.state,
                              r.width,
                              selection,
                              kind,
                            ),
                          );
                          setSelection(null);
                        }}
                      >
                        <Icon size={18} />
                      </IconButton>
                    ))}
                  </div>
                  <button
                    className="text-link"
                    onClick={() => setSelection(null)}
                  >
                    Deselect
                  </button>
                </div>
              )}
              <div className="sidebar-tip">
                <SparklesIcon />
                <strong>Make a happy little accident.</strong>
                <p>
                  Try a new palette, turn on mirror drawing, or invite someone
                  to add their own touch.
                </p>
                <button className="text-link" onClick={() => setDialog("help")}>
                  Shortcuts & tips <ChevronDown size={13} />
                </button>
              </div>
            </div>
          ) : panel === "layers" ? (
            <LayerPanel
              layers={r.layers}
              width={r.width}
              height={r.height}
              limit={r.layerLimit}
              activeId={activeLayer!.id}
              select={(id) => {
                setSelection(null);
                state.selectLayer(id);
              }}
              action={state.editLayers}
              canManage={!!canManage}
              busy={state.pending}
              demo={demo}
            />
          ) : (
            <div className="chat-panel">
              <p className="small muted">
                {demo
                  ? "Chat comes alive in a saved room."
                  : "Live room chat · messages disappear when everyone leaves."}
              </p>
              <div className="chat-messages" role="log" aria-label="Room chat">
                {state.messages.length ? (
                  state.messages.map((m) => (
                    <div className="chat-message" key={m.id}>
                      <strong>{m.username}</strong>
                      <p>{m.text}</p>
                    </div>
                  ))
                ) : (
                  <div className="empty-chat">
                    <MessageCircle size={28} />
                    <p>
                      A little conversation
                      <br />
                      can spark a big idea.
                    </p>
                  </div>
                )}
                <div ref={chatEnd} />
              </div>
              <form onSubmit={sendChat} className="chat-form">
                <input
                  aria-label="Chat message"
                  placeholder={
                    demo
                      ? "Save a room to chat"
                      : !session.user
                        ? "Sign in to chat"
                        : "Say something nice…"
                  }
                  value={chat}
                  onChange={(e) => setChat(e.target.value)}
                  maxLength={300}
                  disabled={
                    demo || !session.user || state.connection !== "live"
                  }
                />
                <button
                  className="button primary compact"
                  disabled={
                    demo ||
                    !session.user ||
                    !chat.trim() ||
                    state.connection !== "live"
                  }
                >
                  Send
                </button>
              </form>
            </div>
          )}
        </aside>
      </div>
      <footer className="studio-status">
        <span
          className={
            "save-status " + (state.connection === "offline" ? "offline" : "")
          }
        >
          <span />
          {state.pending
            ? "Saving…"
            : demo
              ? state.localSaved
                ? "Saved on this device"
                : "Local canvas · export to keep"
              : state.connection === "live"
                ? "All changes saved"
                : state.connection === "connecting"
                  ? "Connecting…"
                  : "Disconnected"}
        </span>
        <span>
          {r.width} × {r.height}
          <span className="status-dot">·</span>
          {r.state.filter(Boolean).length.toLocaleString()} painted pixels
        </span>
        <span className="desktop-only">
          {demo
            ? "Your ideas. Your canvas."
            : state.people.length + " in the room"}
        </span>
      </footer>
      {dialog && (
        <RoomDialog
          room={r}
          mode={dialog}
          setMode={setDialog}
          onClose={() => setDialog(null)}
          demo={demo}
          replaceDemo={state.replaceDemo}
        />
      )}
      {exporting && (
        <Modal
          title="Take your little world with you."
          onClose={() => setExporting(false)}
        >
          <div className="form-stack">
            <p>Export an image to share, or a project to keep editing later.</p>
            <label>
              PNG content
              <select
                aria-label="PNG content"
                value={exportScope}
                onChange={(e) =>
                  setExportScope(e.target.value as "canvas" | "layer" | "sheet")
                }
              >
                <option value="canvas">Current frame · visible layers</option>
                <option value="layer">
                  Active layer · {activeLayer!.name}
                </option>
                <option value="sheet">Sprite sheet · all frames</option>
              </select>
            </label>
            <label>
              PNG scale
              <select
                aria-label="PNG scale"
                value={exportScale}
                onChange={(e) => setExportScale(Number(e.target.value))}
              >
                {(exportScope === "sheet"
                  ? [1, 2, 4, 8]
                  : [1, 2, 4, 8, 16]
                ).map((x) => (
                  <option key={x} value={x}>
                    {x}× · {r.width * x} × {r.height * x} px
                  </option>
                ))}
              </select>
            </label>
            {exportScope === "sheet" && (
              <label>
                Sheet columns
                <select
                  aria-label="Sheet columns"
                  value={Math.min(exportColumns, r.frames.length)}
                  onChange={(e) => setExportColumns(Number(e.target.value))}
                >
                  {r.frames.map((_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1} column{i ? "s" : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button className="button primary" onClick={exportPng}>
              <Download size={17} /> Download PNG
            </button>
            {exportScope === "sheet" && (
              <button className="button secondary" onClick={exportTiming}>
                Download timing map
              </button>
            )}
            <button className="button secondary" onClick={exportProject}>
              <Save size={17} /> Download editable project
            </button>
            <p className="small muted">
              Transparent pixels stay transparent. Projects include artwork and
              every frame and layer, with no account or invitation details.
              Onion skin is an editing guide and is never exported.
            </p>
          </div>
        </Modal>
      )}
      {pendingImport && (
        <Modal
          title="Replace this room’s layers?"
          onClose={() => setPendingImport(null)}
        >
          <div className="form-stack">
            <p>
              This opens “{pendingImport.name}” for everyone in this room. All
              imported layers will be preserved.
            </p>
            <p className="notice">
              The current layers will be saved in a checkpoint before
              replacement.
            </p>
            <button
              className="button primary"
              disabled={state.pending}
              onClick={() =>
                void state
                  .replaceProject(pendingImport)
                  .then(() => {
                    setPendingImport(null);
                    setSelection(null);
                  })
                  .catch((e: Error) => notify(e.message))
              }
            >
              Import all layers
            </button>
            <button
              className="button secondary"
              disabled={state.pending}
              onClick={() => setPendingImport(null)}
            >
              Keep current project
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
}
function SparklesIcon() {
  return (
    <span className="tip-sparkle" aria-hidden="true">
      ✳
    </span>
  );
}
