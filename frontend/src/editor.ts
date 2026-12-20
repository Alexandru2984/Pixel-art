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
export type Layer = {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  state: Pixel[];
};
export type LayerAction = {
  action:
    "add" | "duplicate" | "rename" | "visibility" | "lock" | "move" | "delete";
  layerId?: string;
  name?: string;
  visible?: boolean;
  locked?: boolean;
  direction?: 1 | -1;
};
export type Project = {
  format: "pixel-art-v1" | "pixel-art-v2" | "pixel-art-v3";
  name: string;
  width: number;
  height: number;
  state: Pixel[];
  layers?: Layer[];
  frames?: Frame[];
};
export type Frame = {
  id: string;
  name: string;
  duration: number;
  layers: Layer[];
};
export type FrameAction = {
  action: "add" | "duplicate" | "settings" | "move" | "delete";
  frameId: string;
  name?: string;
  duration?: number;
  direction?: 1 | -1;
};
export type AnimationProject = Project & {
  format: "pixel-art-v3";
  layers: Layer[];
  frames: Frame[];
};
const validLayerName = (name: unknown): name is string =>
  typeof name === "string" &&
  !!name.trim() &&
  name.trim().length <= 32 &&
  !Array.from(name).some(
    (c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127,
  );
export const layerLimit = (width: number, height: number) =>
  Math.min(8, Math.floor(65536 / (width * height)));
export function composite(layers: Layer[], length: number): Pixel[] {
  const state: Pixel[] = Array(length).fill(null);
  for (const layer of layers)
    if (layer.visible)
      for (let i = 0; i < length; i++)
        if (layer.state[i] !== null) state[i] = layer.state[i];
  return state;
}
export function compositeDraft(
  layers: Layer[],
  compositeState: Pixel[],
  layerId: string,
  draft: ReadonlyMap<number, Pixel>,
): Pixel[] {
  if (!draft.size) return compositeState;
  const state = compositeState.slice();
  for (const [i, color] of draft) {
    state[i] = null;
    // Only the edited coordinates can differ from the committed composite.
    for (let l = layers.length - 1; l >= 0; l--) {
      const layer = layers[l];
      if (!layer.visible) continue;
      const pixel = layer.id === layerId ? color : layer.state[i];
      if (pixel !== null) {
        state[i] = pixel;
        break;
      }
    }
  }
  return state;
}
export function animationFrameAt(frames: Frame[], elapsed: number): Frame {
  const total = frames.reduce(
    (duration, frame) => duration + frame.duration,
    0,
  );
  let remaining = elapsed % total;
  for (const frame of frames) {
    if (remaining < frame.duration) return frame;
    remaining -= frame.duration;
  }
  return frames[0];
}
export function baseLayer(state: Pixel[]): Layer {
  return {
    id: "base",
    name: "Background",
    visible: true,
    locked: false,
    state: state.slice(),
  };
}
export const baseFrame = (layers: Layer[]): Frame => ({
  id: "base",
  name: "Frame 1",
  duration: 125,
  layers,
});
export const frameCells = (frames: Frame[], width: number, height: number) =>
  frames.reduce((n, f) => n + f.layers.length * width * height, 0);
export function availableLayerLimit(
  frames: Frame[],
  frame: Frame,
  width: number,
  height: number,
) {
  return Math.min(
    layerLimit(width, height),
    frame.layers.length +
      Math.floor(
        (65536 - frameCells(frames, width, height)) / (width * height),
      ),
  );
}
export function changeFrames(
  frames: Frame[],
  action: FrameAction,
  width: number,
  height: number,
): { frames: Frame[]; focusFrameId: string } {
  const next = frames.map((f) => ({
    ...f,
    layers: f.layers.map((l) => ({ ...l, state: l.state.slice() })),
  }));
  const index = next.findIndex((f) => f.id === action.frameId);
  if (index < 0) throw new Error("Frame no longer exists.");
  const frame = next[index];
  let focusFrameId = frame.id;
  if (action.action === "add" || action.action === "duplicate") {
    if (next.length >= 16) throw new Error("Animation frame limit reached.");
    const layers =
      action.action === "duplicate"
        ? frame.layers.map((l) => ({ ...l, state: l.state.slice() }))
        : [baseLayer(Array(width * height).fill(null))];
    if (
      frameCells(next, width, height) + layers.length * width * height >
      65536
    )
      throw new Error("Animation pixel budget reached.");
    const created = {
      id: crypto.randomUUID(),
      name: "Frame " + (next.length + 1),
      duration: frame.duration,
      layers,
    };
    next.splice(index + 1, 0, created);
    focusFrameId = created.id;
  } else if (action.action === "settings") {
    if (
      !validLayerName(action.name) ||
      !Number.isInteger(action.duration) ||
      action.duration! < 40 ||
      action.duration! > 2000
    )
      throw new Error(
        "Use a frame name and a duration between 40 and 2000 ms.",
      );
    frame.name = action.name.trim();
    frame.duration = action.duration!;
  } else if (action.action === "move") {
    if (action.direction !== 1 && action.direction !== -1)
      throw new Error("Invalid frame direction.");
    const destination = action.direction === 1 ? index + 1 : index - 1;
    if (destination < 0 || destination >= next.length)
      throw new Error("Frame is already at the edge.");
    [next[index], next[destination]] = [next[destination], next[index]];
  } else if (action.action === "delete") {
    if (next.length === 1) throw new Error("Keep at least one frame.");
    next.splice(index, 1);
    focusFrameId = next[Math.min(index, next.length - 1)].id;
  }
  return { frames: next, focusFrameId };
}
export function projectFile(p: {
  name: string;
  width: number;
  height: number;
  state: Pixel[];
  layers?: Layer[];
  frames?: Frame[];
}): Project & { frames: Frame[] } {
  const frames = p.frames || [baseFrame(p.layers || [baseLayer(p.state)])];
  return {
    format: "pixel-art-v3",
    name: p.name,
    width: p.width,
    height: p.height,
    state: composite(frames[0].layers, p.width * p.height),
    frames: frames.map((f) => ({
      id: f.id,
      name: f.name,
      duration: f.duration,
      layers: f.layers.map((l) => ({
        id: l.id,
        name: l.name,
        visible: l.visible,
        locked: l.locked,
        state: l.state,
      })),
    })),
  };
}
export function sheetLayout(
  frames: Frame[],
  width: number,
  height: number,
  columns: number,
  scale: number,
) {
  if (
    !frames.length ||
    frames.length > 16 ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 16 ||
    width > 128 ||
    height < 16 ||
    height > 128
  )
    throw new Error("Invalid animation dimensions.");
  if (
    !Number.isInteger(columns) ||
    columns < 1 ||
    columns > frames.length ||
    !Number.isInteger(scale) ||
    scale < 1 ||
    scale > 8
  )
    throw new Error(
      "Choose valid sprite sheet columns and a scale from 1 to 8.",
    );
  const w = width * columns * scale,
    h = height * Math.ceil(frames.length / columns) * scale;
  if (w > 4096 || h > 4096 || w * h > 4194304)
    throw new Error(
      "This sheet is too large. Reduce its scale or change the column count.",
    );
  return {
    format: "pixel-art-spritesheet-v1",
    width: w,
    height: h,
    scale,
    loop: true,
    frames: frames.map((f, i) => ({
      id: f.id,
      name: f.name,
      x: (i % columns) * width * scale,
      y: Math.floor(i / columns) * height * scale,
      width: width * scale,
      height: height * scale,
      duration: f.duration,
    })),
  };
}
export function changeLayers(
  layers: Layer[],
  change: LayerAction,
  width: number,
  height: number,
): { layers: Layer[]; focusLayerId: string } {
  const next = layers.map((l) => ({ ...l, state: l.state.slice() }));
  const index = next.findIndex((l) => l.id === change.layerId);
  let focusLayerId = change.layerId || next.at(-1)!.id;
  if (change.action === "add" || change.action === "duplicate") {
    if (next.length >= layerLimit(width, height))
      throw new Error("This canvas has reached its layer limit.");
    if (change.action === "duplicate" && index < 0)
      throw new Error("Layer no longer exists.");
    const source = index >= 0 ? next[index] : null;
    const layer: Layer = {
      id: crypto.randomUUID(),
      name:
        change.action === "duplicate"
          ? source!.name.slice(0, 25) + " copy"
          : "Layer " + (next.length + 1),
      visible: true,
      locked: false,
      state:
        change.action === "duplicate"
          ? source!.state.slice()
          : Array(width * height).fill(null),
    };
    next.splice(index >= 0 ? index + 1 : next.length, 0, layer);
    focusLayerId = layer.id;
  } else {
    if (index < 0) throw new Error("Layer no longer exists.");
    if (change.action === "rename") {
      const name = change.name?.trim();
      if (!validLayerName(name))
        throw new Error("Use 1–32 characters for a layer name.");
      next[index].name = name;
    } else if (change.action === "visibility")
      next[index].visible = !!change.visible;
    else if (change.action === "lock") next[index].locked = !!change.locked;
    else if (change.action === "move") {
      const destination = index + (change.direction || 0);
      if (
        destination < 0 ||
        destination >= next.length ||
        destination === index
      )
        throw new Error("Layer is already at the edge.");
      [next[index], next[destination]] = [next[destination], next[index]];
    } else if (change.action === "delete") {
      if (next.length === 1) throw new Error("Keep at least one layer.");
      next.splice(index, 1);
      focusLayerId = next[Math.min(index, next.length - 1)].id;
    }
  }
  return { layers: next, focusLayerId };
}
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
export function parseProject(data: unknown): AnimationProject {
  if (!data || typeof data !== "object")
    throw new Error("Choose a Pixel Art project file.");
  const p = data as Partial<Project>;
  if (
    !["pixel-art-v1", "pixel-art-v2", "pixel-art-v3"].includes(
      p.format || "",
    ) ||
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
  const normalize = (value: unknown): Pixel[] => {
    if (!Array.isArray(value) || value.length !== p.width! * p.height!)
      throw new Error("Layer pixel data is invalid.");
    return Array.from(value, (c: unknown) => {
      if (c === null) return null;
      if (typeof c !== "string" || !/^#[0-9a-f]{6}$/i.test(c))
        throw new Error("Layer color is invalid.");
      return c.toLowerCase();
    });
  };
  const flat = normalize(p.state);
  const normalizeStack = (raw: unknown): Layer[] => {
    const seen = new Set<string>();
    if (
      !Array.isArray(raw) ||
      !raw.length ||
      raw.length > layerLimit(p.width!, p.height!)
    )
      throw new Error("Project layer count is invalid.");
    return raw.map((l: Layer) => {
      if (
        !l ||
        typeof l.id !== "string" ||
        (l.id !== "base" && !/^[a-f0-9-]{36}$/.test(l.id)) ||
        seen.has(l.id) ||
        !validLayerName(l.name) ||
        typeof l.visible !== "boolean" ||
        typeof l.locked !== "boolean"
      )
        throw new Error("Project layer settings are invalid.");
      seen.add(l.id);
      return {
        id: l.id,
        name: l.name.trim(),
        visible: l.visible,
        locked: l.locked,
        state: normalize(l.state),
      };
    });
  };
  let frames: Frame[];
  if (p.format === "pixel-art-v3") {
    if (
      !Array.isArray(p.frames) ||
      !p.frames.length ||
      p.frames.length > 16 ||
      !p.frames.every((f) => f && Array.isArray(f.layers)) ||
      frameCells(p.frames, p.width!, p.height!) > 65536
    )
      throw new Error("Animation frame count or pixel budget is invalid.");
    const seen = new Set<string>();
    frames = p.frames.map((f) => {
      if (
        typeof f.id !== "string" ||
        (f.id !== "base" && !/^[a-f0-9-]{36}$/.test(f.id)) ||
        seen.has(f.id) ||
        !validLayerName(f.name) ||
        !Number.isInteger(f.duration) ||
        f.duration < 40 ||
        f.duration > 2000
      )
        throw new Error("Animation frame settings are invalid.");
      seen.add(f.id);
      return {
        id: f.id,
        name: f.name.trim(),
        duration: f.duration,
        layers: normalizeStack(f.layers),
      };
    });
  } else {
    frames = [
      baseFrame(
        p.format === "pixel-art-v2"
          ? normalizeStack(p.layers)
          : [baseLayer(flat)],
      ),
    ];
  }
  const layers = frames[0].layers;
  if (composite(layers, flat.length).some((c, i) => c !== flat[i]))
    throw new Error("Project image does not match its first frame.");
  return {
    format: "pixel-art-v3",
    name: typeof p.name === "string" ? p.name.slice(0, 60) : "Imported artwork",
    width: p.width!,
    height: p.height!,
    state: flat,
    layers,
    frames,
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
