export type Pixel = string | null;
export type Point = { x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };
export type Tool =
  | "pencil"
  | "eraser"
  | "fill"
  | "picker"
  | "line"
  | "rectangle"
  | "ellipse"
  | "select"
  | "pan";
export type Change = { i: number; color: Pixel; expected?: Pixel };
export type Project = {
  format: "pixel-art-v1";
  name: string;
  width: number;
  height: number;
  state: Pixel[];
};
export const PALETTES: Record<string, string[]> = {
  Studio: [
    "#202333",
    "#ffffff",
    "#c9ff70",
    "#82d9c8",
    "#6b9cff",
    "#a99bff",
    "#ff91b5",
    "#ff6f61",
    "#ffbf69",
    "#ffe495",
    "#775b4c",
    "#c7cad4",
  ],
  Gameboy: [
    "#0f380f",
    "#306230",
    "#8bac0f",
    "#9bbc0f",
    "#e0f8cf",
    "#071821",
    "#306850",
    "#86c06c",
  ],
  Pastel: [
    "#f7d6e0",
    "#f2b5d4",
    "#cbb2fe",
    "#a8c7fa",
    "#b8e0d2",
    "#d6eadf",
    "#faedcb",
    "#f9c6a9",
    "#8c7699",
    "#fff9f5",
    "#7c9a92",
    "#b3cde0",
  ],
  Sunset: [
    "#261447",
    "#4c1d69",
    "#9b287b",
    "#da4167",
    "#f76f8e",
    "#ff9b71",
    "#ffcf81",
    "#ffe8b5",
    "#3a2a57",
    "#754668",
    "#ad6a6c",
    "#f0b7a4",
  ],
};
export function line(a: Point, b: Point): Point[] {
  const points: Point[] = [];
  let x = a.x,
    y = a.y;
  const dx = Math.abs(b.x - x),
    dy = -Math.abs(b.y - y),
    sx = x < b.x ? 1 : -1,
    sy = y < b.y ? 1 : -1;
  let error = dx + dy;
  for (let guard = 0; guard < 512; guard++) {
    points.push({ x, y });
    if (x === b.x && y === b.y) break;
    const e = 2 * error;
    if (e >= dy) {
      error += dy;
      x += sx;
    }
    if (e <= dx) {
      error += dx;
      y += sy;
    }
  }
  return points;
}
export function rectangle(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x) + 1,
    h: Math.abs(a.y - b.y) + 1,
  };
}
export function inside(p: Point, r: Rect) {
  return p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;
}
export function marks(
  tool: Tool,
  a: Point,
  b: Point,
  width: number,
  height: number,
  size: number,
  filled: boolean,
  mirrorX: boolean,
  mirrorY: boolean,
): number[] {
  const pixels = new Set<number>();
  const add = (x: number, y: number) => {
    if (x >= 0 && y >= 0 && x < width && y < height) pixels.add(y * width + x);
  };
  const stamp = (p: Point) => {
    const offset = Math.floor((size - 1) / 2);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const px = p.x + x - offset,
          py = p.y + y - offset;
        add(px, py);
        if (mirrorX) add(width - 1 - px, py);
        if (mirrorY) add(px, height - 1 - py);
        if (mirrorX && mirrorY) add(width - 1 - px, height - 1 - py);
      }
  };
  if (tool === "rectangle") {
    const r = rectangle(a, b);
    for (let y = r.y; y < r.y + r.h; y++)
      for (let x = r.x; x < r.x + r.w; x++)
        if (
          filled ||
          x === r.x ||
          x === r.x + r.w - 1 ||
          y === r.y ||
          y === r.y + r.h - 1
        )
          stamp({ x, y });
  } else if (tool === "ellipse") {
    const r = rectangle(a, b),
      rx = (r.w - 1) / 2,
      ry = (r.h - 1) / 2,
      cx = r.x + rx,
      cy = r.y + ry;
    if (!rx || !ry) line(a, b).forEach(stamp);
    else {
      let previousLeft: Point | null = null,
        previousRight: Point | null = null;
      for (let y = r.y; y < r.y + r.h; y++) {
        const edge = rx * Math.sqrt(Math.max(0, 1 - ((y - cy) / ry) ** 2));
        const left = Math.round(cx - edge),
          right = Math.round(cx + edge);
        if (filled) {
          for (let x = left; x <= right; x++) stamp({ x, y });
        } else {
          const l = { x: left, y },
            rightPoint = { x: right, y };
          if (previousLeft) line(previousLeft, l).forEach(stamp);
          else stamp(l);
          if (previousRight) line(previousRight, rightPoint).forEach(stamp);
          else stamp(rightPoint);
          previousLeft = l;
          previousRight = rightPoint;
        }
      }
    }
  } else line(a, b).forEach(stamp);
  return [...pixels];
}
export function flood(
  state: Pixel[],
  width: number,
  height: number,
  start: Point,
  color: Pixel,
): number[] {
  const first = start.y * width + start.x,
    target = state[first];
  if (target === color || target === undefined) return [];
  const visited = new Uint8Array(state.length),
    stack = [first],
    result: number[] = [];
  visited[first] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    result.push(i);
    const x = i % width,
      y = Math.floor(i / width);
    for (const n of [
      x > 0 ? i - 1 : -1,
      x < width - 1 ? i + 1 : -1,
      y > 0 ? i - width : -1,
      y < height - 1 ? i + width : -1,
    ])
      if (n >= 0 && !visited[n] && state[n] === target) {
        visited[n] = 1;
        stack.push(n);
      }
  }
  return result;
}
export function moveSelection(
  state: Pixel[],
  width: number,
  height: number,
  r: Rect,
  dx: number,
  dy: number,
): Change[] {
  const next = state.slice();
  for (let y = 0; y < r.h; y++)
    for (let x = 0; x < r.w; x++) next[(r.y + y) * width + r.x + x] = null;
  for (let y = 0; y < r.h; y++)
    for (let x = 0; x < r.w; x++) {
      const nx = r.x + x + dx,
        ny = r.y + y + dy;
      if (nx >= 0 && nx < width && ny >= 0 && ny < height)
        next[ny * width + nx] = state[(r.y + y) * width + r.x + x];
    }
  return next.flatMap((color, i) =>
    color !== state[i] ? [{ i, color, expected: state[i] }] : [],
  );
}
export function transform(
  state: Pixel[],
  width: number,
  r: Rect,
  kind: "flipX" | "flipY" | "rotate",
): Change[] {
  const next = state.slice();
  if (kind === "rotate") {
    for (let y = 0; y < r.h; y++)
      for (let x = 0; x < r.w; x++) next[(r.y + y) * width + r.x + x] = null;
    for (let y = 0; y < r.h; y++)
      for (let x = 0; x < r.w; x++) {
        const nx = r.x + r.h - 1 - y,
          ny = r.y + x;
        if (nx < width && ny < state.length / width)
          next[ny * width + nx] = state[(r.y + y) * width + r.x + x];
      }
    return next.flatMap((color, i) =>
      color !== state[i] ? [{ i, color, expected: state[i] }] : [],
    );
  }
  for (let y = 0; y < r.h; y++)
    for (let x = 0; x < r.w; x++) {
      const sx = kind === "flipX" ? r.w - 1 - x : x,
        sy = kind === "flipY" ? r.h - 1 - y : y;
      next[(r.y + y) * width + r.x + x] = state[(r.y + sy) * width + r.x + sx];
    }
  return next.flatMap((color, i) =>
    color !== state[i] ? [{ i, color, expected: state[i] }] : [],
  );
}
export function parseProject(data: unknown): Project {
  if (!data || typeof data !== "object")
    throw new Error("Choose a Pixel Art project file.");
  const p = data as Partial<Project>;
  if (
    p.format !== "pixel-art-v1" ||
    !Number.isInteger(p.width) ||
    !Number.isInteger(p.height) ||
    p.width! < 16 ||
    p.width! > 128 ||
    p.height! < 16 ||
    p.height! > 128 ||
    !Array.isArray(p.state) ||
    p.state.length !== p.width! * p.height! ||
    p.state.some(
      (c) =>
        c !== null && (typeof c !== "string" || !/^#[0-9a-f]{6}$/i.test(c)),
    )
  )
    throw new Error("Project dimensions or pixel data are invalid.");
  return {
    format: "pixel-art-v1",
    name: typeof p.name === "string" ? p.name.slice(0, 60) : "Imported artwork",
    width: p.width!,
    height: p.height!,
    state: p.state.map((c) => c?.toLowerCase() || null),
  };
}
export function sampleArt(width = 32, height = 32, variant = 0): Pixel[] {
  const state: Array<Pixel> = Array(width * height).fill(null),
    set = (x: number, y: number, c: string) => {
      if (x >= 0 && y >= 0 && x < width && y < height) state[y * width + x] = c;
    };
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const nx = (x / width) * 32,
        ny = (y / height) * 32;
      if (ny > 25 + Math.sin(nx / 4) * 2)
        set(x, y, variant === 1 ? "#754668" : "#306850");
      if ((nx - 24) ** 2 + (ny - 8) ** 2 < 18)
        set(x, y, variant === 1 ? "#ff9b71" : "#ffe495");
      if (nx >= 14 && nx <= 17 && ny >= 14 && ny <= 27) set(x, y, "#775b4c");
      if (Math.abs(nx - 15.5) / 10 + Math.abs(ny - 13) / 12 < 1 && ny < 23)
        set(x, y, variant === 1 ? "#da4167" : "#9bbc0f");
      if (Math.abs(nx - 15.5) / 7 + Math.abs(ny - 11) / 8 < 1 && ny < 20)
        set(x, y, variant === 1 ? "#f76f8e" : "#c9ff70");
      if ((nx === 8 || nx === 25) && ny > 25 && ny < 29) set(x, y, "#ff91b5");
    }
  return state;
}
