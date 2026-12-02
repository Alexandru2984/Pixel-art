"use strict";
const pages = [
  [
    "/",
    "Pixel Art Studio — Small pixels. Big possibilities.",
    "Create pixel art with friends. Explore editable templates, animate your ideas, keep private rooms and export PNG or editable projects.",
  ],
  [
    "/demo",
    "Create pixel art · Pixel Art Studio",
    "Draw and animate pixel art in your browser. Try a local canvas, layers, animation frames, onion skin and sprite sheet exports without signing up.",
  ],
  [
    "/templates",
    "Pixel art templates · Pixel Art Studio",
    "Explore 12 editable pixel art templates, four palettes and daily creative prompts. Start with worlds, sprites, patterns or four-frame animations.",
  ],
  [
    "/privacy",
    "Privacy and your artwork · Pixel Art Studio",
    "How Pixel Art Studio handles accounts, public and private rooms, local device projects, minimal analytics and encrypted recovery copies.",
  ],
];
function metadata(path) {
  const found = pages.find((p) => p[0] === path);
  if (found)
    return {
      canonical: found[0],
      title: found[1],
      description: found[2],
      robots: "index, follow",
    };
  return {
    canonical: "/",
    title:
      path === "/projects"
        ? "Device projects · Pixel Art Studio"
        : "Your canvas · Pixel Art Studio",
    description:
      "Your personal pixel art workspace. Local projects stay in this browser; saved room access is checked by the server.",
    robots: "noindex, nofollow",
  };
}
function renderPage(html, path) {
  const m = metadata(path),
    url = "https://pixelart.micutu.com" + m.canonical;
  let result = html
    .replace(/<title>[^<]*<\/title>/, () => `<title>${m.title}</title>`)
    .replace(
      /(<link\s+rel="canonical"\s+href=")[^"]*/,
      (_all, start) => start + url,
    );
  for (const [key, value] of [
    ["description", m.description],
    ["og:title", m.title],
    ["og:description", m.description],
    ["og:url", url],
    ["twitter:title", m.title],
  ]) {
    const pattern = new RegExp(
      '(<meta\\s+(?:name|property)="' + key + '"\\s+content=")[^"]*',
    );
    result = result.replace(pattern, (_all, start) => start + value);
  }
  result = result.replace(
    "</head>",
    () => `<meta name="robots" content="${m.robots}" /></head>`,
  );
  if (path === "/templates")
    result = result.replace(
      /<main class="bootstrap">[\s\S]*?<\/main>/,
      () =>
        '<main class="bootstrap"><h1>Editable pixel art templates</h1><p>Start with 12 pixel art worlds, sprites, patterns and animations. Customize four palettes and two canvas sizes, then open a local editor without signing up.</p><p>Try pine islands, mountain lakes, moon outposts, mushroom cottages, cozy cats, tiny robots, star quilts, citrus tiles, woven checks, bouncing slimes, campfires and orbital friends.</p><p>Each starting point includes editable layers. Three templates include four animation frames. A daily creative prompt changes at midnight UTC.</p><p><a href="/demo">Open the drawing studio</a> · <a href="/projects">Device projects</a> · <a href="/privacy">Privacy</a></p><noscript>Enable JavaScript to customize a template and open it in the editor.</noscript></main>',
    );
  return result;
}
module.exports = { metadata, renderPage };
