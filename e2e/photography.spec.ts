import { expect, test, type Page } from "@playwright/test";
import { getPhotoResponse } from "../src/lib/photography/api";
import type { PhotoInventory } from "../src/lib/photography/types";

async function fixture(page: Page, options: { fail?: boolean; empty?: boolean } = {}) {
  const sizes = [
    [800, 1200],
    [1200, 800],
    [2400, 600],
    [800, 1000],
    [1200, 800],
    [800, 1200],
    [6000, 300],
    [100, 1600],
    [1000, 800],
    [900, 600],
  ];
  const names = sizes.map((_, index) => `${index}.jpg`);
  const response = await getPhotoResponse(
    {
      kind: "r2",
      bucket: {
        list: async () => ({
          truncated: false,
          objects: options.empty ? [] : names.map((key) => ({ key, size: 10 })),
        }),
      },
    },
    {
      trips: [
        {
          id: "journey",
          name: "A quiet journey",
          startDate: "2026-01-01",
          endDate: "2026-01-08",
          horizon: { photo: "0.jpg", y: 0.3, x: 0.5 },
        },
        { id: "one", name: "One afternoon", horizon: { photo: "8.jpg", y: 0.7, x: 0.5 } },
        { id: "empty", name: "An empty trip", startDate: "2024-01-01", endDate: "2024-01-01" },
      ],
      photos: Object.fromEntries(
        names.map((name, index) => [
          name,
          {
            trip: index < 8 ? "journey" : index === 8 ? "one" : undefined,
            order: index,
            alt: `Composition ${index + 1}`,
            camera: index === 0 ? "iPhone 12 Pro Max" : index === 1 ? "Fujifilm X100VI" : undefined,
          },
        ]),
      ),
    },
    Object.fromEntries(
      names
        .slice(0, 7)
        .map((name, index) => [
          name,
          { width: sizes[index][0], height: sizes[index][1], size: 10, sha256: "a".repeat(64) },
        ]),
    ),
  );
  const inventory: PhotoInventory = await response.json();
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/photos") {
      if (options.fail) {
        options.fail = false;
        return route.fulfill({ status: 503, json: { error: "offline" } });
      }
      return route.fulfill({ json: inventory });
    }
    if (url.hostname === "photos.ajanraj.com") {
      const index = Number(url.pathname.split("/").at(-1)?.replace(".jpg", ""));
      if (index === 4) return route.fulfill({ status: 404, body: "missing" });
      const [width, height] = sizes[index];
      return route.fulfill({
        contentType: "image/svg+xml",
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 800 600" preserveAspectRatio="none"><rect width="800" height="600" fill="#879ea6"/><circle cx="600" cy="140" r="65" fill="#eadbc0"/><path d="M0 460L270 180 480 480 620 270 800 440V600H0" fill="#3d5b5c"/><path d="M0 520L300 400 580 550 800 460V600H0" fill="#233f40"/><rect x="6" y="6" width="788" height="588" fill="none" stroke="#e7d8bc" stroke-width="12"/></svg>`,
      });
    }
    if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") return route.abort();
    return route.continue();
  });
}

