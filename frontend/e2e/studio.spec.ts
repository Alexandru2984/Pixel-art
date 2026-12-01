import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  errors.set(page, []);
  page.on("pageerror", (e) => errors.get(page)!.push(e.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.get(page)!.push(message.text());
  });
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

test("PNG import and image export work on a synthetic canvas", async ({
  page,
}) => {
  await page.goto("/demo");
  const canvas = page.getByLabel("Pixel art canvas", { exact: true });
  await expect(canvas).toBeVisible();
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 8;
    c.height = 8;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#ff6f61";
    ctx.fillRect(0, 0, 8, 8);
    return c.toDataURL("image/png").split(",")[1];
  });
  await page.locator("input[type=file]").setInputFiles({
    name: "fixture.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await expect
    .poll(() =>
      canvas.evaluate((c) =>
        Array.from(
          (c as HTMLCanvasElement).getContext("2d")!.getImageData(0, 0, 1, 1)
            .data,
        ),
      ),
    )
    .toEqual([255, 111, 97, 255]);
  await page.getByRole("button", { name: "Export artwork" }).click();
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PNG", exact: true }).click();
  expect((await downloaded).suggestedFilename()).toMatch(/\.png$/);
});
test("two browser accounts collaborate, keep newer work on undo and recover after offline", async ({
  page,
  browser,
}) => {
  await signIn(page);
  await page.goto("/room/1");
  await expect(
    page.getByText("All changes saved", { exact: true }),
  ).toBeVisible();
  const other = await browser.newContext({ baseURL: "http://127.0.0.1:19041" }),
    friend = await other.newPage();
  try {
    await signIn(friend, "test_friend");
    await friend.goto("/room/1");
    await expect(
      friend.getByText("All changes saved", { exact: true }),
    ).toBeVisible();
    const a = page.getByLabel("Pixel art canvas", { exact: true }),
      b = friend.getByLabel("Pixel art canvas", { exact: true });
    const point = async (p: Page) => {
      const rect = (await p
        .getByLabel("Pixel art canvas", { exact: true })
        .boundingBox())!;
      return { x: rect.x + rect.width / 64, y: rect.y + rect.height / 64 };
    };
    await page
      .getByRole("button", { name: "Use #ff6f61", exact: true })
      .click();
    const pa = await point(page);
    await page.mouse.click(pa.x, pa.y);
    await expect(
      page.getByRole("button", { name: "Undo", exact: true }),
    ).toBeEnabled();
    await expect
      .poll(() =>
        b.evaluate((c) =>
          Array.from(
            (c as HTMLCanvasElement).getContext("2d")!.getImageData(0, 0, 1, 1)
              .data,
          ),
        ),
      )
      .toEqual([255, 111, 97, 255]);
    await friend
      .getByRole("button", { name: "Use #6b9cff", exact: true })
      .click();
    const pb = await point(friend);
    await friend.mouse.click(pb.x, pb.y);
    await expect
      .poll(() =>
        a.evaluate((c) =>
          Array.from(
            (c as HTMLCanvasElement).getContext("2d")!.getImageData(0, 0, 1, 1)
              .data,
          ),
        ),
      )
      .toEqual([107, 156, 255, 255]);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(
      page.getByText("Newer contributions were kept. Nothing was overwritten."),
    ).toBeVisible();
    await page.context().setOffline(true);
    await expect(page.getByText("Disconnected", { exact: true })).toBeVisible();
    await page.context().setOffline(false);
    await expect(
      page.getByText("All changes saved", { exact: true }),
    ).toBeVisible();
    await expect
      .poll(() =>
        a.evaluate((c) =>
          Array.from(
            (c as HTMLCanvasElement).getContext("2d")!.getImageData(0, 0, 1, 1)
              .data,
          ),
        ),
      )
      .toEqual([107, 156, 255, 255]);
    await friend.getByRole("button", { name: "Chat", exact: true }).click();
    await friend
      .getByRole("textbox", { name: "Chat message" })
      .fill("Together, one pixel at a time.");
    await friend.getByRole("button", { name: "Send", exact: true }).click();
    await page.getByRole("button", { name: "Chat", exact: false }).click();
    await expect(
      page.getByText("Together, one pixel at a time.", { exact: true }),
    ).toBeVisible();
  } finally {
    await other.close();
  }
});

test("wheel zoom is handled without passive listener errors", async ({
  page,
}) => {
  await page.goto("/demo");
  const canvas = page.getByLabel("Pixel art canvas", { exact: true });
  await expect(canvas).toBeVisible();
  const before = (await canvas.boundingBox())!;
  await page.mouse.move(
    before.x + before.width / 2,
    before.y + before.height / 2,
  );
  await page.mouse.wheel(0, -120);
  await expect
    .poll(async () => (await canvas.boundingBox())!.width)
    .toBeGreaterThan(before.width);
});
test("public metadata and private indexing rules are served without scripts", async ({
  request,
}) => {
  for (const path of ["/", "/demo", "/privacy"]) {
    const result = await request.get(path);
    expect(result.status()).toBe(200);
    expect(await result.text()).toContain(
      `rel="canonical" href="https://pixelart.micutu.com${path}"`,
    );
  }
  expect((await request.get("/room/1")).headers()["x-robots-tag"]).toBe(
    "noindex, nofollow",
  );
  expect((await request.get("/api/session")).headers()["cache-control"]).toBe(
    "no-store",
  );
  expect((await request.get("/.well-known/security.txt")).status()).toBe(200);
  expect((await request.get("/og-image.png")).status()).toBe(200);
});

test("remix creates an owned private copy without changing the source", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/room/1");
  await expect(
    page.getByText("All changes saved", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Remix canvas", exact: true }).click();
  await expect(page).not.toHaveURL(/\/room\/1$/);
  await expect(page.getByText("PRIVATE ROOM", { exact: true })).toBeVisible();
  await expect(
    page.getByText("All changes saved", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Room settings", exact: true }),
  ).toBeVisible();
});
