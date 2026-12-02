import { composite, parseProject, projectFile } from "./editor.ts";
import type { Layer, Pixel, Project } from "./editor.ts";

export const TEMPLATE_PALETTES = [
  {
    id: "daylight",
    name: "Daylight",
    colors: [
      "#18243b",
      "#314d67",
      "#72b6bb",
      "#c2e8cb",
      "#fff0bd",
      "#ffbd77",
      "#de765e",
      "#76516b",
    ],
  },
  {
    id: "twilight",
    name: "Twilight",
    colors: [
      "#211e39",
      "#45406b",
      "#74659e",
      "#c39ab5",
      "#ffe3bd",
      "#ffb286",
      "#dc6e87",
      "#655c87",
    ],
  },
  {
    id: "handheld",
    name: "Handheld",
    colors: [
      "#0f380f",
      "#306230",
      "#8bac0f",
      "#9bbc0f",
      "#e0f8cf",
      "#b0c66c",
      "#547b35",
      "#254d27",
    ],
  },
  {
    id: "candy",
    name: "Candy",
    colors: [
      "#302346",
      "#655196",
      "#70b5d4",
      "#ade3d0",
      "#fff1c8",
      "#ffb6c1",
      "#ed7fa2",
      "#9174b5",
    ],
  },
] as const;
export const TEMPLATES = [
  {
    id: "pine-island",
    name: "Pine island",
    category: "Worlds",
    description: "A tiny island with a very big tree.",
    size: 32,
    frames: 1,
    tip: "Add clouds on a new layer, then make the water your own.",
  },
  {
    id: "mountain-lake",
    name: "Mountain lake",
    category: "Worlds",
    description: "Quiet peaks, cold water, a little fresh air.",
    size: 32,
    frames: 1,
    tip: "Give the mountains a second ridge or add a cabin by the lake.",
  },
  {
    id: "moon-outpost",
    name: "Moon outpost",
    category: "Worlds",
    description: "A home away from this planet.",
    size: 32,
    frames: 1,
    tip: "Draw a tiny visitor, a flag or a planet in the sky.",
  },
  {
    id: "mushroom-house",
    name: "Mushroom cottage",
    category: "Sprites",
    description: "Room for one very small adventurer.",
    size: 32,
    frames: 1,
    tip: "Try a spotted roof and a winding path. Keep the door on its own layer.",
  },
  {
    id: "cozy-cat",
    name: "Cozy cat",
    category: "Sprites",
    description: "Sixteen pixels of feline confidence.",
    size: 16,
    frames: 1,
    tip: "Duplicate the frame and move the tail to make a tiny idle animation.",
  },
  {
    id: "tiny-robot",
    name: "Tiny robot",
    category: "Sprites",
    description: "A friendly face for your next little game.",
    size: 16,
    frames: 1,
    tip: "Make a second expression or invent a new antenna.",
  },
  {
    id: "star-quilt",
    name: "Star quilt",
    category: "Patterns",
    description: "A repeatable patchwork of tiny stars.",
    size: 32,
    frames: 1,
    tip: "Keep opposite edges matching to use this as a repeating tile.",
  },
  {
    id: "citrus-tiles",
    name: "Citrus tiles",
    category: "Patterns",
    description: "A pocket-sized dose of sunshine.",
    size: 32,
    frames: 1,
    tip: "Change a fruit into a flower, or hide the background for a transparent tile.",
  },
  {
    id: "woven-checks",
    name: "Woven checks",
    category: "Patterns",
    description: "Soft colors, crisp little intersections.",
    size: 32,
    frames: 1,
    tip: "Use the fill tool on the base layer to test new color combinations.",
  },
  {
    id: "bouncing-slime",
    name: "Bouncing slime",
    category: "Animation",
    description: "Four frames and a little spring in its step.",
    size: 16,
    frames: 4,
    tip: "Press Play. Adjust each frame's duration to change the bounce.",
  },
  {
    id: "campfire",
    name: "Little campfire",
    category: "Animation",
    description: "A warm flicker for a quiet pixel night.",
    size: 32,
    frames: 4,
    tip: "Turn on onion skin while you reshape the flames.",
  },
  {
    id: "orbital-friend",
    name: "Orbital friend",
    category: "Animation",
    description: "A little moon with somewhere to go.",
    size: 32,
    frames: 4,
    tip: "Give the orbiting moon a trail on a new layer.",
  },
] as const;
export type Template = (typeof TEMPLATES)[number];
export function getTemplate(id: string) {
  return TEMPLATES.find((t) => t.id === id);
}
export function templatePalette(id: string) {
  return TEMPLATE_PALETTES.find((p) => p.id === id);
}
const stableId = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

