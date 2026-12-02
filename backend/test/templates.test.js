"use strict";
const { test } = require("node:test"),
  T = require("node:assert/strict");
const { readFileSync } = require("node:fs"),
  path = require("node:path");
const A = require("../animation");
const { renderPage, metadata } = require("../pages");
test("every shipped starter variant passes the server's independent project validator", () => {
  const {
    TEMPLATES,
    TEMPLATE_PALETTES,
    makeTemplate,
  } = require("../../frontend/src/templates.ts");
  for (const t of TEMPLATES)
    for (const palette of TEMPLATE_PALETTES)
      for (const scale of [1, 2]) {
        const file = makeTemplate(t.id, palette.id, scale),
          validated = A.project(file);
        T.equal(validated.frames.length, t.frames);
        T.equal(validated.width, t.size * scale);
        T.equal(validated.layers.length, 2);
        T.deepEqual(validated.state, file.state);
      }
});
test("public metadata is complete and private or unknown routes never reflect identifiers", () => {
  const html = readFileSync(
    path.join(__dirname, "../../frontend/index.html"),
    "utf8",
  );
  for (const route of ["/", "/demo", "/templates", "/privacy"]) {
    const m = metadata(route),
      rendered = renderPage(html, route);
    T.ok(rendered.includes(`<title>${m.title}</title>`));
    T.ok(
      rendered.includes(
        `rel="canonical" href="https://pixelart.micutu.com${route}"`,
      ),
    );
    T.ok(rendered.includes(`name="robots" content="index, follow"`));
    T.ok(rendered.includes(m.description));
  }
  const templates = renderPage(html, "/templates");
  T.ok(templates.includes("Editable pixel art templates"));
  T.ok(templates.includes("pine islands"));
  for (const route of [
    "/projects",
    "/auth",
    "/room/private-secret",
    "/<script>alert(1)</script>",
  ]) {
    const rendered = renderPage(html, route);
    T.ok(rendered.includes('name="robots" content="noindex, nofollow"'));
    T.ok(
      rendered.includes('rel="canonical" href="https://pixelart.micutu.com/"'),
    );
    T.ok(!rendered.includes(route + '"'));
  }
});
