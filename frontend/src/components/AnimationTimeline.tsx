import { useEffect, useRef, useState } from "react";
import { Play, Pause, Plus, Copy, Settings2, Layers2 } from "lucide-react";
import { animationFrameAt, composite, frameCells } from "../editor";
import type { Frame, FrameAction, Layer, Pixel } from "../editor";
import type { RoomData } from "../useRoom";
import { IconButton, Modal } from "./UI";

function paint(
  canvas: HTMLCanvasElement | null,
  pixels: Pixel[],
  width: number,
  height: number,
) {
  const ctx = canvas?.getContext("2d");
  if (!ctx) return;
  const image = ctx.createImageData(width, height);
  pixels.forEach((c, i) => {
    if (!c) return;
    image.data[i * 4] = parseInt(c.slice(1, 3), 16);
    image.data[i * 4 + 1] = parseInt(c.slice(3, 5), 16);
    image.data[i * 4 + 2] = parseInt(c.slice(5, 7), 16);
    image.data[i * 4 + 3] = 255;
  });
  ctx.putImageData(image, 0, 0);
}
function Thumbnail({
  frame,
  width,
  height,
}: {
  frame: Frame;
  width: number;
  height: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(
    () =>
      paint(
        ref.current,
        composite(frame.layers, width * height),
        width,
        height,
      ),
    [frame, width, height],
  );
  return <canvas ref={ref} width={width} height={height} aria-hidden="true" />;
}
function Preview({
  room,
  playing,
  stop,
}: {
  room: RoomData;
  playing: boolean;
  stop: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    data = useRef(room);
  useEffect(() => {
    data.current = room;
  });
  useEffect(() => {
    if (!playing) paint(canvas.current, room.state, room.width, room.height);
  }, [playing, room]);
  useEffect(() => {
    if (!playing) return;
    let handle = 0,
      start: number | null = null,
      displayed: Layer[] | null = null;
    const tick = (now: number) => {
      if (start === null) start = now;
      const r = data.current,
        frame = animationFrameAt(r.frames, now - start);
      // Frame layers are replaced on edits, including collaborative updates.
      if (displayed !== frame.layers) {
        paint(
          canvas.current,
          composite(frame.layers, r.width * r.height),
          r.width,
          r.height,
        );
        displayed = frame.layers;
      }
      handle = requestAnimationFrame(tick);
    };
    handle = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(handle);
  }, [playing, room.width, room.height]);
  useEffect(() => {
    const hidden = () => {
      if (document.hidden) stop();
    };
    document.addEventListener("visibilitychange", hidden);
    return () => document.removeEventListener("visibilitychange", hidden);
  }, [stop]);
  return (
    <canvas
      ref={canvas}
      width={room.width}
      height={room.height}
      className="animation-preview"
      aria-label="Animation preview"
    />
  );
}
export default function AnimationTimeline({
  room,
  select,
  action,
  canManage,
  busy,
  demo,
  playing,
  setPlaying,
  onion,
  setOnion,
}: {
  room: RoomData;
  select: (id: string) => void;
  action: (a: FrameAction) => Promise<boolean>;
  canManage: boolean;
  busy: boolean;
  demo: boolean;
  playing: boolean;
  setPlaying: (v: boolean) => void;
  onion: boolean;
  setOnion: (v: boolean) => void;
}) {
  const [settings, setSettings] = useState(false),
    [deleting, setDeleting] = useState(false);
  const active = room.frames.find((f) => f.id === room.activeFrameId)!,
    index = room.frames.indexOf(active),
    free = 65536 - frameCells(room.frames, room.width, room.height),
    area = room.width * room.height;
  const activeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    activeButton.current?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
  }, [room.activeFrameId]);
  return (
    <section className="animation-timeline" aria-label="Animation timeline">
      <div className="timeline-toolbar">
        <strong>
          Frames{" "}
          <small>
            {room.frames.length} / {room.frameLimit}
          </small>
        </strong>
        <div className="timeline-buttons">
          <IconButton
            label={playing ? "Pause animation" : "Play animation"}
            active={playing}
            onClick={() => setPlaying(!playing)}
            disabled={room.frames.length < 2}
          >
            {playing ? <Pause size={17} /> : <Play size={17} />}
          </IconButton>
          <IconButton
            label="Onion skin"
            active={onion}
            disabled={room.frames.length < 2}
            onClick={() => setOnion(!onion)}
          >
            <Layers2 size={17} />
          </IconButton>
          <IconButton
            label="Add blank frame"
            disabled={
              !canManage || busy || room.frames.length >= 16 || free < area
            }
            onClick={() => void action({ action: "add", frameId: active.id })}
          >
            <Plus size={17} />
          </IconButton>
          <IconButton
            label="Duplicate frame"
            disabled={
              !canManage ||
              busy ||
              room.frames.length >= 16 ||
              free < active.layers.length * area
            }
            onClick={() =>
              void action({ action: "duplicate", frameId: active.id })
            }
          >
            <Copy size={17} />
          </IconButton>
          <IconButton
            label="Frame settings"
            disabled={!canManage || busy}
            onClick={() => {
              setDeleting(false);
              setSettings(true);
            }}
          >
            <Settings2 size={17} />
          </IconButton>
        </div>
      </div>
      <div className="timeline-content">
        <Preview room={room} playing={playing} stop={() => setPlaying(false)} />
        <div className="frame-strip" aria-label="Project frames">
          {room.frames.map((f, i) => (
            <button
              key={f.id}
              ref={f.id === active.id ? activeButton : undefined}
              aria-label={`Select frame ${i + 1}: ${f.name}`}
              aria-pressed={f.id === active.id}
              disabled={busy}
              className={"frame-card" + (f.id === active.id ? " selected" : "")}
              onClick={() => select(f.id)}
            >
              <Thumbnail frame={f} width={room.width} height={room.height} />
              <span title={f.name}>
                {i + 1}. {f.name}
              </span>
              <small>{f.duration} ms</small>
            </button>
          ))}
        </div>
      </div>
      {settings && (
        <Modal title="Frame settings" onClose={() => setSettings(false)}>
          <div className="form-stack">
            <form
              className="form-stack"
              key={active.id + active.name + active.duration}
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void action({
                  action: "settings",
                  frameId: active.id,
                  name: String(f.get("name")),
                  duration: Number(f.get("duration")),
                }).then((ok) => {
                  if (ok) setSettings(false);
                });
              }}
            >
              <label>
                Frame name
                <input
                  name="name"
                  defaultValue={active.name}
                  required
                  maxLength={32}
                  disabled={busy || !canManage}
                />
              </label>
              <label>
                Duration (ms)
                <input
                  name="duration"
                  type="number"
                  min={40}
                  max={2000}
                  step={1}
                  defaultValue={active.duration}
                  required
                  disabled={busy || !canManage}
                />
              </label>
              <button className="button primary" disabled={busy || !canManage}>
                Save frame settings
              </button>
            </form>
            <div className="layer-order-controls">
              <button
                disabled={!canManage || busy || index === 0}
                onClick={() =>
                  void action({
                    action: "move",
                    frameId: active.id,
                    direction: -1,
                  })
                }
              >
                Move earlier
              </button>
              <button
                disabled={
                  !canManage || busy || index === room.frames.length - 1
                }
                onClick={() =>
                  void action({
                    action: "move",
                    frameId: active.id,
                    direction: 1,
                  })
                }
              >
                Move later
              </button>
            </div>
            <p className="small muted">
              Each frame has its own layers. All frames share the 65,536 layer
              pixel budget. The first frame is the gallery cover.
            </p>
            {deleting && (
              <p className="notice">
                {demo
                  ? "Export your project first. Deleting a local frame cannot be undone."
                  : "A checkpoint of the full animation will be saved before deletion."}
              </p>
            )}
            <button
              className="button danger"
              disabled={!canManage || busy || room.frames.length === 1}
              onClick={() => {
                if (!deleting) {
                  setDeleting(true);
                  return;
                }
                void action({ action: "delete", frameId: active.id }).then(
                  (ok) => {
                    if (ok) setSettings(false);
                  },
                );
              }}
            >
              {deleting ? "Confirm delete frame" : "Delete frame"}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
