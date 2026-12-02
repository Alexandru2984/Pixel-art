import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Plus,
  Search,
  Star,
  Users,
  Lock,
  Upload,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Palette,
  MousePointer2,
} from "lucide-react";
import { api } from "../api";
import { parseProject, sampleArt, projectFile } from "../editor";
import { useApp, readLocal, writeLocal } from "../state";
import { Empty, Modal } from "./UI";
export type RoomMeta = {
  id: number;
  name: string;
  description: string;
  width: number;
  height: number;
  visibility: "public" | "private";
  collaboration: "open" | "invite";
  locked: boolean;
  revision: number;
  updatedAt: string;
  owner: string;
  role?: "owner" | "editor" | "viewer";
  frameCount?: number;
};
type Listing = {
  rooms: RoomMeta[];
  page: number;
  pages: number;
  total: number;
};
function DemoPreview() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    sampleArt().forEach((c, i) => {
      if (c) {
        ctx.fillStyle = c;
        ctx.fillRect(i % 32, Math.floor(i / 32), 1, 1);
      }
    });
  }, []);
  return (
    <canvas
      ref={ref}
      width={32}
      height={32}
      className="hero-art"
      aria-label="Pixel landscape with a bright green tree and a little sun"
    />
  );
}
export default function Gallery() {
  const { session, notify } = useApp(),
    navigate = useNavigate(),
    [q, setQ] = useState(""),
    [scope, setScope] = useState("public"),
    [sort, setSort] = useState("updated"),
    [page, setPage] = useState(1),
    [listing, setListing] = useState<Listing | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(true),
    [reload, setReload] = useState(0),
    [create, setCreate] = useState(false),
    [saving, setSaving] = useState(false);
  const [favorites, setFavorites] = useState<number[]>(() => {
      try {
        const ids = JSON.parse(readLocal("favorites", "[]"));
        return Array.isArray(ids)
          ? ids.filter(Number.isSafeInteger).slice(0, 60)
          : [];
      } catch {
        return [];
      }
    }),
    file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setBusy(true);
      setError("");
      api<Listing>(
        "/rooms?" +
          new URLSearchParams({
            q,
            scope,
            sort,
            page: String(page),
            ids: favorites.join(","),
          }),
      )
        .then((data) => {
          if (active) setListing(data);
        })
        .catch((e) => {
          if (active) setError(e.message);
        })
        .finally(() => {
          if (active) setBusy(false);
        });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [q, scope, sort, page, reload, session.user?.id, favorites]);
  function favorite(id: number) {
    const next = favorites.includes(id)
      ? favorites.filter((x) => x !== id)
      : [...favorites.slice(-59), id];
    setFavorites(next);
    writeLocal("favorites", JSON.stringify(next));
  }
  async function createRoom(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    const f = new FormData(e.currentTarget);
    try {
      const room = await api<RoomMeta>("/rooms", "POST", {
        name: f.get("name"),
        description: f.get("description"),
        width: Number(f.get("size")),
        height: Number(f.get("size")),
        visibility: f.get("visibility"),
        collaboration: f.get("collaboration"),
      });
      navigate("/room/" + room.id);
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  async function importProject(file?: File) {
    if (!file) return;
    try {
      if (file.size > 1000000)
        throw new Error("Choose a project smaller than 1 MB.");
      const p = parseProject(JSON.parse(await file.text()));
      const r = await api<RoomMeta>("/import", "POST", {
        ...projectFile(p),
        visibility: "private",
        collaboration: "invite",
      });
      navigate("/room/" + r.id);
      notify("Project imported into a private room.");
    } catch (e) {
      notify((e as Error).message);
    }
  }
  return (
    <main className="gallery-page">
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">
            <span className="tiny-square" /> A SPACE FOR SMALL MASTERPIECES
          </span>
          <h1>
            Small pixels.
            <br />
            <span className="accent">Big possibilities.</span>
          </h1>
          <p>
            A canvas, a few colors, and whatever comes to mind.
            <br className="desktop-only" /> Make pixel art together, one tiny
            square at a time.
          </p>
          <div className="hero-actions">
            <Link className="button primary large" to="/demo">
              <Palette size={18} /> Start drawing
            </Link>
            <button
              className="button secondary large"
              onClick={() =>
                document.getElementById("gallery")?.scrollIntoView({
                  behavior: matchMedia("(prefers-reduced-motion: reduce)")
                    .matches
                    ? "instant"
                    : "smooth",
                })
              }
            >
              Explore the gallery
            </button>
          </div>
          <div className="hero-notes">
            <span>
              <MousePointer2 size={15} /> Try without signing up
            </span>
            <span>
              <Users size={15} /> Create with friends
            </span>
          </div>
        </div>
        <Link
          to="/demo"
          className="hero-preview"
          aria-label="Open the interactive pixel art demo"
        >
          <div className="preview-window-bar">
            <span />
            <span />
            <span />
            <small>little-world.pixel</small>
            <span className="window-size">32 × 32</span>
          </div>
          <div className="hero-checker">
            <DemoPreview />
            <span className="fake-cursor">
              <MousePointer2 size={19} fill="currentColor" />
              <b>You, probably</b>
            </span>
          </div>
          <div className="preview-caption">
            <span>
              <Sparkles size={16} /> An idea waiting to happen
            </span>
            <span>Open canvas</span>
          </div>
        </Link>
      </section>
      <section className="template-callout">
        <div>
          <span className="eyebrow">A LITTLE HELP GETTING STARTED</span>
          <h2>Borrow a spark. Make it yours.</h2>
          <p>
            Editable worlds, sprites, patterns and animations. Pick a palette
            and follow today’s creative prompt.
          </p>
        </div>
        <Link className="button primary" to="/templates">
          <Sparkles size={17} />
          Browse templates
        </Link>
      </section>
      <section className="gallery-section" id="gallery">
        <div className="section-heading">
          <div>
            <span className="eyebrow">THE COMMUNITY CANVAS</span>
            <h2>A little inspiration.</h2>
            <p>Browse public rooms, or pick up where you left off.</p>
          </div>
          <div className="gallery-actions">
            {session.user && (
              <>
                <input
                  type="file"
                  accept=".json"
                  hidden
                  ref={file}
                  onChange={(e) => {
                    void importProject(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                <button
                  className="button secondary"
                  onClick={() => file.current?.click()}
                >
                  <Upload size={16} /> Import project
                </button>
              </>
            )}
            <button
              className="button primary"
              onClick={() =>
                session.user ? setCreate(true) : navigate("/auth?mode=register")
              }
            >
              <Plus size={18} /> New room
            </button>
          </div>
        </div>
        <div className="gallery-controls">
          <div className="tabs" aria-label="Gallery collection">
            {[
              ["public", "Explore"],
              ...(session.user
                ? [
                    ["mine", "My rooms"],
                    ["shared", "Shared with me"],
                  ]
                : []),
              ["favorites", "Favorites"],
            ].map(([value, label]) => (
              <button
                key={value}
                className={scope === value ? "selected" : ""}
                aria-pressed={scope === value}
                onClick={() => {
                  setScope(value);
                  setPage(1);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="gallery-filters">
            <label className="search-field">
              <Search size={17} />
              <input
                aria-label="Search rooms"
                placeholder="Find a little world…"
                value={q}
                maxLength={80}
                onChange={(e) => {
                  setQ(e.target.value);
                  setPage(1);
                }}
              />
            </label>
            <select
              aria-label="Sort rooms"
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setPage(1);
              }}
            >
              <option value="updated">Recently active</option>
              <option value="newest">Newest first</option>
              <option value="name">Name A–Z</option>
            </select>
          </div>
        </div>
        {error ? (
          <div className="error-panel" role="alert">
            <p>{error}</p>
            <button
              className="button secondary"
              onClick={() => setReload(reload + 1)}
            >
              Try again
            </button>
          </div>
        ) : busy ? (
          <div
            className="room-grid"
            aria-label="Loading rooms"
            aria-busy="true"
          >
            {Array.from({ length: 3 }, (_, i) => (
              <div className="room-skeleton" key={i} />
            ))}
          </div>
        ) : !listing?.rooms.length ? (
          <Empty
            title={
              scope === "favorites"
                ? "Keep your favorites close."
                : "A blank canvas is a good start."
            }
          >
            {q
              ? "No rooms match that search. Try another name."
              : scope === "favorites"
                ? "Tap the star on a room to find it here."
                : "Create a room, or try the local editor to make your first artwork."}
          </Empty>
        ) : (
          <>
            <div className="room-grid">
              {listing.rooms.map((r) => (
                <article className="room-card" key={r.id}>
                  <Link
                    to={"/room/" + r.id}
                    className="room-thumbnail"
                    aria-label={"Open " + r.name}
                  >
                    <img
                      src={
                        "/api/rooms/" +
                        r.id +
                        "/preview.svg?revision=" +
                        r.revision
                      }
                      alt={"Pixel artwork preview for " + r.name}
                      loading="lazy"
                    />
                    <span className="room-size">
                      {r.width} × {r.height}
                    </span>
                    {r.visibility === "private" && (
                      <span className="private-badge">
                        <Lock size={12} /> Private
                      </span>
                    )}
                  </Link>
                  <div className="room-card-body">
                    <div className="room-card-title">
                      <Link to={"/room/" + r.id}>
                        <h3>{r.name}</h3>
                      </Link>
                      <button
                        className={
                          "favorite-button" +
                          (favorites.includes(r.id) ? " selected" : "")
                        }
                        aria-label={
                          (favorites.includes(r.id)
                            ? "Remove favorite "
                            : "Favorite ") + r.name
                        }
                        aria-pressed={favorites.includes(r.id)}
                        onClick={() => favorite(r.id)}
                      >
                        <Star
                          size={18}
                          fill={
                            favorites.includes(r.id) ? "currentColor" : "none"
                          }
                        />
                      </button>
                    </div>
                    <p>{r.description || "A little world in progress."}</p>
                    <div className="room-card-meta">
                      <span className="avatar tiny">
                        {r.owner.slice(0, 1).toUpperCase()}
                      </span>
                      <span>{r.owner}</span>
                      <span className="collab-label">
                        {r.locked
                          ? "Read-only"
                          : r.collaboration === "open"
                            ? "Open studio"
                            : "Invite only"}
                      </span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
            <div className="pagination">
              <span>
                {listing.total} {listing.total === 1 ? "room" : "rooms"}
              </span>
              <div>
                <button
                  className="icon-button"
                  aria-label="Previous page"
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                >
                  <ChevronLeft size={18} />
                </button>
                <span>
                  Page {page} of {listing.pages}
                </span>
                <button
                  className="icon-button"
                  aria-label="Next page"
                  disabled={page >= listing.pages}
                  onClick={() => setPage(page + 1)}
                >
                  <ChevronRight size={18} />
                </button>
              </div>
            </div>
          </>
        )}
      </section>
      <section className="bottom-note">
        <span className="tiny-square" />
        <p>
          No downloads. No complicated setup.
          <br />
          <strong>Just you and your next idea.</strong>
        </p>
        <Link className="button secondary" to="/demo">
          Find your flow
        </Link>
      </section>
      {create && (
        <Modal title="A new little world" onClose={() => setCreate(false)}>
          <form className="form-stack" onSubmit={createRoom}>
            <label>
              Room name
              <input
                name="name"
                required
                maxLength={60}
                placeholder="e.g. Our tiny planet"
                autoFocus
              />
            </label>
            <label>
              Description
              <textarea
                name="description"
                maxLength={240}
                placeholder="What are we making?"
                rows={2}
              />
            </label>
            <div className="form-row">
              <label>
                Canvas size
                <select aria-label="Canvas size" name="size" defaultValue="32">
                  <option value="16">16 × 16 · Tiny</option>
                  <option value="32">32 × 32 · Classic</option>
                  <option value="64">64 × 64 · Detailed</option>
                  <option value="128">128 × 128 · Ambitious</option>
                </select>
              </label>
              <label>
                Visibility
                <select
                  aria-label="Visibility"
                  name="visibility"
                  defaultValue="public"
                >
                  <option value="public">Public gallery</option>
                  <option value="private">Private</option>
                </select>
              </label>
            </div>
            <label>
              Who can draw?
              <select
                aria-label="Who can draw?"
                name="collaboration"
                defaultValue="open"
              >
                <option value="open">
                  Any signed-in visitor in a public room
                </option>
                <option value="invite">Only invited editors</option>
              </select>
            </label>
            <p className="small muted">
              Private rooms always require an invitation. Visitors can look at
              public rooms without signing in.
            </p>
            <button className="button primary" disabled={saving}>
              {saving ? "Creating…" : "Create room"}
            </button>
          </form>
        </Modal>
      )}
    </main>
  );
}
