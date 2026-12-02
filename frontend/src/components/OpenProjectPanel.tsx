import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { Download, ArrowRight } from "lucide-react";
import type { Project } from "../editor";
import { downloadProject } from "../projectDownload";
import { currentDraft, openDeviceProject } from "../deviceProjects";
import { useApp } from "../state";
export default function OpenProjectPanel({ project }: { project: Project }) {
  const navigate = useNavigate(),
    { notify } = useApp();
  const [source] = useState(() => {
    try {
      return { raw: currentDraft(), error: "" };
    } catch {
      return {
        raw: null,
        error:
          "Browser storage is unavailable. Download this project to open it later.",
      };
    }
  });
  const [error, setError] = useState(source.error),
    [busy, setBusy] = useState(false);
  async function open() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await openDeviceProject(project, source.raw);
      navigate("/demo");
      notify(
        source.raw
          ? "Your previous canvas is kept in device projects."
          : "Your local project is ready.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="form-stack">
      <p className="notice">
        {source.raw
          ? "Opening this project replaces the local canvas. A copy of your current canvas will be kept in device projects first."
          : "Start locally without an account. Save a private room from the editor when you want to collaborate."}
      </p>
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      <button
        className="button primary"
        disabled={busy || !!source.error}
        onClick={() => void open()}
      >
        <ArrowRight size={17} />
        {busy ? "Opening…" : "Open in local studio"}
      </button>
      <button
        className="button secondary"
        onClick={() => downloadProject(project)}
      >
        <Download size={17} />
        Download this project
      </button>
      <p className="small muted">
        Device copies stay in this browser.{" "}
        <Link className="text-link" to="/projects">
          Manage device projects
        </Link>{" "}
        or export files to keep them elsewhere.
      </p>
    </div>
  );
}
