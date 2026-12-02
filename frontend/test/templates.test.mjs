import { test } from "node:test";
import A from "node:assert/strict";
import {
  TEMPLATES,
  TEMPLATE_PALETTES,
  makeTemplate,
  dailyPrompt,
} from "../src/templates.ts";
import { parseProject, frameCells } from "../src/editor.ts";
test("all curated templates and palette/size variants are bounded editable projects", () => {
  A.equal(TEMPLATES.length, 12);
  A.equal(new Set(TEMPLATES.map((t) => t.id)).size, 12);
  for (const t of TEMPLATES)
    for (const palette of TEMPLATE_PALETTES)
      for (const scale of [1, 2]) {
        const file = makeTemplate(t.id, palette.id, scale),
          project = parseProject(file);
        A.equal(project.width, t.size * scale);
        A.equal(project.frames.length, t.frames);
        A.ok(
          frameCells(project.frames, project.width, project.height) <= 65536,
        );
        A.ok(Buffer.byteLength(JSON.stringify(file)) < 1000000);
        A.equal(file.layers, undefined);
        A.ok(project.state.some(Boolean));
        A.ok(project.frames.every((f) => f.layers.length === 2));
        A.deepEqual(makeTemplate(t.id, palette.id, scale), file);
      }
});
test("template instances and animation frames never share mutable pixel arrays", () => {
  const first = makeTemplate("bouncing-slime"),
    second = makeTemplate("bouncing-slime");
  const prior = second.frames[0].layers[0].state[0];
  first.frames[0].layers[0].state[0] = "#ff0000";
  A.equal(second.frames[0].layers[0].state[0], prior);
  A.equal(first.frames[1].layers[0].state[0], prior);
  A.notDeepEqual(
    first.frames[1].layers[1].state,
    first.frames[2].layers[1].state,
  );
  const scaled = makeTemplate("cozy-cat", "daylight", 2),
    original = makeTemplate("cozy-cat");
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++)
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++)
          A.equal(
            scaled.state[(y * 2 + dy) * 32 + x * 2 + dx],
            original.state[y * 16 + x],
          );
});
test("unknown identifiers and unbounded template scales are rejected before allocation", () => {
  for (const id of [
    "__proto__",
    "constructor",
    "<script>",
    "pine-island/../../x",
  ])
    A.throws(() => makeTemplate(id));
  A.throws(() => makeTemplate("pine-island", "__proto__"));
  for (const n of [0, 3, Infinity, 1.5, "2"])
    A.throws(() => makeTemplate("pine-island", "daylight", n));
});
test("daily creative prompts agree across time zones and change on UTC midnight", () => {
  const a = dailyPrompt(new Date("2026-12-02T00:01:00Z")),
    b = dailyPrompt(new Date("2026-12-02T23:59:59Z"));
  A.deepEqual(a, b);
  A.equal(a.date, "2026-12-02");
  A.notEqual(a.title, dailyPrompt(new Date("2026-12-03T00:00:00Z")).title);
  A.deepEqual(a, dailyPrompt(new Date("2026-12-02T02:01:00+02:00")));
  A.ok(TEMPLATES.some((t) => t.id === a.templateId));
  A.throws(() => dailyPrompt(new Date(NaN)));
});