test("keyboard journey loops, updates cameras, traps focus and restores the originating photo", async ({
  page,
}) => {
  await fixture(page);
  await page.goto("/photos");
  await page.getByRole("link", { name: "8 photos from A quiet journey" }).click();
  // The index previews the same photos, so wait for the trip page before choosing one.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("A quiet journey");
  const trigger = page.getByRole("button", { name: "Open Composition 1 in A quiet journey" });
  await trigger.focus();
  const scroll = await page.evaluate(() => scrollY);
  await page.keyboard.press("Enter");
  const viewer = page.getByRole("dialog");
  await expect(viewer).toBeVisible();
  await expect(page.getByRole("button", { name: "Close photo viewer" })).toBeFocused();
  await expect(viewer).toContainText("Camera: iPhone 12 Pro Max");
  await page.keyboard.press("ArrowRight");
  await expect(viewer).toContainText("2 / 8");
  await expect(viewer).toContainText("Camera: Fujifilm X100VI");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(viewer).toContainText("8 / 8");
  await expect(viewer).toContainText("Camera: Not specified");
  for (let count = 0; count < 5; count++) {
    await page.keyboard.press("Tab");
    expect(await viewer.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(viewer).not.toBeVisible();
  await expect(trigger).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(scroll);
  await page.getByRole("link", { name: "← All photographs" }).click();
  await expect(page.getByRole("link", { name: "1 photo from One afternoon" })).toBeVisible();
});

for (const width of [375, 768, 1440]) {
  test(`uncropped gallery reserves space without overflow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await fixture(page);
    await page.goto("/photos/trips/journey");
    const triggers = page.getByRole("button", { name: /^Open Composition/ });
    await expect(triggers).toHaveCount(8);
    const boxes = await triggers.evaluateAll((elements) =>
      elements.map((element) => {
        const rect = element.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      }),
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect(boxes.every((box) => box.width > 40 && box.height > 40)).toBe(true);
    if (width === 375) {
      expect(boxes[0].width).toBeCloseTo(343, 0);
      expect(boxes[0].width / boxes[0].height).toBeCloseTo(2 / 3, 2);
      expect(boxes[2].width / boxes[2].height).toBeCloseTo(4, 2);
      expect(boxes[1].y).toBeGreaterThan(boxes[0].y);
    } else {
      expect(boxes[0].y).toBe(boxes[1].y);
      expect(boxes[0].height).toBeCloseTo(boxes[1].height, 1);
      expect(boxes.at(-1)!.height).toBeLessThanOrEqual(360);
    }
    await expect(triggers.nth(4)).toContainText("This photograph could not load.");
    await page.screenshot({ path: `test-results/gallery-${width}.png`, fullPage: true });
  });
}

test("touch swipe, single photos, empty trips, retry and reduced motion", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  await fixture(page, { fail: true });
  await page.goto("http://127.0.0.1:3029/photos");
  await expect(page.getByRole("alert")).toContainText("Photographs could not be loaded.");
  await page.getByRole("button", { name: "Retry" }).click();
  await page.getByRole("link", { name: "8 photos from A quiet journey" }).click();
  // The index previews the same photos, so wait for the trip page before choosing one.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("A quiet journey");
  await page.getByRole("button", { name: "Open Composition 1 in A quiet journey" }).tap();
  const viewer = page.getByRole("dialog");
  expect(await viewer.evaluate((element) => getComputedStyle(element).animationName)).toBe("none");
  const client = await context.newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: 300, y: 350 }],
  });
  await client.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: 200, y: 350 }],
  });
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(viewer).toContainText("2 / 8");
  await expect(viewer).toContainText("Fujifilm X100VI");
  await page.getByRole("button", { name: "Close photo viewer" }).tap();
  await page.goto("http://127.0.0.1:3029/photos/trips/one");
  await page.getByRole("button", { name: /^Open Composition/ }).tap();
  await expect(viewer).toContainText("1 / 1");
  await expect(page.getByRole("button", { name: "Next photo" })).toHaveCount(0);
  await page.getByRole("button", { name: "Close photo viewer" }).tap();
  await page.goto("http://127.0.0.1:3029/photos/trips/empty");
  await expect(page.getByText("No photographs here yet.")).toBeVisible();
  await page.goto("http://127.0.0.1:3029/photos/other");
  await page.getByRole("button", { name: /^Open Composition/ }).tap();
  await expect(viewer).toContainText("Elsewhere · 1 / 1");
  await expect(viewer).toContainText("Camera: Not specified");
  await context.close();
});

test("zoom enlarges, pans, loads the larger file on demand and resets", async ({ browser }) => {
  const zoomRequests: string[] = [];
  const watch = (page: Page) =>
    page.on("request", (request) => {
      if (request.url().includes("width=4000")) zoomRequests.push(request.url());
    });
  const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  watch(desktop);
  await fixture(desktop);
  await desktop.goto("http://127.0.0.1:3029/photos/trips/journey");
  await desktop.getByRole("button", { name: "Open Composition 1 in A quiet journey" }).click();
  const viewer = desktop.getByRole("dialog");
  const frame = viewer.locator(".photo-viewer-image");
  const photo = viewer.getByRole("img", { name: "Composition 1" });
  await expect(photo).toHaveClass("opacity-100");
  const scroll = () => frame.evaluate((element) => [element.scrollLeft, element.scrollTop]);
  const fitted = (await frame.boundingBox())!;
  expect(zoomRequests).toEqual([]);

  // Clicking near the top centres there, and dragging moves without zooming back out.
  await desktop.mouse.click(fitted.x + fitted.width / 2, fitted.y + fitted.height * 0.4);
  await expect(viewer.getByRole("button", { name: "Zoom out" })).toBeVisible();
  expect((await photo.boundingBox())!.height).toBeGreaterThan(fitted.height * 1.9);
  await expect.poll(() => zoomRequests.length).toBe(1);
  const [, top] = await scroll();
  await desktop.mouse.move(700, 450);
  await desktop.mouse.down();
  await desktop.mouse.move(700, 380, { steps: 4 });
  await desktop.mouse.up();
  expect((await scroll())[1]).toBeCloseTo(top + 70, 0);
  await desktop.keyboard.press("ArrowDown");
  await expect.poll(async () => (await scroll())[1]).toBeGreaterThan(top + 100);
  await expect(viewer).toContainText("1 / 8");
  await desktop.mouse.click(700, 450);
  await expect(viewer.getByRole("button", { name: "Zoom in" })).toBeVisible();

  // Moving to another photo starts it fitted to the screen.
  await viewer.getByRole("button", { name: "Zoom in" }).click();
  await viewer.getByRole("button", { name: "Next photo" }).click();
  await expect(viewer).toContainText("2 / 8");
  await expect(viewer.getByRole("button", { name: "Zoom in" })).toBeVisible();
  await viewer.getByRole("button", { name: "Previous photo" }).click();
  await expect(viewer).toContainText("1 / 8");
  await expect(viewer.getByRole("button", { name: "Zoom in" })).toBeVisible();
  await desktop.close();

  const context = await browser.newContext({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
    isMobile: true,
  });
  const phone = await context.newPage();
  await fixture(phone);
  await phone.goto("http://127.0.0.1:3029/photos/trips/journey");
  await phone.getByRole("button", { name: "Open Composition 1 in A quiet journey" }).tap();
  const touchPhoto = phone.getByRole("dialog").getByRole("img", { name: "Composition 1" });
  await expect(touchPhoto).toHaveClass("opacity-100");
  await phone.touchscreen.tap(187, 400);
  await expect(phone.getByRole("button", { name: "Zoom in" })).toBeVisible();
  // A pause, so this tap and the next pair are not read as one double tap.
  await phone.waitForTimeout(400);
  await phone.touchscreen.tap(187, 400);
  await phone.touchscreen.tap(187, 400);
  await expect(phone.getByRole("button", { name: "Zoom out" })).toBeVisible();
  await context.close();
});

test("rotation restores focus to the same photo after rows regroup", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await fixture(page);
  await page.goto("/photos/trips/journey");
  const trigger = page.getByRole("button", { name: "Open Composition 2 in A quiet journey" });
  await trigger.click();
  await page.setViewportSize({ width: 768, height: 812 });
  await page.getByRole("button", { name: "Close photo viewer" }).click();
  await expect(trigger).toBeFocused();
});

test("the trip strip lines up every horizon and jumps to each trip", async ({ page }) => {
  await fixture(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/photos");
  const strip = page.getByRole("navigation", { name: "Trips" });
  const horizon = async (name: string, y: number) => {
    const box = (await strip.getByRole("link", { name }).locator("img").boundingBox())!;
    return box.y + box.height * y;
  };
  await expect(strip.getByRole("link")).toHaveCount(2);
  expect(await horizon("A quiet journey", 0.3)).toBeCloseTo(await horizon("One afternoon", 0.7), 0);

  for (let visit = 0; visit < 2; visit++) {
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    await strip.getByRole("link", { name: "One afternoon" }).click();
    await expect(page.getByRole("heading", { name: "One afternoon" })).toBeInViewport();
  }
  await expect(page.getByRole("heading", { name: "Elsewhere" })).toBeVisible();

  // Trips open at the top, the way back returns to the same trip, and its link works directly.
  const section = page.locator("#one");
  await page.getByRole("link", { name: "1 photo from One afternoon" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("One afternoon");
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await page.getByRole("link", { name: "← All photographs" }).click();
  await expect(section.getByRole("heading")).toBeInViewport();
  await page.reload();
  await expect(section.getByRole("heading")).toBeInViewport();
  await page.screenshot({ path: "test-results/trip-index-desktop.png", fullPage: true });

  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/trip-index-mobile.png", fullPage: true });
});
