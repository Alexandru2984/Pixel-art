import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Copy, Download, Pencil, Trash2, FolderOpen } from "lucide-react";
import {
  readLibrary,
  changeDeviceProject,
  MAX_DEVICE_PROJECTS,
  LIBRARY_KEY,
} from "../deviceProjects";
import type { DeviceProject } from "../deviceProjects";
import { useApp } from "../state";
import { Empty, Modal, IconButton } from "./UI";
import ProjectPreview from "./ProjectPreview";
import OpenProjectPanel from "./OpenProjectPanel";
import { downloadProject } from "../projectDownload";
export default function DeviceProjects() {
  const { notify } = useApp(),
    [library, setLibrary] = useState(() => readLibrary()),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [dialog, setDialog] = useState<{
      kind: "open" | "rename" | "delete";
      entry: DeviceProject;
      raw: string | null;
    } | null>(null);
  const refresh = () => setLibrary(readLibrary());
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === null || event.key === LIBRARY_KEY)
        setLibrary(readLibrary());
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);
  async function change(
    entry: DeviceProject,
    raw: string | null,
    action: Parameters<typeof changeDeviceProject>[2],
  ) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await changeDeviceProject(entry.id, raw, action);
      refresh();
      setDialog(null);
      notify(
        action.kind === "delete"
          ? "Device copy removed."
          : action.kind === "duplicate"
            ? "Device copy duplicated."
            : "Device project renamed.",
      );
    } catch (e) {
      setError((e as Error).message);
      refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="library-page">
      <section className="library-intro">
        <span className="eyebrow">A LITTLE SHELF FOR YOUR IDEAS</span>
        <h1>
          Made here.
          <br />
          <span className="accent">Kept here.</span>
        </h1>
        <p>
          Saved copies on this device. Pick one up, make a variation, or
          download it for safekeeping.
        </p>
        <div className="hero-actions">
          <Link className="button primary" to="/demo">
            <FolderOpen size={17} />
            Continue local canvas
          </Link>
          <Link className="button secondary" to="/templates">
            Browse templates
          </Link>
        </div>
      </section>
      <div className="section-heading">
        <div>
          <h2>
            Your device projects{" "}
            <span className="muted">
              {library.entries.length} / {MAX_DEVICE_PROJECTS}
            </span>
          </h2>
          <p>
            Up to 8 projects and 3 MB. Copies include all frames and layers.
          </p>
        </div>
        <button className="button secondary compact" onClick={refresh}>
          Refresh projects
        </button>
      </div>
      <p className="notice">
        These copies stay in this browser and are separate from saved rooms.
        Clearing browser data removes them. Download files or save a private
        room for longer-term storage.
      </p>
      {(library.error || error) && (
        <p className="error-message" role="alert">
          {library.error || error}
        </p>
      )}
      {!library.error && !library.entries.length ? (
        <Empty title="Your next idea deserves a little shelf.">
          Use “Save on this device” in the editor. Opening a new template also
          keeps the previous local canvas here.
        </Empty>
      ) : (
        <div className="template-grid">
          {library.entries.map((entry) => (
            <article className="template-card" key={entry.id}>
              <button
                className="template-art"
                aria-label={"Open device project " + entry.project.name}
                onClick={() => {
                  setError("");
                  setDialog({ kind: "open", entry, raw: library.raw });
                }}
              >
                <ProjectPreview project={entry.project} />
                <span className="template-badge">
                  {entry.project.frames.length}{" "}
                  {entry.project.frames.length === 1 ? "frame" : "frames"}
                </span>
              </button>
              <div className="template-card-body">
                <h3>{entry.project.name}</h3>
                <p className="small muted">
                  {entry.project.width} × {entry.project.height} · saved{" "}
                  {new Date(entry.updatedAt).toLocaleDateString()}
                </p>
                <div className="device-project-actions">
                  <button
                    className="button primary compact"
                    onClick={() =>
                      setDialog({ kind: "open", entry, raw: library.raw })
                    }
                  >
                    Open
                  </button>
                  <IconButton
                    label={"Rename device project " + entry.project.name}
                    disabled={busy}
                    onClick={() => {
                      setError("");
                      setDialog({ kind: "rename", entry, raw: library.raw });
                    }}
                  >
                    <Pencil size={16} />
                  </IconButton>
                  <IconButton
                    label={"Duplicate device project " + entry.project.name}
                    disabled={
                      busy || library.entries.length >= MAX_DEVICE_PROJECTS
                    }
                    onClick={() =>
                      void change(entry, library.raw, { kind: "duplicate" })
                    }
                  >
                    <Copy size={16} />
                  </IconButton>
                  <IconButton
                    label={"Download device project " + entry.project.name}
                    onClick={() => downloadProject(entry.project)}
                  >
                    <Download size={16} />
                  </IconButton>
                  <IconButton
                    label={"Delete device project " + entry.project.name}
                    disabled={busy}
                    onClick={() => {
                      setError("");
                      setDialog({ kind: "delete", entry, raw: library.raw });
                    }}
                  >
                    <Trash2 size={16} />
                  </IconButton>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      {dialog && (
        <Modal
          title={
            dialog.kind === "open"
              ? "Open " + dialog.entry.project.name
              : dialog.kind === "rename"
                ? "Rename device project"
                : "Remove this device copy?"
          }
          onClose={() => setDialog(null)}
        >
          <div className="form-stack">
            {error && (
              <p className="error-message" role="alert">
                {error}
              </p>
            )}
            {dialog.kind === "open" ? (
              <OpenProjectPanel project={dialog.entry.project} />
            ) : dialog.kind === "rename" ? (
              <form
                className="form-stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  void change(dialog.entry, dialog.raw, {
                    kind: "rename",
                    name: String(new FormData(e.currentTarget).get("name")),
                  });
                }}
              >
                <label>
                  Project name
                  <input
                    name="name"
                    defaultValue={dialog.entry.project.name}
                    required
                    maxLength={60}
                  />
                </label>
                <button className="button primary" disabled={busy}>
                  Rename project
                </button>
              </form>
            ) : (
              <>
                <p>
                  Remove “{dialog.entry.project.name}” from this browser? The
                  active local canvas and saved server rooms are separate.
                </p>
                <button
                  className="button secondary"
                  onClick={() => downloadProject(dialog.entry.project)}
                >
                  <Download size={16} />
                  Download before removing
                </button>
                <button
                  className="button danger"
                  disabled={busy}
                  onClick={() =>
                    void change(dialog.entry, dialog.raw, { kind: "delete" })
                  }
                >
                  Remove device copy
                </button>
              </>
            )}
          </div>
        </Modal>
      )}
    </main>
  );
}
