import { expect, test, type Page } from "@playwright/test";

/** Makes every random pick land at the same point of its list. */
const pick = (page: Page, at: number) =>
  page.addInitScript((value) => (Math.random = () => value), at);

const BARS = [
  { bar: "meadow", at: 0.1 },
  { bar: "sea", at: 0.5 },
  { bar: "train", at: 0.9 },
];

test.beforeEach(({ page }) =>
  // Keep the dev server from reading the live photo list.
  page.route("**/api/photos", (route) =>
    route.fulfill({ json: { photos: [], trips: [], unorganized: [], warnings: [] } }),
  ),
);

for (const { bar, at } of BARS) {
  for (const width of [320, 1280]) {
    test(`the ${bar} bar marks the page you are on at ${width}px`, async ({ page }) => {
      await pick(page, at);
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/");
      const nav = page.getByRole("navigation", { name: "Main" });
      await expect(nav.locator(`.${bar}`)).toBeVisible({ timeout: 20_000 });

      for (const name of ["Gear", "Projects", "Home"]) {
        const link = nav.getByRole("link", { name, exact: true });
        // On a narrow window the button of the developer tools covers the last name.
        await link.press("Enter");
        await expect(link).toHaveAttribute("aria-current", "page");
        // The highlight slides there, and stays clear of the other names.
        await expect
          .poll(() =>
            nav.evaluate((element) => {
              const middle = (box: DOMRect) => box.left + box.width / 2;
              const mark = element.querySelector(".nav-mark")!.getBoundingClientRect();
              const name = element.querySelector("[aria-current] span")!.getBoundingClientRect();
              return Math.abs(middle(mark) - middle(name));
            }),
          )
          .toBeLessThan(1);
      }
    });
  }
}

test("the bar shares its light and weather with the paintings", async ({ page }) => {
  await pick(page, 0.5);
  await page.goto("/writing");
  const bar = page.locator(".nav-bar");
  const controls = page.getByRole("group", { name: "Change the painting" });
  await expect(controls.getByLabel("Weather")).toHaveValue("rain");
  await expect(bar).toHaveAttribute("data-weather", "rain");

  await controls.getByLabel("Weather").selectOption("snow");
  await controls.getByLabel("Light").selectOption("night");
  await expect(bar).toHaveAttribute("data-weather", "snow");
  await expect(bar).toHaveAttribute("data-light", "night");

  // It holds from page to page.
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(bar).toHaveAttribute("data-weather", "snow");

  // Loading the page again picks new weather and a new bar, and keeps the light.
  await pick(page, 0.3);
  await page.reload();
  await expect(bar).toHaveAttribute("data-weather", "mist");
  await expect(bar).toHaveAttribute("data-light", "night");
  await expect(page.locator(".nav-scene.meadow")).toBeVisible();
});

test("the scenes hold still for visitors who prefer reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/writing");
  const bar = page.locator(".nav-bar");
  await expect(page.locator(".nav-scene")).toBeVisible({ timeout: 20_000 });
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(500);
  const before = await bar.screenshot();
  await page.waitForTimeout(700);
  expect((await bar.screenshot()).equals(before)).toBe(true);
});

test("the meadow sky pauses with the canvas behind a full-screen painting", async ({ page }) => {
  await pick(page, 0.3);
  await page.goto("/writing");
  const clouds = page.locator(".meadow-clouds");
  const position = () => clouds.evaluate((layer) => getComputedStyle(layer).transform);
  const initial = await position();
  await expect.poll(position).not.toBe(initial);

  await page.getByRole("button", { name: "View full screen" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const paused = await position();
  await page.waitForTimeout(250);
  expect(await position()).toBe(paused);
  await page.keyboard.press("Escape");
  await expect.poll(position).not.toBe(paused);
});

test("the names still work when the scene cannot load", async ({ page }) => {
  await page.route(/\/nav\/(meadow|sea|train)(\.tsx|-[^/]+\.js)/, (route) => route.abort());
  await page.goto("/");
  await page.getByRole("link", { name: "Writing", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Writing");
  await expect(page.locator(".nav-scene")).toHaveCount(0);
});

test("the names and harbour stay usable without a canvas context", async ({ page }) => {
  await pick(page, 0.5);
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto("/writing");
  await expect(page.locator(".sea-painting img[data-loaded]")).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "Gear" }).click();
  await expect(nav.getByRole("link", { name: "Gear" })).toHaveAttribute("aria-current", "page");
});
