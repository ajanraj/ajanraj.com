import { expect, test } from "@playwright/test";

test("the painting at the end of a page can be changed, opened full screen and closed again", async ({
  page,
}) => {
  await page.goto("/writing");
  const bar = page.getByRole("group", { name: "Change the painting" });
  const open = page.getByRole("button", { name: "View full screen" });
  const view = page.getByRole("dialog", { name: /^Painting of/ });
  // The bar does nothing before hydration.
  await expect(page.locator(".glass-surface--svg")).toBeVisible();
  await bar.getByLabel("Place").selectOption("peak-district");
  await bar.getByLabel("Light").selectOption("night");
  await open.click();
  await expect(page.getByRole("dialog", { name: "Painting of Peak District" })).toBeVisible();
  await expect(view.getByLabel("Light")).toHaveValue("night");

  // Paint has to arrive: a view opened before it has a size would stay empty.
  await expect
    .poll(() =>
      view
        .locator("canvas")
        .first()
        .evaluate((canvas: HTMLCanvasElement) => {
          const pixels = canvas
            .getContext("2d")
            ?.getImageData(0, 0, canvas.width, canvas.height).data;
          return pixels?.some((value) => value > 0);
        }),
    )
    .toBe(true);

  await page.keyboard.press("Escape");
  await expect(view).toHaveCount(0);
  await expect(page).toHaveURL(/\/writing$/);
  await expect(open).toBeFocused();
  await open.click();
  await expect(view).toBeVisible();
  await page.goBack();
  await expect(view).toHaveCount(0);
  await expect(page).toHaveURL(/\/writing$/);

  // Another page starts with its own place, but in the same light.
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await expect(bar.getByLabel("Place")).toHaveValue("margate");
  await expect(bar.getByLabel("Light")).toHaveValue("night");
});

test("a shared full screen link closes to the page it belongs to", async ({ page }) => {
  await page.goto("/nothing-here?view=painting");
  const view = page.getByRole("dialog", { name: /^Painting of/ });
  await expect(view).toBeVisible();
  await view.getByRole("button", { name: "Leave full screen" }).click();
  await expect(view).toHaveCount(0);
  await expect(page).toHaveURL(/\/nothing-here$/);
});

test.describe("on a narrow phone", () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });

  test("the longest bar fits above the navigation", async ({ page }) => {
    await page.goto("/gear");
    const bar = page.getByRole("group", { name: "Change the painting" });
    await expect(page.locator(".glass-surface--svg")).toBeVisible();
    await bar.getByLabel("Place").selectOption("peak-district");
    await bar.getByLabel("Light").selectOption("golden");
    await page.evaluate(() =>
      window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
    );
    const box = await bar.boundingBox();
    const nav = await page.locator(".glass-surface--svg").boundingBox();
    if (!box || !nav) throw new Error("The bar or the navigation is missing");
    // One line of 44px targets, inside its border.
    expect(box.height).toBeLessThanOrEqual(46);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    expect(box.y + box.height).toBeLessThanOrEqual(nav.y);
  });
});

test("rain only falls where the picture is already painted", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("painting", JSON.stringify({ light: "day", weather: "rain" }));
  });
  await page.goto("/gear?view=painting");
  const canvases = page.getByRole("dialog").locator("canvas");
  await expect(canvases).toHaveCount(2);
  // Follow the first sweep, looking for rain in columns that have hardly any paint yet.
  const seen = await canvases.first().evaluate(async (paint: HTMLCanvasElement) => {
    const air = paint.nextElementSibling;
    if (!(air instanceof HTMLCanvasElement)) throw new Error("The canvas for the rain is missing");
    const covered = (canvas: HTMLCanvasElement, x: number, width: number) => {
      const pixels = canvas.getContext("2d")?.getImageData(x, 0, width, canvas.height).data ?? [];
      let count = 0;
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 8) count++;
      return count / (pixels.length / 4);
    };
    const result = { halfPainted: 0, rainOnBare: 0, rainAtEnd: 0 };
    const deadline = performance.now() + 20_000;
    while (performance.now() < deadline) {
      await new Promise(requestAnimationFrame);
      const width = Math.floor(paint.width / 8);
      const columns = Array.from({ length: 8 }, (_, i) => ({
        paint: covered(paint, i * width, width),
        rain: covered(air, i * width, width),
      }));
      const bare = columns.filter((column) => column.paint < 0.5);
      if (bare.length > 0 && bare.length < 8) result.halfPainted++;
      result.rainOnBare += bare.filter((column) => column.rain > 0).length;
      result.rainAtEnd = columns.filter((column) => column.rain > 0).length;
      if (result.rainAtEnd === 8) break;
    }
    return result;
  });
  expect(seen.halfPainted).toBeGreaterThan(0);
  expect(seen.rainOnBare).toBe(0);
  expect(seen.rainAtEnd).toBe(8);
});
