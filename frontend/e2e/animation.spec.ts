import { test, expect } from "@playwright/test";
import type { Page, Download } from "@playwright/test";
import { readFile } from "node:fs/promises";
const errors = new WeakMap<Page, string[]>();
function watch(page: Page) {
  errors.set(page, []);
  page.on("pageerror", (e) => errors.get(page)!.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.get(page)!.push(m.text());
  });
}
test.beforeEach(async ({ page }) => {
  watch(page);
  await page.route("**/*", (route) =>
    new URL(route.request().url()).hostname === "127.0.0.1"
      ? route.continue()
      : route.abort(),
  );
});
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]));
const canvas = (page: Page) =>
  page.getByLabel("Pixel art canvas", { exact: true });
async function pixel(page: Page, preview = false) {
  return (
    preview
      ? page.getByLabel("Animation preview", { exact: true })
      : canvas(page)
  ).evaluate((c) =>
    Array.from(
      (c as HTMLCanvasElement).getContext("2d")!.getImageData(0, 0, 1, 1).data,
    ),
  );
}
async function draw(page: Page) {
  const c = canvas(page),
    box = (await c.boundingBox())!,
    width = await c.evaluate((el) => (el as HTMLCanvasElement).width);
  await page.mouse.click(
    box.x + box.width / width / 2,
    box.y + box.height / width / 2,
  );
}
async function json(download: Download) {
  return JSON.parse(await readFile((await download.path())!, "utf8"));
}
function fixture() {
  const first = Array(256).fill(null),
    second = Array(256).fill(null);
  first[0] = "#ff0000";
  second[1] = "#0000ff";
  return {
    format: "pixel-art-v3",
    name: "Tiny flipbook",
    width: 16,
    height: 16,
    state: first,
    frames: [
      {
        id: "base",
        name: "Red",
        duration: 100,
        layers: [
          {
            id: "base",
            name: "Background",
            visible: true,
            locked: false,
            state: first,
          },
        ],
      },
      {
        id: "11111111-1111-4111-8111-111111111111",
        name: "Blue",
        duration: 300,
        layers: [
          {
            id: "base",
            name: "Background",
            visible: true,
            locked: false,
            state: second,
          },
        ],
      },
    ],
  };
}
async function openFixture(page: Page, project = fixture()) {
  await page.goto("/demo");
  await page.locator('input[type="file"]').setInputFiles({
    name: "flipbook.pixel.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(
    page.getByRole("button", { name: "Select frame 2: Blue", exact: true }),
  ).toBeVisible();
}
async function signIn(page: Page, name: string) {
  await page.goto("/auth");
  await page.getByLabel("Username", { exact: true }).fill(name);
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
}

test("local frame painting and undo stay isolated across duplicate layer identifiers and reload", async ({
  page,
}) => {
  await openFixture(page);
  await expect.poll(() => pixel(page)).toEqual([255, 0, 0, 255]);
  await page
    .getByRole("button", { name: "Select frame 2: Blue", exact: true })
    .click();
  await draw(page);
  await expect.poll(() => pixel(page)).toEqual([201, 255, 112, 255]);
  await page
    .getByRole("button", { name: "Select frame 1: Red", exact: true })
    .click();
  await expect.poll(() => pixel(page)).toEqual([255, 0, 0, 255]);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Select frame 2: Blue", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => pixel(page)).toEqual([0, 0, 0, 0]);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await page
    .getByRole("button", { name: "Export artwork", exact: true })
    .click();
  const wait = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download editable project", exact: true })
    .click();
  const file = await json(await wait);
  expect(file.frames).toHaveLength(2);
  expect(file.layers).toBeUndefined();
  expect(file.frames[0].layers[0].state[0]).toBe("#ff0000");
  expect(file.frames[1].layers[0].state[0]).toBe("#c9ff70");
  expect(file.frames[1].duration).toBe(300);
  await page.reload();
  await page
    .getByRole("button", { name: "Select frame 2: Blue", exact: true })
    .click();
  await expect.poll(() => pixel(page)).toEqual([201, 255, 112, 255]);
});

test("onion skin is a presentation guide while sheet PNG and timing map retain exact pixels", async ({
  page,
}) => {
  await openFixture(page);
  await page
    .getByRole("button", { name: "Select frame 2: Blue", exact: true })
    .click();
  await page.getByRole("button", { name: "Onion skin", exact: true }).click();
  await expect.poll(async () => (await pixel(page))[3]).toBe(85);
  await page
    .getByRole("button", { name: "Export artwork", exact: true })
    .click();
  await page.getByLabel("PNG scale", { exact: true }).selectOption("1");
  const png = async () => {
    const wait = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Download PNG", exact: true })
      .click();
    const bytes = Array.from(await readFile((await (await wait).path())!));
    return page.evaluate(async (bytes) => {
      const image = await createImageBitmap(
          new Blob([new Uint8Array(bytes)], { type: "image/png" }),
        ),
        c = document.createElement("canvas");
      c.width = image.width;
      c.height = image.height;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(image, 0, 0);
      image.close();
      const sample = (x: number) =>
        Array.from(ctx.getImageData(x, 0, 1, 1).data);
      return {
        width: c.width,
        height: c.height,
        first: sample(0),
        second: c.width > 16 ? sample(16) : [],
        blue: c.width > 17 ? sample(17) : [],
      };
    }, bytes);
  };
  expect((await png()).first).toEqual([0, 0, 0, 0]);
  await page.getByLabel("PNG content", { exact: true }).selectOption("sheet");
  await page.getByLabel("Sheet columns", { exact: true }).selectOption("2");
  expect(await png()).toEqual({
    width: 32,
    height: 16,
    first: [255, 0, 0, 255],
    second: [0, 0, 0, 0],
    blue: [0, 0, 255, 255],
  });
  const wait = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download timing map", exact: true })
    .click();
  const map = await json(await wait);
  expect(
    map.frames.map((f: { x: number; duration: number }) => [f.x, f.duration]),
  ).toEqual([
    [0, 100],
    [16, 300],
  ]);
});

test("preview plays manually without changing the editable frame or restarting on paint", async ({
  page,
}) => {
  await openFixture(page);
  await page
    .getByRole("button", { name: "Select frame 1: Red", exact: true })
    .click();
  await expect
    .poll(() => pixel(page, true), { intervals: [20] })
    .toEqual([255, 0, 0, 255]);
  await page
    .getByRole("button", { name: "Play animation", exact: true })
    .click();
  await expect
    .poll(async () => (await pixel(page, true))[3], { intervals: [20] })
    .toBe(0);
  await expect
    .poll(() => pixel(page, true), { intervals: [20] })
    .toEqual([255, 0, 0, 255]);
  await expect(
    page.getByRole("button", { name: "Select frame 1: Red", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await draw(page);
  await expect.poll(() => pixel(page)).toEqual([201, 255, 112, 255]);
  await page
    .getByRole("button", { name: "Pause animation", exact: true })
    .click();
  await expect.poll(() => pixel(page, true)).toEqual([201, 255, 112, 255]);
  await page.keyboard.press(".");
  await expect(
    page.getByRole("button", { name: "Select frame 2: Blue", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("animation preview repaints only when the displayed artwork changes", async ({
  page,
}) => {
  await page.clock.install();
  const project = fixture();
  for (const frame of project.frames) frame.duration = 2000;
  await openFixture(page, project);
  const preview = page.getByLabel("Animation preview", { exact: true });
  await preview.evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    const ctx = canvas.getContext("2d")!;
    const paint = ctx.putImageData.bind(ctx);
    canvas.dataset.paints = "0";
    ctx.putImageData = (image, x, y) => {
      canvas.dataset.paints = String(Number(canvas.dataset.paints) + 1);
      paint(image, x, y);
    };
  });
  await page
    .getByRole("button", { name: "Play animation", exact: true })
    .click();
  await expect
    .poll(async () => Number(await preview.getAttribute("data-paints")))
    .toBeGreaterThan(0);
  await page.clock.pauseAt(new Date(Date.now() + 250));
  const before = Number(await preview.getAttribute("data-paints"));
  await page.clock.runFor(500);
  const renders = Number(await preview.getAttribute("data-paints")) - before;
  console.log(`Stable animation frame: ${renders} Canvas writes in 500 ms`);
  expect(renders).toBe(0);
  await draw(page);
  await page.clock.runFor(64);
  expect(await pixel(page, true)).toEqual([201, 255, 112, 255]);
  await page.clock.runFor(2000);
  expect(await pixel(page, true)).toEqual([0, 0, 0, 0]);
  await page.clock.runFor(2000);
  expect(await pixel(page, true)).toEqual([201, 255, 112, 255]);
});

test("two accounts paint different frames and recover a deleted frame with conditional history", async ({
  page,
  browser,
}) => {
  await signIn(page, "test_artist");
  const room = await page.evaluate(async () => {
    const s = await (await fetch("/api/session")).json();
    return (
      await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": s.csrf },
        body: JSON.stringify({
          name: "Frames together",
          width: 32,
          height: 32,
          visibility: "public",
          collaboration: "open",
        }),
      })
    ).json();
  });
  await page.goto("/room/" + room.id);
  await expect(
    page.getByText("All changes saved", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Add blank frame", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Select frame 2: Frame 2", exact: true }),
  ).toBeVisible();
  const context = await browser.newContext({
      baseURL: "http://127.0.0.1:19041",
    }),
    friend = await context.newPage();
  watch(friend);
  try {
    await signIn(friend, "test_friend");
    await friend.goto("/room/" + room.id);
    await expect(
      friend.getByText("All changes saved", { exact: true }),
    ).toBeVisible();
    await expect(
      friend.getByRole("button", { name: "Add blank frame", exact: true }),
    ).toBeDisabled();
    await friend
      .getByRole("button", { name: "Select frame 2: Frame 2", exact: true })
      .click();
    await friend
      .getByRole("button", { name: "Use #6b9cff", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Select frame 1: Frame 1", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Use #ff6f61", exact: true })
      .click();
    await draw(page);
    await draw(friend);
    await expect.poll(() => pixel(page)).toEqual([255, 111, 97, 255]);
    await expect.poll(() => pixel(friend)).toEqual([107, 156, 255, 255]);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect.poll(() => pixel(page)).toEqual([0, 0, 0, 0]);
    await expect.poll(() => pixel(friend)).toEqual([107, 156, 255, 255]);
    await page
      .getByRole("button", { name: "Select frame 2: Frame 2", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Frame settings", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Delete frame", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Confirm delete frame", exact: true })
      .click();
    await expect(
      friend.getByRole("button", {
        name: "Select frame 2: Frame 2",
        exact: true,
      }),
    ).not.toBeVisible();
    await page
      .getByRole("button", { name: "Checkpoints", exact: true })
      .click();
    const row = page
      .locator(".snapshot-row")
      .filter({ hasText: "Before deleting a frame" });
    await row.getByRole("button", { name: "Restore", exact: true }).click();
    await row
      .getByRole("button", { name: "Confirm restore", exact: true })
      .click();
    await friend
      .getByRole("button", { name: "Select frame 2: Frame 2", exact: true })
      .click();
    await expect.poll(() => pixel(friend)).toEqual([107, 156, 255, 255]);
    await expect(
      friend.getByRole("button", { name: "Undo", exact: true }),
    ).toBeDisabled();
    expect(errors.get(friend)).toEqual([]);
  } finally {
    await context.close();
  }
});

test("320px timeline keeps frame controls, settings, reordering and drawing reachable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/demo");
  await page
    .getByRole("button", { name: "Duplicate frame", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Frame settings", exact: true })
    .click();
  await page.getByLabel("Frame name", { exact: true }).fill("A little wink");
  await page.getByLabel("Duration (ms)", { exact: true }).fill("240");
  await page
    .getByRole("button", { name: "Save frame settings", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Select frame 2: A little wink",
      exact: true,
    }),
  ).toContainText("240 ms");
  await page
    .getByRole("button", { name: "Frame settings", exact: true })
    .click();
  await page.getByRole("button", { name: "Move earlier", exact: true }).click();
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await expect(
    page.getByRole("button", {
      name: "Select frame 1: A little wink",
      exact: true,
    }),
  ).toHaveAttribute("aria-pressed", "true");
  await draw(page);
  await expect.poll(() => pixel(page)).toEqual([201, 255, 112, 255]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
  ).toBe(false);
  await page.screenshot({
    path: "../.artifacts/animation-mobile.png",
    fullPage: true,
  });
});
