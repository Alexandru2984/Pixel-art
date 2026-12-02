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
export function applyPageMetadata(path: string) {
  const found = pages.find((p) => p[0] === path),
    canonical = "https://pixelart.micutu.com" + (found?.[0] || "/");
  const title =
      found?.[1] ||
      (path === "/projects"
        ? "Device projects · Pixel Art Studio"
        : "Your canvas · Pixel Art Studio"),
    description =
      found?.[2] ||
      "Your personal pixel art workspace. Local projects stay in this browser; saved room access is checked by the server.";
  document.title = title;
  const link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (link) link.href = canonical;
  for (const [kind, key, value] of [
    ["name", "description", description],
    ["property", "og:title", title],
    ["property", "og:description", description],
    ["property", "og:url", canonical],
    ["name", "twitter:title", title],
    ["name", "robots", found ? "index, follow" : "noindex, nofollow"],
  ]) {
    let element = document.querySelector<HTMLMetaElement>(
      `meta[${kind}="${key}"]`,
    );
    if (!element) {
      element = document.createElement("meta");
      element.setAttribute(kind, key);
      document.head.append(element);
    }
    element.content = value;
  }
}
