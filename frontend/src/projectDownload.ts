import type { Project } from "./editor";
import { projectFile } from "./editor";
import { download } from "./api";
export function downloadProject(project: Project) {
  download(
    new Blob([JSON.stringify(projectFile(project))], {
      type: "application/json",
    }),
    (project.name.replace(/[^a-z0-9_-]/gi, "-") || "artwork") + ".pixel.json",
  );
}