class Pixels {
  state: Pixel[];
  size: number;
  constructor(size: number) {
    this.size = size;
    this.state = Array(size * size).fill(null);
  }
  set(x: number, y: number, c: Pixel) {
    if (x >= 0 && y >= 0 && x < this.size && y < this.size)
      this.state[y * this.size + x] = c;
  }
  rect(x: number, y: number, w: number, h: number, c: Pixel) {
    for (let j = y; j < y + h; j++)
      for (let i = x; i < x + w; i++) this.set(i, j, c);
  }
  disc(x: number, y: number, radius: number, c: Pixel) {
    for (let j = -radius; j <= radius; j++)
      for (let i = -radius; i <= radius; i++)
        if (i * i + j * j <= radius * radius) this.set(x + i, y + j, c);
  }
}
function artwork(
  t: Template,
  colors: readonly string[],
  phase: number,
): Layer[] {
  const [ink, shadow, water, green, light, gold, coral, muted] = colors;
  const back = new Pixels(t.size),
    front = new Pixels(t.size);
  const stars = () => {
    for (const [x, y] of [
      [3, 5],
      [25, 4],
      [8, 10],
      [28, 16],
      [19, 2],
    ])
      back.set(x, y, light);
  };
  if (t.id === "pine-island") {
    back.rect(0, 0, 32, 32, shadow);
    back.disc(25, 7, 3, light);
    back.rect(0, 22, 32, 10, water);
    for (let y = 24; y < 32; y += 3)
      for (let x = y % 5; x < 32; x += 9) back.rect(x, y, 4, 1, green);
    front.rect(5, 24, 22, 3, ink);
    front.rect(7, 23, 18, 3, gold);
    front.rect(8, 22, 16, 2, green);
    front.rect(15, 13, 3, 11, muted);
    for (let y = 5; y < 21; y++) {
      const w = Math.floor((y - 4) * 0.64);
      front.rect(16 - w, y, w * 2 + 1, 1, y % 5 < 3 ? green : water);
    }
    front.rect(10, 23, 2, 1, coral);
    front.set(23, 23, light);
  } else if (t.id === "mountain-lake") {
    back.rect(0, 0, 32, 32, shadow);
    back.disc(25, 6, 3, gold);
    for (let x = 0; x < 32; x++) {
      const y = 5 + Math.min(Math.abs(x - 9), Math.abs(x - 25)) * 1.4;
      back.rect(x, Math.floor(y), 1, 23, muted);
      if (y < 10) back.rect(x, Math.floor(y), 1, 2, light);
    }
    back.rect(0, 21, 32, 11, water);
    for (let y = 23; y < 30; y += 3) back.rect(21 - (y % 3), y, 6, 1, green);
    for (const x of [1, 4, 28, 31])
      for (let y = 16; y < 25; y++)
        front.rect(
          x - Math.floor((y - 16) / 3),
          y,
          Math.floor((y - 16) / 3) * 2 + 1,
          1,
          ink,
        );
    front.rect(0, 28, 32, 4, ink);
    front.rect(3, 27, 8, 1, green);
  } else if (t.id === "moon-outpost") {
    back.rect(0, 0, 32, 32, ink);
    stars();
    back.disc(24, 7, 4, water);
    back.disc(25, 6, 2, green);
    back.rect(0, 24, 32, 8, muted);
    back.rect(0, 28, 32, 4, shadow);
    back.rect(2, 26, 6, 1, ink);
    back.rect(23, 30, 5, 1, ink);
    front.disc(15, 22, 7, light);
    front.rect(8, 22, 15, 4, light);
    front.rect(11, 18, 9, 4, water);
    front.rect(14, 17, 3, 5, green);
    front.rect(14, 23, 3, 3, ink);
    front.rect(6, 26, 19, 1, gold);
    front.rect(26, 20, 1, 7, light);
    front.rect(27, 20, 3, 2, coral);
  } else if (t.id === "mushroom-house") {
    back.rect(0, 27, 32, 5, shadow);
    back.rect(2, 26, 28, 2, green);
    front.rect(9, 15, 14, 12, gold);
    front.rect(12, 19, 3, 4, water);
    front.rect(19, 19, 3, 4, water);
    front.rect(15, 22, 3, 5, shadow);
    front.set(17, 24, light);
    for (let y = 6; y < 16; y++) {
      const w = Math.min(12, 4 + y - 6);
      front.rect(16 - w, y, w * 2 + 1, 1, y === 15 ? shadow : coral);
    }
    for (const [x, y] of [
      [11, 10],
      [18, 8],
      [21, 12],
    ])
      front.rect(x, y, 3, 2, light);
    front.rect(14, 28, 5, 4, light);
    front.rect(4, 25, 1, 3, water);
    front.set(4, 24, gold);
    front.rect(27, 24, 1, 4, water);
    front.set(27, 23, coral);
  } else if (t.id === "cozy-cat") {
    front.rect(4, 5, 8, 8, gold);
    front.rect(4, 3, 3, 4, gold);
    front.rect(9, 3, 3, 4, gold);
    front.set(5, 4, coral);
    front.set(10, 4, coral);
    front.rect(5, 8, 1, 2, ink);
    front.rect(10, 8, 1, 2, ink);
    front.rect(7, 10, 2, 1, coral);
    front.rect(4, 13, 3, 1, muted);
    front.rect(9, 13, 3, 1, muted);
    front.rect(12, 9, 2, 3, gold);
    front.rect(13, 7, 1, 3, gold);
    back.rect(2, 14, 12, 1, shadow);
  } else if (t.id === "tiny-robot") {
    front.rect(3, 4, 10, 7, shadow);
    front.rect(4, 5, 8, 5, water);
    front.rect(5, 6, 2, 2, light);
    front.rect(9, 6, 2, 2, light);
    front.rect(6, 9, 4, 1, ink);
    front.rect(7, 2, 1, 2, muted);
    front.rect(6, 1, 3, 1, coral);
    front.rect(5, 11, 6, 3, muted);
    front.rect(3, 11, 1, 2, gold);
    front.rect(12, 11, 1, 2, gold);
    front.rect(5, 14, 2, 1, shadow);
    front.rect(9, 14, 2, 1, shadow);
    front.set(8, 12, light);
  } else if (t.id === "star-quilt") {
    back.rect(0, 0, 32, 32, ink);
    for (let y = 0; y < 32; y += 8)
      for (let x = 0; x < 32; x += 8) {
        const c = ((x + y) / 8) % 2 ? gold : water;
        back.rect(x + 1, y + 1, 7, 7, shadow);
        for (let j = 0; j < 7; j++)
          for (let i = 0; i < 7; i++)
            if (Math.abs(i - 3) + Math.abs(j - 3) <= 3)
              front.set(x + i + 1, y + j + 1, c);
        front.set(x + 4, y + 4, light);
      }
  } else if (t.id === "citrus-tiles") {
    back.rect(0, 0, 32, 32, green);
    for (let y = 0; y < 32; y += 16)
      for (let x = 0; x < 32; x += 16) {
        front.disc(x + 8, y + 9, 5, gold);
        front.disc(x + 8, y + 9, 3, light);
        front.rect(x + 8, y + 6, 1, 7, gold);
        front.rect(x + 5, y + 9, 7, 1, gold);
        front.rect(x + 9, y + 2, 4, 2, water);
        front.set(x + 7, y + 3, shadow);
      }
  } else if (t.id === "woven-checks") {
    back.rect(0, 0, 32, 32, light);
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) {
        if (x % 8 < 3 || y % 8 < 3)
          back.set(x, y, x % 8 < 3 && y % 8 < 3 ? shadow : water);
        if (x % 8 === 5 && y % 8 === 5) front.set(x, y, coral);
      }
  } else if (t.id === "bouncing-slime") {
    back.rect(3, 14, 10, 1, shadow);
    const bounce = [0, -2, -3, -1][phase],
      squish = phase === 0;
    front.disc(8, 9 + bounce, 4, water);
    front.rect(4, 9 + bounce, 9, squish ? 4 : 3, water);
    front.rect(5, 11 + bounce, 7, squish ? 2 : 1, green);
    front.set(6, 8 + bounce, ink);
    front.set(10, 8 + bounce, ink);
    front.rect(7, 10 + bounce, 2, 1, ink);
    front.rect(5, 7 + bounce, 2, 1, light);
  } else if (t.id === "campfire") {
    back.rect(0, 0, 32, 32, ink);
    stars();
    back.disc(16, 23, 9, shadow);
    back.rect(0, 28, 32, 4, shadow);
    front.rect(8, 26, 17, 2, muted);
    front.rect(11, 28, 12, 1, muted);
    const shift = [0, 1, -1, 0][phase];
    for (let y = 10; y < 26; y++) {
      const w = Math.min(7, Math.floor((y - 9) / 2));
      front.rect(16 - w + shift, y, w * 2 + 1, 1, coral);
    }
    for (let y = 16; y < 26; y++) {
      const w = Math.min(4, Math.floor((y - 15) / 2));
      front.rect(16 - w - shift, y, w * 2 + 1, 1, gold);
    }
    front.rect(15, 22, 3, 4, light);
    front.set(13 + phase, 7 + phase, gold);
    front.set(21 - phase, 11 - phase, coral);
  } else if (t.id === "orbital-friend") {
    back.rect(0, 0, 32, 32, ink);
    stars();
    for (let y = 3; y < 30; y++)
      for (let x = 2; x < 31; x++) {
        const d = ((x - 16) / 13) ** 2 + ((y - 16) / 8) ** 2;
        if (d > 0.87 && d < 1.14) back.set(x, y, muted);
      }
    front.disc(16, 16, 6, water);
    front.disc(14, 14, 4, green);
    front.rect(17, 13, 3, 2, water);
    front.rect(13, 18, 3, 2, water);
    const [x, y] = [
      [3, 16],
      [16, 8],
      [29, 16],
      [16, 24],
    ][phase];
    front.disc(x, y, 2, light);
    front.set(x + 1, y + 1, gold);
  }
  return [
    {
      id: "base",
      name: "Backdrop",
      visible: true,
      locked: false,
      state: back.state,
    },
    {
      id: stableId(100),
      name: t.category === "Animation" ? "Motion" : "Details",
      visible: true,
      locked: false,
      state: front.state,
    },
  ];
}
export function makeTemplate(
  id: string,
  paletteId = "daylight",
  scale = 1,
): Project & { frames: NonNullable<Project["frames"]> } {
  const t = getTemplate(id),
    p = templatePalette(paletteId);
  if (!t || !p || (scale !== 1 && scale !== 2))
    throw new Error("Choose a known template, palette and size.");
  const width = t.size * scale;
  const frames = Array.from({ length: t.frames }, (_, i) => ({
    id: i === 0 ? "base" : stableId(i),
    name: t.frames === 1 ? "Frame 1" : ["Rest", "Rise", "Float", "Fall"][i],
    duration: t.id === "campfire" ? 140 : 125,
    layers: artwork(t, p.colors, i).map((l) => ({
      ...l,
      state: Array.from(
        { length: width * width },
        (_, n) =>
          l.state[
            Math.floor(Math.floor(n / width) / scale) * t.size +
              Math.floor((n % width) / scale)
          ],
      ),
    })),
  }));
  return projectFile(
    parseProject({
      format: "pixel-art-v3",
      name: t.name,
      width,
      height: width,
      state: composite(frames[0].layers, width * width),
      frames,
    }),
  );
}
const PROMPTS = [
  [
    "An island after the rain",
    "Give a little island puddles, a rainbow or a surprise visitor.",
    "pine-island",
  ],
  [
    "A cabin between the peaks",
    "Add one warm light to a quiet mountain landscape.",
    "mountain-lake",
  ],
  [
    "Your first night on the moon",
    "Draw what you would bring to a tiny lunar outpost.",
    "moon-outpost",
  ],
  [
    "A home for a forest friend",
    "Invent the creature that lives in a mushroom cottage.",
    "mushroom-house",
  ],
  [
    "A cat with a secret job",
    "Give your cat a costume, tool or mischievous expression.",
    "cozy-cat",
  ],
  [
    "A robot with a new emotion",
    "Change a few pixels to tell a different story.",
    "tiny-robot",
  ],
  [
    "A sky you can wrap around",
    "Make a seamless star pattern with a new constellation.",
    "star-quilt",
  ],
  [
    "Fruit from another planet",
    "Turn citrus slices into a strange new fruit.",
    "citrus-tiles",
  ],
  [
    "A tiny textile collection",
    "Try a palette you would wear on a rainy day.",
    "woven-checks",
  ],
  [
    "A bounce with personality",
    "Use four frames to make a shy or excited little slime.",
    "bouncing-slime",
  ],
  [
    "Stories around the fire",
    "Add one detail that hints at who camped here.",
    "campfire",
  ],
  [
    "A moon with a mission",
    "Animate a small traveler and invent its destination.",
    "orbital-friend",
  ],
] as const;
export function dailyPrompt(date = new Date()) {
  if (!Number.isFinite(date.getTime()))
    throw new Error("Invalid challenge date.");
  const day = Math.floor(date.getTime() / 86400000),
    index = ((day % PROMPTS.length) + PROMPTS.length) % PROMPTS.length;
  const [title, description, templateId] = PROMPTS[index];
  return {
    date: date.toISOString().slice(0, 10),
    title,
    description,
    templateId,
  };
}
