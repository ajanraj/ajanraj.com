import { expect, test } from "@playwright/test";

// Headless Chromium hides scrollbars by default, which would hide the shift this guards against.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

for (const width of [640, 780, 1280]) {
  test(`content stays centered with and without a scrollbar at ${width}px`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const content = page.locator("main").first();
    const navBar = page.getByRole("navigation", { name: "Main" }).locator("> *");

    for (const { height, hasScrollbar } of [
      { height: 600, hasScrollbar: true },
      { height: 5000, hasScrollbar: false },
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto("/writing");
      await expect(content).toBeVisible();

      const root = await page.evaluate(() => ({
        scrollbar: window.innerWidth - document.documentElement.clientWidth,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }));
      expect(root.scrollbar > 0).toBe(hasScrollbar);
      expect(root.overflow).toBeLessThanOrEqual(0);

      for (const element of [content, navBar]) {
        const box = (await element.boundingBox())!;
        expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(0.5);
      }
    }
  });
}

test("the trip strip fits a narrow window with a scrollbar", async ({ page }) => {
  const photo = { name: "a.jpg", thumbnail: "", fullSize: "", original: "", size: 1, alt: "A" };
  const trip = { name: "Trip", cover: "a.jpg", count: 1, photoNames: ["a.jpg"] };
  const trips = Array.from({ length: 8 }, (_, index) => ({ ...trip, id: `trip-${index}` }));
  await page.route("**/api/photos", (route) =>
    route.fulfill({ json: { photos: [photo], trips, unorganized: [], warnings: [] } }),
  );
  await page.setViewportSize({ width: 480, height: 600 });
  await page.goto("/photos");
  await expect(page.getByRole("navigation", { name: "Trips" })).toBeVisible();
  const root = await page.evaluate(() => ({
    scrollbar: window.innerWidth - document.documentElement.clientWidth,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }));
  expect(root.scrollbar).toBeGreaterThan(0);
  expect(root.overflow).toBe(0);
});
