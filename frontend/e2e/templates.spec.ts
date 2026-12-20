import { test, expect } from "@playwright/test";
import type { Page, Download } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { makeTemplate } from "../src/templates";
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
  await page.route("**/*", (r) =>
    new URL(r.request().url()).hostname === "127.0.0.1"
      ? r.continue()
      : r.abort(),
  );
});
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]));
async function downloaded(d: Download) {
  return JSON.parse(await readFile((await d.path())!, "utf8"));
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
    r = (await c.boundingBox())!,
    w = await c.evaluate((e) => (e as HTMLCanvasElement).width);
  await page.mouse.click(r.x + r.width / w / 2, r.y + r.height / w / 2);
}

test("template discovery, favorites, palette variants and shared links keep full editable animations", async ({
  page,
}) => {
  await page.goto("/templates");
  await expect(page.locator(".template-card")).toHaveCount(12);
  await page
    .getByLabel("Template category", { exact: true })
    .selectOption("Animation");
  await expect(page.locator(".template-card")).toHaveCount(3);
  await page
    .getByRole("button", { name: "Save template Bouncing slime", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Saved templates", exact: true })
    .click();
  await expect(page.locator(".template-card")).toHaveCount(1);
  await page.reload();
  await page
    .getByRole("button", { name: "Saved templates", exact: true })
    .click();
  await expect(page.locator(".template-card")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Customize Bouncing slime", exact: true })
    .click();
  await page
    .getByLabel("Starter palette", { exact: true })
    .selectOption("candy");
  await page.getByLabel("Starter size", { exact: true }).selectOption("2");
  await page
    .getByRole("button", { name: "Preview animation", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Pause preview", exact: true }),
  ).toBeVisible();
  const wait = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download this project", exact: true })
    .click();
  const file = await downloaded(await wait);
  expect(file.width).toBe(32);
  expect(file.frames).toHaveLength(4);
  expect(file.frames[0].layers).toHaveLength(2);
  expect(file.layers).toBeUndefined();
  await page.locator("summary").click();
  const link = await page
    .getByLabel("Template link", { exact: true })
    .inputValue();
  await page.goto(link);
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByLabel("Starter palette", { exact: true })).toHaveValue(
    "candy",
  );
  await expect(page.getByLabel("Starter size", { exact: true })).toHaveValue(
    "2",
  );
  expect(
    await page.evaluate(() => localStorage.getItem("pixel-draft")),
  ).toBeNull();
});

test("template animation renders only the frames that are displayed", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto("/templates?template=bouncing-slime");
  const preview = page.getByRole("dialog").locator("canvas");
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
    .getByRole("button", { name: "Preview animation", exact: true })
    .click();
  await expect
    .poll(async () => Number(await preview.getAttribute("data-paints")))
    .toBeGreaterThan(0);
  await page.clock.pauseAt(new Date(Date.now() + 250));
  const before = Number(await preview.getAttribute("data-paints"));
  await page.clock.runFor(500);
  const renders = Number(await preview.getAttribute("data-paints")) - before;
  console.log(`Template animation: ${renders} Canvas writes in 500 ms`);
  expect(renders).toBeGreaterThanOrEqual(3);
  expect(renders).toBeLessThanOrEqual(5);
});

test("a template keeps the old draft and device projects support rename, duplicate, download, delete and reopen", async ({
  page,
}) => {
  await page.goto("/demo");
  await draw(page);
  await expect.poll(() => pixel(page)).toEqual([201, 255, 112, 255]);
  await page.goto("/templates?template=cozy-cat");
  await page
    .getByRole("button", { name: "Open in local studio", exact: true })
    .click();
  await expect(canvas(page)).toHaveAttribute("width", "16");
  await page
    .getByRole("button", { name: "Save on this device", exact: true })
    .click();
  await expect(
    page.getByText("A full copy is saved in device projects.", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Device projects", exact: true })
    .click();
  await expect(page.locator(".template-card")).toHaveCount(2);
  await page
    .getByRole("button", {
      name: "Rename device project Cozy cat",
      exact: true,
    })
    .click();
  await page.getByLabel("Project name", { exact: true }).fill("My first cat");
  await page
    .getByRole("button", { name: "Rename project", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "Duplicate device project My first cat",
      exact: true,
    })
    .click();
  await expect(page.locator(".template-card")).toHaveCount(3);
  const wait = page.waitForEvent("download");
  await page
    .getByRole("button", {
      name: "Download device project My first cat copy",
      exact: true,
    })
    .click();
  expect((await downloaded(await wait)).name).toBe("My first cat copy");
  await page
    .getByRole("button", {
      name: "Delete device project My first cat copy",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Remove device copy", exact: true })
    .click();
  await expect(page.locator(".template-card")).toHaveCount(2);
  await page
    .getByRole("button", {
      name: "Open device project My little world",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Open in local studio", exact: true })
    .click();
  await expect(canvas(page)).toHaveAttribute("width", "32");
  await expect.poll(() => pixel(page)).toEqual([201, 255, 112, 255]);
});

test("full and damaged device storage keep the current local draft and leave download available", async ({
  page,
}) => {
  await page.goto("/demo");
  await expect(canvas(page)).toBeVisible();
  await expect(
    page.getByText("Saved on this device", { exact: true }),
  ).toBeVisible();
  const prior = await page.evaluate(() => localStorage.getItem("pixel-draft"));
  const project = makeTemplate("cozy-cat");
  await page.evaluate(
    (project) =>
      localStorage.setItem(
        "pixel-device-projects",
        JSON.stringify({
          version: 1,
          entries: Array.from({ length: 8 }, (_, i) => ({
            id: crypto.randomUUID(),
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            project: { ...project, name: "Cat " + i },
          })),
        }),
      ),
    project,
  );
  await page.goto("/templates?template=tiny-robot");
  await page
    .getByRole("button", { name: "Open in local studio", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("8 projects");
  expect(await page.evaluate(() => localStorage.getItem("pixel-draft"))).toBe(
    prior,
  );
  const wait = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download this project", exact: true })
    .click();
  expect((await downloaded(await wait)).name).toBe("Tiny robot");
  await page.evaluate(() =>
    localStorage.setItem("pixel-device-projects", "{broken"),
  );
  await page.reload();
  await page
    .getByRole("button", { name: "Open in local studio", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("damaged");
  expect(await page.evaluate(() => localStorage.getItem("pixel-draft"))).toBe(
    prior,
  );
  expect(
    await page.evaluate(() => localStorage.getItem("pixel-device-projects")),
  ).toBe("{broken");
  await page.goto("/projects");
  await expect(page.getByRole("alert")).toContainText("damaged");
});

test("a stale editor tab stops autosaving and can keep its own copy without overwriting a new template", async ({
  page,
  context,
}) => {
  await page.goto("/demo");
  await draw(page);
  const other = await context.newPage();
  watch(other);
  try {
    await other.goto("/templates?template=cozy-cat");
    await other
      .getByRole("button", { name: "Open in local studio", exact: true })
      .click();
    await expect(canvas(other)).toHaveAttribute("width", "16");
    await page
      .getByRole("button", { name: "Use #6b9cff", exact: true })
      .click();
    await draw(page);
    await expect(
      page.getByText("Local canvas · export to keep", { exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => JSON.parse(localStorage.getItem("pixel-draft")!).name,
      ),
    ).toBe("Cozy cat");
    await page
      .getByRole("button", { name: "Save on this device", exact: true })
      .click();
    await expect(
      page.getByText("A full copy is saved in device projects.", {
        exact: true,
      }),
    ).toBeVisible();
    const stored = await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("pixel-device-projects")!).entries[0]
          .project,
    );
    expect(stored.width).toBe(32);
    expect(stored.state[0]).toBe("#6b9cff");
    expect(errors.get(other)).toEqual([]);
  } finally {
    await other.close();
  }
});

test("320px template filters, starter settings and device library stay reachable in both themes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/templates");
  await page.getByLabel("Search templates", { exact: true }).fill("fire");
  await expect(page.locator(".template-card")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Customize Little campfire", exact: true })
    .click();
  await page
    .getByLabel("Starter palette", { exact: true })
    .selectOption("twilight");
  await page.getByLabel("Starter size", { exact: true }).selectOption("2");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
  ).toBe(false);
  await page.screenshot({
    path: "../.artifacts/templates-mobile-dialog.png",
    fullPage: false,
  });
  await page
    .getByRole("button", { name: "Open in local studio", exact: true })
    .click();
  await expect(canvas(page)).toHaveAttribute("width", "64");
  await expect(page.getByLabel("Project frames")).toBeVisible();
  await page
    .getByRole("button", { name: "Show colors and chat", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Save on this device", exact: true })
    .click();
  await expect(
    page.getByText("A full copy is saved in device projects.", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Device projects", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Use light theme", exact: true })
    .click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
  ).toBe(false);
  await page.screenshot({
    path: "../.artifacts/device-projects-mobile.png",
    fullPage: true,
  });
});

test("unknown shared template IDs stay in the library and daily prompts open a valid starter", async ({
  page,
}) => {
  await page.goto(
    "/templates?template=__proto__&palette=constructor&scale=1000000",
  );
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(
    page.getByText(
      "That template is unavailable. Choose one from the library.",
      { exact: true },
    ),
  ).toBeVisible();
  expect(
    await page.evaluate(() => localStorage.getItem("pixel-draft")),
  ).toBeNull();
  await page
    .getByRole("button", { name: "Try today’s prompt", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByLabel("Starter size", { exact: true })).toHaveValue(
    "1",
  );
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.screenshot({
    path: "../.artifacts/templates-desktop.png",
    fullPage: true,
  });
});
test("template SEO and private indexing stay consistent across direct and client navigation", async ({
  page,
  request,
}) => {
  for (const path of [
    "/",
    "/demo",
    "/privacy",
    "/templates",
    "/projects",
    "/auth",
  ]) {
    const response = await request.get(path),
      html = await response.text();
    await page.goto(path);
    const title = await page.title();
    expect(html).toContain(`<title>${title}</title>`);
    const robots = await page
      .locator('meta[name="robots"]')
      .getAttribute("content");
    expect(html).toContain(`name="robots" content="${robots}"`);
    if (path === "/projects" || path === "/auth")
      expect(response.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  }
  await page.goto("/templates");
  await page
    .getByRole("link", { name: "Your device projects", exact: false })
    .click();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex, nofollow",
  );
  await page
    .getByRole("link", { name: "Browse templates", exact: true })
    .click();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "index, follow",
  );
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
    "content",
    "https://pixelart.micutu.com/templates",
  );
  expect(await (await request.get("/sitemap.xml")).text()).toContain(
    "https://pixelart.micutu.com/templates",
  );
  expect(await (await request.get("/robots.txt")).text()).toContain(
    "Disallow: /projects",
  );
});
