import { useEffect, useRef, useState } from "react";
import { Play, Pause } from "lucide-react";
import { animationFrameAt, composite } from "../editor";
import type { Layer, Project } from "../editor";
export default function ProjectPreview({
  project,
  controls = false,
}: {
  project: Project;
  controls?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null),
    [playing, setPlaying] = useState(false);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    let handle = 0,
      start: number | null = null,
      displayed: Layer[] | null = null;
    const draw = (now: number) => {
      if (start === null) start = now;
      let state = project.state;
      if (playing && project.frames && project.frames.length > 1) {
        const frame = animationFrameAt(project.frames, now - start);
        handle = requestAnimationFrame(draw);
        if (displayed === frame.layers) return;
        displayed = frame.layers;
        state = composite(frame.layers, project.width * project.height);
      }
      const image = ctx.createImageData(project.width, project.height);
      state.forEach((c, i) => {
        if (!c) return;
        image.data[i * 4] = parseInt(c.slice(1, 3), 16);
        image.data[i * 4 + 1] = parseInt(c.slice(3, 5), 16);
        image.data[i * 4 + 2] = parseInt(c.slice(5, 7), 16);
        image.data[i * 4 + 3] = 255;
      });
      ctx.putImageData(image, 0, 0);
    };
    draw(performance.now());
    return () => cancelAnimationFrame(handle);
  }, [project, playing]);
  useEffect(() => {
    const hidden = () => {
      if (document.hidden) setPlaying(false);
    };
    document.addEventListener("visibilitychange", hidden);
    return () => document.removeEventListener("visibilitychange", hidden);
  }, []);
  return (
    <div className="project-preview">
      <canvas
        ref={ref}
        width={project.width}
        height={project.height}
        aria-label={`Preview of ${project.name}`}
      />
      {controls && (project.frames?.length || 1) > 1 && (
        <button
          className="button secondary compact"
          onClick={() => setPlaying(!playing)}
        >
          {playing ? <Pause size={15} /> : <Play size={15} />}{" "}
          {playing ? "Pause preview" : "Preview animation"}
        </button>
      )}
    </div>
  );
}
