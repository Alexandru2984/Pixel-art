import { useEffect, useRef, useState, useCallback } from "react";
import type { PointerEvent } from "react";
import { Minus, Plus, Scan, MousePointer2 } from "lucide-react";
import {
  flood,
  marks,
  rectangle,
  inside,
  moveSelection,
  composite,
} from "../editor";
import type { Change, Pixel, Point, Rect, Tool, Layer } from "../editor";
import type { RoomData, Cursor } from "../useRoom";
import { IconButton } from "./UI";
type Props = {
  room: RoomData;
  layer: Layer;
  tool: Tool;
  color: string;
  size: number;
  filled: boolean;
  mirrorX: boolean;
  mirrorY: boolean;
  grid: boolean;
  onion: Pixel[] | null;
  canEdit: boolean;
  selection: Rect | null;
  setSelection: (r: Rect | null) => void;
  commit: (p: Change[], layerId?: string, frameId?: string) => Promise<void>;
  pick: (c: string) => void;
  cursor: (x: number, y: number) => void;
  cursors: Record<string, Cursor>;
};
type Gesture = {
  type: "draw" | "pan" | "select" | "move";
  start: Point;
  last: Point;
  client: Point;
  pan: Point;
  base: Pixel[];
  pixels: Map<number, Pixel>;
  selection: Rect | null;
  layerId: string;
  frameId: string;
};
export default function DrawingCanvas(p: Props) {
  const stage = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    gesture = useRef<Gesture | null>(null),
    pointers = useRef(new Map<number, Point>()),
    pinch = useRef<{ distance: number; zoom: number } | null>(null);
  const [zoom, setZoom] = useState(8),
    [pan, setPan] = useState({ x: 0, y: 0 }),
    [draft, setDraft] = useState(new Map<number, Pixel>());
  const fit = useCallback(() => {
    const bounds = stage.current?.getBoundingClientRect();
    if (bounds) {
      setZoom(
        Math.max(
          1,
          Math.min(
            24,
            (bounds.width - 72) / p.room.width,
            (bounds.height - 112) / p.room.height,
          ),
        ),
      );
      setPan({ x: 0, y: 0 });
    }
  }, [p.room.width, p.room.height]);
  useEffect(() => {
    const observer = new ResizeObserver(() => fit());
    if (stage.current) observer.observe(stage.current);
    return () => observer.disconnect();
  }, [fit]);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const image = ctx.createImageData(p.room.width, p.room.height);
    const layers =
      draft.size &&
      gesture.current?.frameId === p.room.activeFrameId &&
      gesture.current.layerId === p.layer.id
        ? p.room.layers.map((l) =>
            l.id === p.layer.id
              ? {
                  ...l,
                  state: l.state.map((c, i) =>
                    draft.has(i) ? draft.get(i)! : c,
                  ),
                }
              : l,
          )
        : p.room.layers;
    composite(layers, p.room.width * p.room.height).forEach((c, i) => {
      if (c) {
        image.data[i * 4] = parseInt(c.slice(1, 3), 16);
        image.data[i * 4 + 1] = parseInt(c.slice(3, 5), 16);
        image.data[i * 4 + 2] = parseInt(c.slice(5, 7), 16);
        image.data[i * 4 + 3] = 255;
      } else if (p.onion?.[i]) {
        image.data[i * 4] = 255;
        image.data[i * 4 + 1] = 110;
        image.data[i * 4 + 2] = 160;
        image.data[i * 4 + 3] = 85;
      }
    });
    ctx.putImageData(image, 0, 0);
  }, [
    p.room.layers,
    p.room.width,
    p.room.height,
    p.room.activeFrameId,
    p.layer.id,
    p.onion,
    draft,
  ]);
  function logical(clientX: number, clientY: number, clamp = false) {
    const r = canvas.current!.getBoundingClientRect();
    let x = Math.floor(((clientX - r.left) / r.width) * p.room.width),
      y = Math.floor(((clientY - r.top) / r.height) * p.room.height);
    if (clamp) {
      x = Math.max(0, Math.min(p.room.width - 1, x));
      y = Math.max(0, Math.min(p.room.height - 1, y));
    }
    return { x, y };
  }
  function stamp(g: Gesture, point: Point, shift: boolean) {
    let end = point;
    if (shift && ["line", "rectangle", "ellipse"].includes(p.tool)) {
      const dx = point.x - g.start.x,
        dy = point.y - g.start.y,
        d = Math.max(Math.abs(dx), Math.abs(dy));
      end = {
        x: Math.max(
          0,
          Math.min(p.room.width - 1, g.start.x + Math.sign(dx) * d),
        ),
        y: Math.max(
          0,
          Math.min(p.room.height - 1, g.start.y + Math.sign(dy) * d),
        ),
      };
    }
    const shape = ["line", "rectangle", "ellipse"].includes(p.tool);
    if (shape) g.pixels.clear();
    for (const i of marks(
      p.tool,
      shape ? g.start : g.last,
      end,
      p.room.width,
      p.room.height,
      p.size,
      p.filled,
      p.mirrorX,
      p.mirrorY,
    ))
      g.pixels.set(i, p.tool === "eraser" ? null : p.color);
    g.last = point;
    setDraft(new Map(g.pixels));
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 && e.button !== 1) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom };
      gesture.current = null;
      setDraft(new Map());
      return;
    }
    if (pointers.current.size > 2) return;
    const point = logical(e.clientX, e.clientY),
      g: Gesture = {
        type: "draw",
        start: point,
        last: point,
        client: { x: e.clientX, y: e.clientY },
        pan,
        base: p.layer.state.slice(),
        pixels: new Map(),
        selection: p.selection,
        layerId: p.layer.id,
        frameId: p.room.activeFrameId,
      };
    if (p.tool === "pan" || e.button === 1 || e.altKey) {
      g.type = "pan";
      gesture.current = g;
      return;
    }
    if (
      !p.canEdit ||
      point.x < 0 ||
      point.y < 0 ||
      point.x >= p.room.width ||
      point.y >= p.room.height
    )
      return;
    if (p.tool === "picker") {
      const c = p.room.state[point.y * p.room.width + point.x];
      if (c) p.pick(c);
      return;
    }
    if (p.tool === "fill") {
      const pixels = flood(g.base, p.room.width, p.room.height, point, p.color);
      void p.commit(
        pixels.map((i) => ({ i, color: p.color, expected: g.base[i] })),
        g.layerId,
        g.frameId,
      );
      return;
    }
    if (p.tool === "select") {
      g.type = p.selection && inside(point, p.selection) ? "move" : "select";
      if (g.type === "select")
        p.setSelection({ x: point.x, y: point.y, w: 1, h: 1 });
      gesture.current = g;
      return;
    }
    gesture.current = g;
    stamp(g, point, e.shiftKey);
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (pointers.current.has(e.pointerId))
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      setZoom(
        Math.max(
          1,
          Math.min(
            40,
            (pinch.current.zoom * Math.hypot(a.x - b.x, a.y - b.y)) /
              Math.max(1, pinch.current.distance),
          ),
        ),
      );
      return;
    }
    const point = logical(e.clientX, e.clientY, true),
      g = gesture.current;
    p.cursor(point.x, point.y);
    if (!g) return;
    if (g.type === "pan") {
      setPan({
        x: g.pan.x + e.clientX - g.client.x,
        y: g.pan.y + e.clientY - g.client.y,
      });
      return;
    }
    if (
      !p.canEdit ||
      g.layerId !== p.layer.id ||
      g.frameId !== p.room.activeFrameId
    ) {
      gesture.current = null;
      setDraft(new Map());
      return;
    }
    if (g.type === "select") {
      p.setSelection(rectangle(g.start, point));
      return;
    }
    if (g.type === "move" && g.selection) {
      const changes = moveSelection(
        g.base,
        p.room.width,
        p.room.height,
        g.selection,
        point.x - g.start.x,
        point.y - g.start.y,
      );
      g.pixels = new Map(changes.map((c) => [c.i, c.color]));
      g.last = point;
      setDraft(new Map(g.pixels));
      return;
    }
    stamp(g, point, e.shiftKey);
  }
  async function up(e: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId);
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId);
    if (pinch.current) {
      if (pointers.current.size < 2) pinch.current = null;
      gesture.current = null;
      return;
    }
    const g = gesture.current;
    gesture.current = null;
    if (
      !g ||
      !p.canEdit ||
      g.layerId !== p.layer.id ||
      g.frameId !== p.room.activeFrameId ||
      !["draw", "move"].includes(g.type)
    ) {
      setDraft(new Map());
      return;
    }
    const changes = [...g.pixels]
      .filter(([i, c]) => c !== g.base[i])
      .map(([i, color]) => ({ i, color, expected: g.base[i] }));
    await p.commit(changes, g.layerId, g.frameId);
    setDraft(new Map());
    if (g.type === "move") p.setSelection(null);
  }
  function cancel(e: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId);
    pinch.current = null;
    gesture.current = null;
    setDraft(new Map());
  }
  useEffect(() => {
    const element = stage.current;
    const wheel = (event: globalThis.WheelEvent) => {
      if ((event.target as Element).closest(".zoom-controls")) return;
      event.preventDefault();
      setZoom((z) =>
        Math.max(1, Math.min(40, z * (event.deltaY > 0 ? 0.9 : 1.1))),
      );
    };
    element?.addEventListener("wheel", wheel, { passive: false });
    return () => element?.removeEventListener("wheel", wheel);
  }, []);
  return (
    <div
      ref={stage}
      className={"canvas-stage tool-" + p.tool}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={(e) => void up(e)}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
      aria-label="Drawing workspace"
    >
      <div className="canvas-coordinate-label">
        {p.room.width} × {p.room.height} · {p.layer.name}
      </div>
      <div
        className="canvas-paper"
        style={{
          width: p.room.width * zoom,
          height: p.room.height * zoom,
          transform: `translate(calc(-50% + ${pan.x}px),calc(-50% + ${pan.y}px))`,
        }}
      >
        <canvas
          ref={canvas}
          width={p.room.width}
          height={p.room.height}
          aria-label="Pixel art canvas"
          style={{ width: "100%", height: "100%" }}
        />
        {p.grid && zoom >= 4 && (
          <div
            className="canvas-grid"
            style={{ backgroundSize: `${zoom}px ${zoom}px` }}
          />
        )}
        {p.selection && (
          <div
            className="canvas-selection"
            style={{
              left: p.selection.x * zoom,
              top: p.selection.y * zoom,
              width: p.selection.w * zoom,
              height: p.selection.h * zoom,
            }}
          />
        )}
        {Object.values(p.cursors)
          .filter((c) => (c.frameId || "base") === p.room.activeFrameId)
          .map((c) => (
            <div
              key={c.id}
              className="live-cursor"
              style={{ left: (c.x + 0.5) * zoom, top: (c.y + 0.5) * zoom }}
            >
              <MousePointer2 size={16} fill="currentColor" />
              <span>{c.username}</span>
            </div>
          ))}
      </div>
      <div
        className="zoom-controls"
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        <IconButton
          label="Zoom out"
          onClick={() => setZoom((z) => Math.max(1, z / 1.2))}
        >
          <Minus size={16} />
        </IconButton>
        <span>{Math.round(zoom * 100)}%</span>
        <IconButton
          label="Zoom in"
          onClick={() => setZoom((z) => Math.min(40, z * 1.2))}
        >
          <Plus size={16} />
        </IconButton>
        <span className="control-divider" />
        <IconButton label="Fit canvas" onClick={fit}>
          <Scan size={17} />
        </IconButton>
      </div>
      <div className="canvas-hint">
        {p.tool === "select"
          ? "Drag to select · drag inside to move"
          : p.tool === "pan"
            ? "Drag to move around"
            : "Alt + drag to pan · scroll or pinch to zoom"}
      </div>
    </div>
  );
}
