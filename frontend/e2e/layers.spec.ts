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
test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
});
async function signIn(page: Page, username = "test_artist") {
  await page.goto("/auth");
  await page.getByLabel("Username", { exact: true }).fill(username);
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("button", { name: username, exact: true }),
  ).toBeVisible();
}
async function createRoom(page: Page, name: string) {
  return page.evaluate(async (name) => {
    const s = await (await fetch("/api/session")).json();
    const response = await fetch("/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": s.csrf },
      body: JSON.stringify({
        name,
        width: 32,
        height: 32,
        visibility: "public",
        collaboration: "open",
      }),
    });
    if (!response.ok) throw new Error("Synthetic room setup failed");
    return response.json();
  }, name);
}
const canvas = (page: Page) =>
  page.getByLabel("Pixel art canvas", { exact: true });
async function pixel(page: Page) {
  return canvas(page).evaluate((c) =>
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
async function projectFile(download: Download) {
  return JSON.parse(await readFile((await download.path())!, "utf8"));
}
const layeredFile = () => {
  const bottom = Array(256).fill(null),
    top = Array(256).fill(null);
  bottom[0] = "#ff0000";
  top[0] = "#0000ff";
  return {
    format: "pixel-art-v2",
    name: "Two little worlds",
    width: 16,
    height: 16,
    state: top,
    layers: [
      {
        id: "base",
        name: "Background",
        visible: true,
        locked: false,
        state: bottom,
      },
      {
        id: "11111111-1111-4111-8111-111111111111",
        name: "Foreground",
        visible: true,
        locked: false,
        state: top,
      },
    ],
  };
};

test("local layers keep independent pixels, history, order and editable downloads", async ({
  page,
}) => {
  await page.goto("/demo");
  await page.getByRole("button", { name: "Open layers", exact: true }).click();
  await page.getByRole("button", { name: "Add layer", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Select layer Layer 2", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Colors", exact: true }).click();
  await page.getByRole("button", { name: "Use #ff6f61", exact: true }).click();
  await draw(page);
  await expect.poll(() => pixel(page)).toEqual([255, 111, 97, 255]);
  await page.getByRole("button", { name: "Open layers", exact: true }).click();
  await page
    .getByRole("button", { name: "Select layer Background", exact: true })
    .click();
  await page.getByRole("button", { name: "Colors", exact: true }).click();
  await page.getByRole("button", { name: "Use #6b9cff", exact: true }).click();
  await draw(page);
  await expect.poll(() => pixel(page)).toEqual([255, 111, 97, 255]);
  await page.getByRole("button", { name: "Open layers", exact: true }).click();
  await page
    .getByRole("button", { name: "Hide layer Layer 2", exact: true })
    .click();
  await expect.poll(() => pixel(page)).toEqual([107, 156, 255, 255]);
  await page
    .getByRole("button", { name: "Show layer Layer 2", exact: true })
    .click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Select layer Background", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page
    .getByRole("button", { name: "Export artwork", exact: true })
    .click();
  const exported = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download editable project", exact: true })
    .click();
  const file = await projectFile(await exported);
  expect(file.format).toBe("pixel-art-v2");
  expect(file.layers).toHaveLength(2);
  expect(file.layers[0].state[0]).toBeNull();
  expect(file.layers[1].state[0]).toBe("#ff6f61");
  await page.reload();
  await expect.poll(() => pixel(page)).toEqual([255, 111, 97, 255]);
  await page.getByRole("button", { name: "Open layers", exact: true }).click();
  await page
    .getByRole("button", { name: "Select layer Layer 2", exact: true })
    .click();
  await page.getByLabel("Layer name", { exact: true }).fill("Sky");
  await page.getByRole("button", { name: "Rename layer", exact: true }).click();
  await page
    .getByRole("button", { name: "Duplicate layer", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Lower layer Sky copy", exact: true })
    .click();
  await expect(
    page
      .getByLabel("Project layers")
      .getByRole("button", { name: /Select layer/ })
      .first(),
  ).toHaveAccessibleName("Select layer Sky");
  await page.screenshot({
    path: "../.artifacts/layers-desktop.png",
    fullPage: true,
  });
});

test("two browser accounts keep layer history separate and recover deleted layers live", async ({
  page,
  browser,
}) => {
  await signIn(page);
  const room = await createRoom(page, "Layers together");
  await page.goto("/room/" + room.id);
  await expect(
    page.getByText("All changes saved", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Open layers", exact: true }).click();
  await page.getByRole("button", { name: "Add layer", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Select layer Layer 2", exact: true }),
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
    await friend
      .getByRole("button", { name: "Open layers", exact: true })
      .click();
    await expect(
      friend.getByRole("button", { name: "Add layer", exact: true }),
    ).toBeDisabled();
    await friend
      .getByRole("button", { name: "Select layer Layer 2", exact: true })
      .click();
    await friend.getByRole("button", { name: "Colors", exact: true }).click();
    await friend
      .getByRole("button", { name: "Use #6b9cff", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Select layer Background", exact: true })
      .click();
    await page.getByRole("button", { name: "Colors", exact: true }).click();
    await page
      .getByRole("button", { name: "Use #ff6f61", exact: true })
      .click();
    await draw(page);
    await expect.poll(() => pixel(friend)).toEqual([255, 111, 97, 255]);
    await draw(friend);
    await expect.poll(() => pixel(page)).toEqual([107, 156, 255, 255]);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect.poll(() => pixel(friend)).toEqual([107, 156, 255, 255]);
    await page
      .getByRole("button", { name: "Open layers", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Select layer Layer 2", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Delete layer", exact: true })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Delete this layer", exact: true })
      .click();
    await expect.poll(() => pixel(friend)).toEqual([0, 0, 0, 0]);
    await page.getByRole("button", { name: "Colors", exact: true }).click();
    await page
      .getByRole("button", { name: "Checkpoints", exact: true })
      .click();
    const row = page
      .locator(".snapshot-row")
      .filter({ hasText: "Before deleting a layer" });
    await row.getByRole("button", { name: "Restore", exact: true }).click();
    await row
      .getByRole("button", { name: "Confirm restore", exact: true })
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

test("project import and visible or active-layer PNG exports preserve their pixels", async ({
  page,
}) => {
  await page.goto("/demo");
  await page
    .locator('input[type="file"]')
    .setInputFiles({
      name: "two.pixel.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(layeredFile())),
    });
  await expect.poll(() => pixel(page)).toEqual([0, 0, 255, 255]);
  await page
    .getByRole("button", { name: "Export artwork", exact: true })
    .click();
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
      return Array.from(ctx.getImageData(0, 0, 1, 1).data);
    }, bytes);
  };
  expect(await png()).toEqual([0, 0, 255, 255]);
  await page.getByLabel("PNG content", { exact: true }).selectOption("layer");
  expect(await png()).toEqual([255, 0, 0, 255]);
});

test("owner project replacement creates a recovery checkpoint and saves all layers", async ({
  page,
}) => {
  await signIn(page);
  const room = await createRoom(page, "Import safely");
  await page.goto("/room/" + room.id);
  await expect(
    page.getByText("All changes saved", { exact: true }),
  ).toBeVisible();
  const file = layeredFile();
  file.width = 32;
  file.height = 32;
  file.layers.forEach((l) => {
    l.state = [...l.state, ...Array(768).fill(null)];
  });
  file.state = file.layers[1].state;
  await page
    .locator('input[type="file"]')
    .setInputFiles({
      name: "two.pixel.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(file)),
    });
  await expect(page.getByRole("dialog")).toBeVisible();
  await page
    .getByRole("button", { name: "Import all layers", exact: true })
    .click();
  await expect.poll(() => pixel(page)).toEqual([0, 0, 255, 255]);
  await page.reload();
  await page.getByRole("button", { name: "Open layers", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Select layer Foreground", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Colors", exact: true }).click();
  await page.getByRole("button", { name: "Checkpoints", exact: true }).click();
  await expect(
    page.getByText("Before project import", { exact: true }),
  ).toBeVisible();
});

test("320px layer controls remain reachable and hidden or locked layers pause drawing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/demo");
  await page.getByRole("button", { name: "Open layers", exact: true }).click();
  await page.getByRole("button", { name: "Add layer", exact: true }).click();
  await page
    .getByLabel("Layer name", { exact: true })
    .fill("Clouds and tiny stars");
  await page.getByRole("button", { name: "Rename layer", exact: true }).click();
  await page.screenshot({
    path: "../.artifacts/layers-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
  ).toBe(false);
  await page
    .getByRole("button", { name: "Close side panel", exact: true })
    .click();
  await expect(page.locator(".studio-sidebar")).not.toBeVisible();
  await draw(page);
  await expect.poll(() => pixel(page)).toEqual([201, 255, 112, 255]);
  await page.getByRole("button", { name: "Open layers", exact: true }).click();
  await page
    .getByRole("button", {
      name: "Hide layer Clouds and tiny stars",
      exact: true,
    })
    .click();
  await expect.poll(() => pixel(page)).toEqual([0, 0, 0, 0]);
  await page
    .getByRole("button", {
      name: "Show layer Clouds and tiny stars",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", {
      name: "Lock layer Clouds and tiny stars",
      exact: true,
    })
    .click();
  await expect(
    page.getByText("This layer is locked", { exact: false }),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: "Unlock layer Clouds and tiny stars",
      exact: true,
    })
    .click();
  await expect(
    page.getByText("This layer is locked", { exact: false }),
  ).not.toBeVisible();
});
