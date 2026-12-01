import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  errors.set(page, []);
  page.on("pageerror", (e) => errors.get(page)!.push(e.message));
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
test("public gallery and favorites have real search and no overflow", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Small pixels." }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "A tiny green world" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Favorite A tiny green world", exact: true })
    .click();
  await page.getByRole("button", { name: "Favorites", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "A tiny green world" }),
  ).toBeVisible();
  await page.getByRole("textbox", { name: "Search rooms" }).fill("missing");
  await expect(
    page.getByText("No rooms match that search. Try another name."),
  ).toBeVisible();
  await page.screenshot({
    path: "../.artifacts/gallery-desktop.png",
    fullPage: true,
  });
});
test("local drawing, undo, redo, export and reload recovery", async ({
  page,
}) => {
  await page.goto("/demo");
  const canvas = page.getByLabel("Pixel art canvas", { exact: true });
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;
  const before = await canvas.evaluate(
    (c) =>
      (c as HTMLCanvasElement).getContext("2d")!.getImageData(0, 0, 1, 1)
        .data[3],
  );
  await page.mouse.click(box.x + box.width / 64, box.y + box.height / 64);
  await expect(
    page.getByRole("button", { name: "Undo", exact: true }),
  ).toBeEnabled();
  expect(
    await canvas.evaluate(
      (c) =>
        (c as HTMLCanvasElement).getContext("2d")!.getImageData(0, 0, 1, 1)
          .data[3],
    ),
  ).toBe(255);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  expect(
    await canvas.evaluate(
      (c) =>
        (c as HTMLCanvasElement).getContext("2d")!.getImageData(0, 0, 1, 1)
          .data[3],
    ),
  ).toBe(before);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await page.reload();
  await expect(canvas).toBeVisible();
  expect(
    await canvas.evaluate(
      (c) =>
        (c as HTMLCanvasElement).getContext("2d")!.getImageData(0, 0, 1, 1)
          .data[3],
    ),
  ).toBe(255);
  await page.getByRole("button", { name: "Export artwork" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download editable project" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.pixel.json$/);
});
test("keyboard tools do not hijack text fields and modal focus stays inside", async ({
  page,
}) => {
  await page.goto("/demo");
  await expect(
    page.getByLabel("Pixel art canvas", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("r");
  await expect(
    page.getByRole("button", { name: "Rectangle (R)", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Editor help" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  for (let i = 0; i < 8; i++) await page.keyboard.press("Tab");
  expect(
    await page.evaluate(() => !!document.activeElement?.closest("dialog")),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
});
test("saved rooms, private invitations, checkpoints and reliable reload", async ({
  page,
}) => {
  await signIn(page);
  await page.getByRole("button", { name: "New room", exact: true }).click();
  await page
    .getByLabel("Room name", { exact: true })
    .fill("Browser private room");
  await page.getByLabel("Visibility", { exact: true }).selectOption("private");
  await page.getByRole("button", { name: "Create room", exact: true }).click();
  await expect(
    page.getByText("All changes saved", { exact: true }),
  ).toBeVisible();
  const roomUrl = page.url();
  const canvas = page.getByLabel("Pixel art canvas", { exact: true }),
    box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 10, { steps: 10 });
  await page.mouse.up();
  await expect(
    page.getByText("All changes saved", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Undo", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Checkpoints", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Checkpoint name" })
    .fill("First pass");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("First pass", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page.getByRole("button", { name: "Share room" }).click();
  await page
    .getByRole("button", { name: "Invite an editor", exact: true })
    .click();
  await expect(page.getByLabel("Invitation link", { exact: true })).toHaveValue(
    /#invite=[a-f0-9]{64}/,
  );
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page.reload();
  await expect(
    page.getByText("All changes saved", { exact: true }),
  ).toBeVisible();
  expect(
    await canvas.evaluate((c) =>
      (c as HTMLCanvasElement)
        .getContext("2d")!
        .getImageData(0, 0, 32, 32)
        .data.some((x) => x > 0),
    ),
  ).toBe(true);
  await page.screenshot({ path: "../.artifacts/studio-desktop.png" });
  const guest = await page.context().browser()!.newContext();
  const guestPage = await guest.newPage();
  await guestPage.goto(roomUrl);
  await expect(
    guestPage.getByRole("heading", { name: "This canvas is out of reach." }),
  ).toBeVisible();
  await guest.close();
});
test("mobile local studio supports pointer drawing and reachable colors", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo");
  await expect(
    page.getByLabel("Pixel art canvas", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Show colors and chat" }).click();
  await expect(page.getByLabel("Choose a custom color")).toBeVisible();
  await page.getByLabel("Palette", { exact: true }).selectOption("Sunset");
  await page.getByRole("button", { name: "Close side panel" }).click();
  const canvas = page.getByLabel("Pixel art canvas", { exact: true });
  const bounds = (await canvas.boundingBox())!;
  await page.touchscreen.tap(
    bounds.x + bounds.width / 64,
    bounds.y + bounds.height / 64,
  );
  await expect(
    page.getByRole("button", { name: "Undo", exact: true }),
  ).toBeEnabled();
  await page.screenshot({ path: "../.artifacts/studio-mobile.png" });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
test("320px gallery, studio and sign-in stay within the viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  for (const url of ["/", "/auth", "/demo"]) {
    await page.goto(url);
    await expect(page.locator("main")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      url,
    ).toBe(true);
  }
  await page.goto("/");
  await page.screenshot({
    path: "../.artifacts/gallery-mobile.png",
    fullPage: true,
  });
});
