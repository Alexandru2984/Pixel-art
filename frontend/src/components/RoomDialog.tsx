import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Copy, Trash2, Shield, Save, History } from "lucide-react";
import { api } from "../api";
import { useApp } from "../state";
import { sampleArt } from "../editor";
import type { Project } from "../editor";
import type { RoomData } from "../useRoom";
import { Modal } from "./UI";
type Snapshot = { id: number; name: string; createdAt: string };
type Member = { id: number; username: string; role: string };
export type DialogMode = "settings" | "share" | "versions" | "help" | "delete";
export default function RoomDialog({
  room,
  mode,
  setMode,
  onClose,
  demo,
  replaceDemo,
}: {
  room: RoomData;
  mode: DialogMode;
  setMode: (mode: DialogMode) => void;
  onClose: () => void;
  demo: boolean;
  replaceDemo: (p: Project) => Promise<void>;
}) {
  const { notify } = useApp(),
    navigate = useNavigate(),
    [busy, setBusy] = useState(false),
    [link, setLink] = useState(""),
    [members, setMembers] = useState<Member[]>([]),
    [snapshots, setSnapshots] = useState<Snapshot[]>([]),
    [error, setError] = useState(""),
    [restore, setRestore] = useState<number | null>(null),
    [confirmation, setConfirmation] = useState("");
  useEffect(() => {
    let active = true;
    if (mode === "versions")
      api<Snapshot[]>(`/rooms/${room.id}/snapshots`)
        .then((x) => active && setSnapshots(x))
        .catch((e) => active && setError(e.message));
    if (mode === "share" && room.role === "owner")
      api<Member[]>(`/rooms/${room.id}/members`)
        .then((x) => active && setMembers(x))
        .catch((e) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [mode, room.id, room.role]);
  async function action(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await action(async () => {
      if (demo) {
        const width = Number(f.get("size"));
        await replaceDemo({
          format: "pixel-art-v1",
          name: String(f.get("name")),
          width,
          height: width,
          state:
            f.get("template") === "tree"
              ? sampleArt(width, width)
              : Array(width * width).fill(null),
        });
        notify("Your new local canvas is ready.");
      } else {
        await api(`/rooms/${room.id}`, "PATCH", {
          name: f.get("name"),
          description: f.get("description"),
          visibility: f.get("visibility"),
          collaboration: f.get("collaboration"),
          locked: f.get("locked") === "on",
        });
        notify("Room settings saved.");
      }
      onClose();
    });
  }
  async function invitation(role: string) {
    await action(async () => {
      const result = await api<{ url: string }>(
        `/rooms/${room.id}/invites`,
        "POST",
        { role },
      );
      setLink(result.url);
      notify("Invitation created. It expires in seven days.");
    });
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      notify("Link copied.");
    } catch {
      notify("Select the link and copy it manually.");
    }
  }
  const title = {
    settings: demo ? "Start a new local canvas" : "Room settings",
    share: "Better, together.",
    versions: "Saved checkpoints",
    help: "A few little shortcuts",
    delete: "Delete this room?",
  }[mode];
  return (
    <Modal title={title} onClose={onClose}>
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      {mode === "settings" && (
        <form className="form-stack" onSubmit={save}>
          <label>
            Room name
            <input
              name="name"
              defaultValue={room.name}
              required
              maxLength={60}
            />
          </label>
          {demo ? (
            <>
              <p className="notice">
                Starting a new canvas replaces the local draft. Export your
                current project to keep a file. A device copy is kept before
                replacement.
              </p>
              <div className="form-row">
                <label>
                  Size
                  <select name="size" defaultValue="32">
                    {[16, 32, 64, 128].map((x) => (
                      <option key={x} value={x}>
                        {x} × {x}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Starting point
                  <select name="template">
                    <option value="blank">Blank canvas</option>
                    <option value="tree">Little landscape</option>
                  </select>
                </label>
              </div>
            </>
          ) : (
            <>
              <label>
                Description
                <textarea
                  name="description"
                  defaultValue={room.description}
                  maxLength={240}
                  rows={2}
                />
              </label>
              <label>
                Visibility
                <select
                  aria-label="Visibility"
                  name="visibility"
                  defaultValue={room.visibility}
                >
                  <option value="public">Public gallery</option>
                  <option value="private">Private · invitation required</option>
                </select>
              </label>
              <label>
                Who can draw?
                <select
                  aria-label="Who can draw?"
                  name="collaboration"
                  defaultValue={room.collaboration}
                >
                  <option value="open">
                    Any signed-in visitor in a public room
                  </option>
                  <option value="invite">Only invited editors</option>
                </select>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  name="locked"
                  defaultChecked={room.locked}
                />{" "}
                Lock drawing for everyone except you
              </label>
            </>
          )}
          <button className="button primary" disabled={busy}>
            <Save size={16} />
            {busy ? "Saving…" : demo ? "Start new canvas" : "Save settings"}
          </button>
          {!demo && (
            <button
              className="button danger subtle"
              type="button"
              onClick={() => setMode("delete")}
            >
              <Trash2 size={16} /> Delete room
            </button>
          )}
        </form>
      )}
      {mode === "share" && (
        <div className="form-stack">
          <p>
            {room.visibility === "public"
              ? "Anyone with this link can view the room."
              : "This room is private. Share an invitation with the people you want to let in."}
          </p>
          {room.visibility === "public" && (
            <div className="copy-field">
              <input
                aria-label="Public room link"
                value={location.origin + "/room/" + room.id}
                readOnly
                onFocus={(e) => e.target.select()}
              />
              <button
                className="icon-button"
                aria-label="Copy room link"
                onClick={() => void copy(location.origin + "/room/" + room.id)}
              >
                <Copy size={17} />
              </button>
            </div>
          )}
          {room.role === "owner" ? (
            <>
              <div className="form-row">
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => void invitation("editor")}
                >
                  Invite an editor
                </button>
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => void invitation("viewer")}
                >
                  Invite a viewer
                </button>
              </div>
              {link && (
                <>
                  <label>
                    Invitation link
                    <div className="copy-field">
                      <input
                        value={link}
                        readOnly
                        onFocus={(e) => e.target.select()}
                      />
                      <button
                        className="icon-button"
                        aria-label="Copy invitation"
                        onClick={() => void copy(link)}
                      >
                        <Copy size={17} />
                      </button>
                    </div>
                  </label>
                  <p className="small muted">
                    Treat invitations as private. Each link expires in seven
                    days and admits up to 20 people.
                  </p>
                </>
              )}
              <button
                className="text-link"
                disabled={busy}
                onClick={() =>
                  void action(async () => {
                    await api(`/rooms/${room.id}/invites`, "DELETE");
                    setLink("");
                    notify("All outstanding invitations revoked.");
                  })
                }
              >
                Revoke all invitations
              </button>
              <h3>Room members</h3>
              {!members.length ? (
                <p className="small muted">No invited members yet.</p>
              ) : (
                members.map((m) => (
                  <div className="member-row" key={m.id}>
                    <span>
                      {m.username}
                      <small>{m.role}</small>
                    </span>
                    <button
                      className="icon-button"
                      aria-label={"Remove " + m.username}
                      disabled={busy}
                      onClick={() =>
                        void action(async () => {
                          await api(
                            `/rooms/${room.id}/members/${m.id}`,
                            "DELETE",
                          );
                          setMembers((old) => old.filter((x) => x.id !== m.id));
                          notify(
                            "Membership removed. Public open rooms still accept signed-in visitors.",
                          );
                        })
                      }
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))
              )}
              <p className="privacy-note">
                <Shield size={16} /> Choose “Only invited editors” to restrict
                public-room editing.
              </p>
            </>
          ) : (
            <p className="small muted">
              Only the owner can create invitations or change access.
            </p>
          )}
        </div>
      )}
      {mode === "versions" && (
        <div className="form-stack">
          <p>
            Create a named checkpoint before a big change. Keep up to eight per
            room.
          </p>
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget,
                f = new FormData(form);
              void action(async () => {
                await api(`/rooms/${room.id}/snapshots`, "POST", {
                  name: f.get("name"),
                });
                setSnapshots(await api(`/rooms/${room.id}/snapshots`));
                form.reset();
                notify("Checkpoint saved.");
              });
            }}
          >
            <input
              name="name"
              aria-label="Checkpoint name"
              placeholder="Before the big idea…"
              required
              maxLength={60}
            />
            <button className="button primary" disabled={busy}>
              <Save size={16} /> Save
            </button>
          </form>
          {snapshots.length ? (
            snapshots.map((s) => (
              <div className="snapshot-row" key={s.id}>
                <div>
                  <strong>{s.name}</strong>
                  <small>
                    {new Date(
                      s.createdAt.replace(" ", "T") + "Z",
                    ).toLocaleString()}
                  </small>
                </div>
                <button
                  className={
                    "button " + (restore === s.id ? "danger" : "secondary")
                  }
                  disabled={busy}
                  onClick={() => {
                    if (restore !== s.id) {
                      setRestore(s.id);
                      return;
                    }
                    void action(async () => {
                      await api(
                        `/rooms/${room.id}/snapshots/${s.id}/restore`,
                        "POST",
                        { expectedRevision: room.revision, projectVersion: 3 },
                      );
                      notify("Checkpoint restored.");
                      onClose();
                    });
                  }}
                >
                  <History size={15} />
                  {restore === s.id ? "Confirm restore" : "Restore"}
                </button>
              </div>
            ))
          ) : (
            <p className="small muted">
              Your first checkpoint will appear here.
            </p>
          )}
          <p className="small muted">
            Restoring replaces the current canvas for everyone. Export the
            current project first if you want a separate copy.
          </p>
        </div>
      )}
      {mode === "delete" && (
        <div className="form-stack">
          <p>
            This permanently deletes the canvas, checkpoints and invitations.
            Export the project first to keep a copy.
          </p>
          <label>
            Type “{room.name}” to confirm
            <input
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
            />
          </label>
          <button
            className="button danger"
            disabled={busy || confirmation !== room.name}
            onClick={() =>
              void action(async () => {
                await api(`/rooms/${room.id}`, "DELETE");
                navigate("/");
                notify("Room deleted.");
              })
            }
          >
            Delete permanently
          </button>
        </div>
      )}
      {mode === "help" && (
        <div className="help-content">
          <p>Every great little world starts somewhere.</p>
          <dl>
            {[
              ["B / E / F", "Pencil / eraser / fill"],
              ["I / L / R / O", "Eyedropper / line / rectangle / ellipse"],
              ["M / H", "Selection / hand tool"],
              ["Ctrl or ⌘ + Z", "Undo your last action"],
              ["Ctrl or ⌘ + Shift + Z", "Redo"],
              ["Ctrl or ⌘ + S", "Download the project"],
              [", / .", "Previous / next frame"],
              ["Space", "Play / pause animation"],
              ["[ / ]", "Smaller / larger brush"],
              ["Delete", "Clear selected pixels"],
              ["Escape", "Deselect"],
              ["Alt + drag", "Pan the canvas"],
              ["Scroll / two-finger pinch", "Zoom in and out"],
              ["Shift + shape", "Constrain proportions"],
            ].map(([key, value]) => (
              <div key={key}>
                <dt>
                  <kbd>{key}</kbd>
                </dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className="notice">
            Drag inside a selection to move it. Undo keeps later contributions
            from other people. In a saved room, wait for “All changes saved”
            before leaving.
          </p>
        </div>
      )}
    </Modal>
  );
}
