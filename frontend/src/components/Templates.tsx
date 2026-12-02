import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Search, Star, Sparkles, ArrowRight, Copy } from "lucide-react";
import {
  TEMPLATES,
  TEMPLATE_PALETTES,
  getTemplate,
  templatePalette,
  makeTemplate,
  dailyPrompt,
} from "../templates";
import { useApp, readLocal, writeLocal } from "../state";
import { Modal, Empty } from "./UI";
import ProjectPreview from "./ProjectPreview";
import OpenProjectPanel from "./OpenProjectPanel";
function savedTemplates() {
  try {
    const raw = readLocal("template-favorites", "[]");
    if (raw.length > 4096) return [];
    const values: unknown = JSON.parse(raw);
    return Array.isArray(values)
      ? values
          .filter((v): v is string => typeof v === "string" && !!getTemplate(v))
          .slice(0, TEMPLATES.length)
      : [];
  } catch {
    return [];
  }
}
export default function Templates() {
  const [params, setParams] = useSearchParams(),
    { notify } = useApp(),
    [q, setQ] = useState(""),
    [category, setCategory] = useState("All"),
    [onlySaved, setOnlySaved] = useState(false),
    [favorites, setFavorites] = useState(savedTemplates),
    [day, setDay] = useState(() => dailyPrompt());
  const palette =
      templatePalette(params.get("palette") || "")?.id || "daylight",
    scale = params.get("scale") === "2" ? 2 : 1,
    active = getTemplate(params.get("template") || "");
  const previews = useMemo(
    () =>
      TEMPLATES.map((t) => ({
        template: t,
        project: makeTemplate(t.id, palette),
      })),
    [palette],
  );
  const project = useMemo(
    () => (active ? makeTemplate(active.id, palette, scale) : null),
    [active, palette, scale],
  );
  const visible = previews.filter(
    ({ template: t }) =>
      (category === "All" || t.category === category) &&
      (!onlySaved || favorites.includes(t.id)) &&
      (t.name + " " + t.description + " " + t.category)
        .toLowerCase()
        .includes(q.toLowerCase().trim()),
  );
  useEffect(() => {
    const timer = setInterval(() => setDay(dailyPrompt()), 60000),
      changed = (event: StorageEvent) => {
        if (event.key === null || event.key === "pixel-template-favorites")
          setFavorites(savedTemplates());
      };
    window.addEventListener("storage", changed);
    return () => {
      clearInterval(timer);
      window.removeEventListener("storage", changed);
    };
  }, []);
  function choose(id: string) {
    setParams({ template: id, palette, scale: "1" });
  }
  function favorite(id: string) {
    const next = favorites.includes(id)
      ? favorites.filter((x) => x !== id)
      : [...favorites, id];
    if (writeLocal("template-favorites", JSON.stringify(next)))
      setFavorites(next);
    else
      notify(
        "Browser storage is unavailable. Download the template to keep it.",
      );
  }
  const shareUrl = active
    ? location.origin +
      "/templates?" +
      new URLSearchParams({
        template: active.id,
        palette,
        scale: String(scale),
      })
    : "";
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      notify("Template link copied.");
    } catch {
      notify("Select the template link and copy it manually.");
    }
  }
  return (
    <main className="library-page">
      <section className="library-intro">
        <span className="eyebrow">A HEAD START FOR YOUR NEXT IDEA</span>
        <h1>
          Small starts.
          <br />
          <span className="accent">Your next world.</span>
        </h1>
        <p>
          Twelve editable starting points. Four palettes. Room to make every
          pixel yours.
        </p>
        <div className="hero-notes">
          <span>
            <Sparkles size={15} />
            Layers and frames included
          </span>
          <Link className="text-link" to="/projects">
            Your device projects <ArrowRight size={15} />
          </Link>
        </div>
      </section>
      <section className="daily-prompt" aria-label="Daily creative prompt">
        <div>
          <span className="eyebrow">TODAY’S TINY CHALLENGE · {day.date}</span>
          <h2>{day.title}</h2>
          <p>{day.description}</p>
          <small>One creative prompt each day · changes at midnight UTC</small>
        </div>
        <button
          className="button primary"
          onClick={() => choose(day.templateId)}
        >
          Try today’s prompt <ArrowRight size={16} />
        </button>
      </section>
      <section aria-label="Template library">
        <div className="section-heading">
          <div>
            <h2>Find a starting point.</h2>
            <p>
              Browse, customize, then open a local canvas or download an
              editable file.
            </p>
          </div>
          <Link className="button secondary" to="/demo">
            Continue local canvas
          </Link>
        </div>
        <div className="template-filters">
          <label className="search-field">
            <Search size={17} />
            <input
              aria-label="Search templates"
              placeholder="A cat, a campfire, a little world…"
              value={q}
              maxLength={60}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          <label>
            Category
            <select
              aria-label="Template category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {["All", "Worlds", "Sprites", "Patterns", "Animation"].map(
                (c) => (
                  <option key={c}>{c}</option>
                ),
              )}
            </select>
          </label>
          <label>
            Palette
            <select
              aria-label="Template palette"
              value={palette}
              onChange={(e) => setParams({ palette: e.target.value })}
            >
              {TEMPLATE_PALETTES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <button
            className={
              "button secondary compact" + (onlySaved ? " selected" : "")
            }
            aria-pressed={onlySaved}
            onClick={() => setOnlySaved(!onlySaved)}
          >
            <Star size={15} />
            Saved templates
          </button>
        </div>
        <p className="small muted" role="status">
          {visible.length} {visible.length === 1 ? "template" : "templates"} ·
          all free to edit
        </p>
        {visible.length ? (
          <div className="template-grid">
            {visible.map(({ template: t, project: p }) => (
              <article className="template-card" key={t.id}>
                <button
                  className="template-art"
                  aria-label={"Customize " + t.name}
                  onClick={() => choose(t.id)}
                >
                  <ProjectPreview project={p} />
                  <span className="template-badge">
                    {t.frames > 1 ? t.frames + " frames" : t.category}
                  </span>
                </button>
                <div className="template-card-body">
                  <div className="room-card-title">
                    <h3>{t.name}</h3>
                    <button
                      className={
                        "favorite-button" +
                        (favorites.includes(t.id) ? " selected" : "")
                      }
                      aria-label={
                        (favorites.includes(t.id)
                          ? "Unsave template "
                          : "Save template ") + t.name
                      }
                      aria-pressed={favorites.includes(t.id)}
                      onClick={() => favorite(t.id)}
                    >
                      <Star
                        size={17}
                        fill={
                          favorites.includes(t.id) ? "currentColor" : "none"
                        }
                      />
                    </button>
                  </div>
                  <p>{t.description}</p>
                  <div className="template-card-footer">
                    <small>
                      {t.size} × {t.size} · 2 layers / frame
                    </small>
                    <button className="text-link" onClick={() => choose(t.id)}>
                      Make it yours <ArrowRight size={14} />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <Empty title="A different kind of inspiration?">
            Try another search or category, or save a template with its star.
          </Empty>
        )}
      </section>
      {params.get("template") && !active && (
        <p className="notice">
          That template is unavailable. Choose one from the library.
        </p>
      )}
      {active && project && (
        <Modal
          title={active.name}
          onClose={() => setParams({ palette }, { replace: true })}
          wide
        >
          <div className="template-detail">
            <div>
              <ProjectPreview project={project} controls />
              <p className="small muted">{active.tip}</p>
            </div>
            <div className="form-stack">
              <p>{active.description}</p>
              <div className="form-row">
                <label>
                  Color palette
                  <select
                    aria-label="Starter palette"
                    value={palette}
                    onChange={(e) =>
                      setParams(
                        {
                          template: active.id,
                          palette: e.target.value,
                          scale: String(scale),
                        },
                        { replace: true },
                      )
                    }
                  >
                    {TEMPLATE_PALETTES.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Canvas size
                  <select
                    aria-label="Starter size"
                    value={scale}
                    onChange={(e) =>
                      setParams(
                        { template: active.id, palette, scale: e.target.value },
                        { replace: true },
                      )
                    }
                  >
                    {[1, 2].map((n) => (
                      <option value={n} key={n}>
                        {active.size * n} × {active.size * n}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <p className="small muted">
                {active.frames} {active.frames === 1 ? "frame" : "frames"} · 2
                editable layers per frame
              </p>
              <OpenProjectPanel project={project} />
              <details className="template-share">
                <summary>Share this starting point</summary>
                <label>
                  Template link
                  <input
                    aria-label="Template link"
                    value={shareUrl}
                    readOnly
                    onFocus={(e) => e.target.select()}
                  />
                </label>
                <button
                  className="button secondary compact"
                  onClick={() => void copyLink()}
                >
                  <Copy size={14} />
                  Copy template link
                </button>
              </details>
            </div>
          </div>
        </Modal>
      )}
    </main>
  );
}
