import { useEffect, useRef, useState } from "react";
import { Copy, Eye, EyeOff, Lock, Unlock, Plus, Trash2 } from "lucide-react";
import type { Layer, LayerAction } from "../editor";
import { IconButton, Modal } from "./UI";
function Thumbnail({
  layer,
  width,
  height,
}: {
  layer: Layer;
  width: number;
  height: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    const image = ctx.createImageData(width, height);
    layer.state.forEach((c, i) => {
      if (!c) return;
      image.data[i * 4] = parseInt(c.slice(1, 3), 16);
      image.data[i * 4 + 1] = parseInt(c.slice(3, 5), 16);
      image.data[i * 4 + 2] = parseInt(c.slice(5, 7), 16);
      image.data[i * 4 + 3] = 255;
    });
    ctx.putImageData(image, 0, 0);
  }, [layer.state, width, height]);
  return (
    <canvas
      ref={ref}
      width={width}
      height={height}
      aria-hidden="true"
      className="layer-thumbnail"
    />
  );
}
export default function LayerPanel({
  layers,
  width,
  height,
  limit,
  activeId,
  select,
  action,
  canManage,
  busy,
  demo,
}: {
  layers: Layer[];
  width: number;
  height: number;
  limit: number;
  activeId: string;
  select: (id: string) => void;
  action: (change: LayerAction) => Promise<void>;
  canManage: boolean;
  busy: boolean;
  demo: boolean;
}) {
  const [deleting, setDeleting] = useState<Layer | null>(null);
  const index = layers.findIndex((l) => l.id === activeId),
    active = layers[index] || layers[0];
  return (
    <div className="layer-panel">
      <div className="panel-section layer-heading">
        <div>
          <span className="eyebrow">ONE PIXEL WORLD, MANY PARTS</span>
          <h2>
            Layers{" "}
            <span>
              {layers.length} / {limit}
            </span>
          </h2>
        </div>
        <button
          className="button secondary compact"
          disabled={!canManage || busy || layers.length >= limit}
          onClick={() => void action({ action: "add", layerId: active.id })}
        >
          <Plus size={16} /> Add layer
        </button>
        <p className="small muted">
          Top layers cover the ones below. Pick one to work on its pixels.
        </p>
      </div>
      <div className="layer-list" aria-label="Project layers">
        {layers
          .slice()
          .reverse()
          .map((layer) => (
            <div
              key={layer.id}
              className={
                "layer-row" +
                (layer.id === activeId ? " active" : "") +
                (!layer.visible ? " layer-hidden" : "")
              }
            >
              <button
                className="layer-select"
                aria-label={"Select layer " + layer.name}
                aria-pressed={layer.id === activeId}
                disabled={busy}
                onClick={() => select(layer.id)}
              >
                <Thumbnail layer={layer} width={width} height={height} />
                <span>
                  <strong title={layer.name}>{layer.name}</strong>
                  <small>
                    {layer.locked
                      ? "Locked"
                      : layer.visible
                        ? "Visible"
                        : "Hidden"}
                  </small>
                </span>
              </button>
              <IconButton
                label={
                  (layer.visible ? "Hide" : "Show") + " layer " + layer.name
                }
                disabled={!canManage || busy}
                onClick={() =>
                  void action({
                    action: "visibility",
                    layerId: layer.id,
                    visible: !layer.visible,
                  })
                }
              >
                {layer.visible ? <Eye size={16} /> : <EyeOff size={16} />}
              </IconButton>
              <IconButton
                label={
                  (layer.locked ? "Unlock" : "Lock") + " layer " + layer.name
                }
                disabled={!canManage || busy}
                onClick={() =>
                  void action({
                    action: "lock",
                    layerId: layer.id,
                    locked: !layer.locked,
                  })
                }
              >
                {layer.locked ? <Lock size={15} /> : <Unlock size={15} />}
              </IconButton>
            </div>
          ))}
      </div>
      {canManage ? (
        <div className="panel-section layer-controls">
          <form
            className="form-stack"
            key={active.id + active.name}
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void action({
                action: "rename",
                layerId: active.id,
                name: String(f.get("name")),
              });
            }}
          >
            <label>
              Layer name
              <input
                name="name"
                defaultValue={active.name}
                maxLength={32}
                required
                disabled={busy}
              />
            </label>
            <button className="button secondary compact" disabled={busy}>
              Rename layer
            </button>
          </form>
          <div className="layer-order-controls">
            <button
              disabled={busy || index === layers.length - 1}
              aria-label={"Raise layer " + active.name}
              onClick={() =>
                void action({
                  action: "move",
                  layerId: active.id,
                  direction: 1,
                })
              }
            >
              Raise
            </button>
            <button
              disabled={busy || index === 0}
              aria-label={"Lower layer " + active.name}
              onClick={() =>
                void action({
                  action: "move",
                  layerId: active.id,
                  direction: -1,
                })
              }
            >
              Lower
            </button>
          </div>
          <button
            className="button secondary compact"
            disabled={busy || layers.length >= limit}
            onClick={() =>
              void action({ action: "duplicate", layerId: active.id })
            }
          >
            <Copy size={15} /> Duplicate layer
          </button>
          <button
            className="button danger compact"
            disabled={busy || layers.length === 1}
            onClick={() => setDeleting(active)}
          >
            <Trash2 size={15} /> Delete layer
          </button>
        </div>
      ) : (
        <p className="panel-section small muted">
          The room owner manages layer settings. Editors can draw on visible,
          unlocked layers.
        </p>
      )}
      <p className="panel-section small muted">
        Hidden layers stay in editable exports. Up to 65,536 layer pixels per
        project.
      </p>
      {deleting && (
        <Modal title="Delete this layer?" onClose={() => setDeleting(null)}>
          <div className="form-stack">
            <p>Remove “{deleting.name}” and its pixels?</p>
            <p className="notice">
              {demo
                ? "Export your project first. Deleting a local layer cannot be undone."
                : "A checkpoint of every layer will be saved first. You can recover it from Checkpoints."}
            </p>
            <button
              className="button danger"
              disabled={busy}
              onClick={() => {
                void action({ action: "delete", layerId: deleting.id });
                setDeleting(null);
              }}
            >
              Delete this layer
            </button>
            <button
              className="button secondary"
              onClick={() => setDeleting(null)}
            >
              Keep layer
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
