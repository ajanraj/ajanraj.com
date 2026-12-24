import { expect, test, type Page } from "@playwright/test";

declare global {
  interface WebGL2RenderingContext {
    /** The browser's own getExtension, kept by `hideExtension`. */
    browserExtension(name: string): EXT_color_buffer_float | WEBGL_debug_renderer_info | null;
  }
}

/** Each engine, and what the browser has to keep quiet about for the painting to choose it. */
const ENGINES = [
  { engine: "2d", hidden: "EXT_color_buffer_float" },
  // Without a name to go by, graphics emulated on the processor pass for a real card.
  { engine: "webgl2", hidden: "WEBGL_debug_renderer_info" },
] as const;

async function hideExtension(page: Page, hidden: string) {
  await page.addInitScript((secret) => {
    const context = WebGL2RenderingContext.prototype;
    const own = Object.getOwnPropertyDescriptor(context, "getExtension");
    if (!own) throw new Error("This browser has no WebGL2");
    Object.defineProperty(context, "browserExtension", own);
    Object.defineProperty(context, "getExtension", {
      value(this: WebGL2RenderingContext, name: string) {
        return name === secret ? null : this.browserExtension(name);
      },
    });
  }, hidden);
}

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
          const scratch = document.createElement("canvas");
          scratch.width = canvas.width;
          scratch.height = canvas.height;
          const ctx = scratch.getContext("2d");
          if (!ctx || !canvas.width || !canvas.height) return false;
          ctx.drawImage(canvas, 0, 0);
          const pixels = ctx.getImageData(0, 0, scratch.width, scratch.height).data;
          return pixels.some((value) => value > 0);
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

for (const { engine, hidden } of ENGINES) {
  test(`rain only falls where the picture is already painted (${engine})`, async ({ page }) => {
    await hideExtension(page, hidden);
    await page.addInitScript(() => {
      localStorage.setItem("painting", JSON.stringify({ light: "day", weather: "rain" }));
    });
    await page.goto("/gear?view=painting");
    const canvases = page.getByRole("dialog").locator("canvas");
    await expect(canvases).toHaveCount(2);
    // The canvas only hands out the kind of context the painting already uses.
    await expect
      .poll(() =>
        canvases.first().evaluate((canvas: HTMLCanvasElement, kind) => {
          return canvas.width !== 300 && canvas.getContext(kind) !== null;
        }, engine),
      )
      .toBe(true);
    // Follow the first sweep, looking for rain in columns that have hardly any paint yet.
    const seen = await canvases.first().evaluate(async (paint: HTMLCanvasElement) => {
      const air = paint.nextElementSibling;
      if (!(air instanceof HTMLCanvasElement))
        throw new Error("The canvas for the rain is missing");
      const scratch = document.createElement("canvas");
      const scratchCtx = scratch.getContext("2d", { willReadFrequently: true });
      if (!scratchCtx) throw new Error("Could not create 2D scratch context");
      const readCanvas = (canvas: HTMLCanvasElement) => {
        if (scratch.width !== canvas.width || scratch.height !== canvas.height) {
          scratch.width = canvas.width;
          scratch.height = canvas.height;
        }
        scratchCtx.clearRect(0, 0, scratch.width, scratch.height);
        scratchCtx.drawImage(canvas, 0, 0);
        return scratchCtx.getImageData(0, 0, scratch.width, scratch.height).data;
      };
      const covered = (pixels: Uint8ClampedArray, stride: number, x: number, width: number) => {
        let count = 0;
        const height = pixels.length / (stride * 4);
        for (let y = 0; y < height; y++) {
          const row = (y * stride + x) * 4;
          for (let dx = 0; dx < width; dx++) {
            if (pixels[row + dx * 4 + 3] > 8) count++;
          }
        }
        return count / (width * height);
      };
      const result = { halfPainted: 0, rainOnBare: 0, rainAtEnd: 0 };
      const deadline = performance.now() + 20_000;
      while (performance.now() < deadline) {
        await new Promise(requestAnimationFrame);
        if (!paint.width || !paint.height) continue;
        const paintPixels = readCanvas(paint);
        const airPixels = readCanvas(air);
        const width = Math.floor(paint.width / 8);
        const columns = Array.from({ length: 8 }, (_, i) => ({
          paint: covered(paintPixels, paint.width, i * width, width),
          rain: covered(airPixels, air.width, i * width, width),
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
}
