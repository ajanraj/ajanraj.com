import { expect, test, type Page } from "@playwright/test";

declare global {
  interface Window {
    __workerCount?: number;
  }
}

/**
 * Injects a synchronous preamble inside module Web Workers before the worker module imports,
 * allowing E2E tests to control WebGL2 extension visibility, shader link failure, and context loss
 * without adding test-only hooks to production code.
 */
async function patchWorkerEnvironment(page: Page, workerPreamble: string) {
  await page.route(/\/worker(\.ts|-[^/]+\.js)(\?.*)?$/, async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.has("real")) {
      await route.continue();
      return;
    }
    url.searchParams.set("real", "1");
    const wrapper = [
      "const __queued = [];",
      "self.onmessage = (e) => __queued.push(e);",
      workerPreamble,
      `import(${JSON.stringify(url.href)}).then(() => {`,
      "  const handler = self.onmessage;",
      "  if (handler) for (const e of __queued) handler.call(self, e);",
      "});",
    ].join("\n");
    await route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body: wrapper,
    });
  });
}

/** Preamble that hides WEBGL_debug_renderer_info so SwiftShader passes the real-GPU probe. */
const FORCE_WEBGL2_PREAMBLE = `
const __glProto = WebGL2RenderingContext.prototype;
const __origGetExt = __glProto.getExtension;
__glProto.getExtension = function(name) {
  return name === "WEBGL_debug_renderer_info" ? null : __origGetExt.call(this, name);
};
`;

async function readCanvasCoverage(
  locator: ReturnType<Page["locator"]>,
  sampleW = 160,
  sampleH = 90,
): Promise<number> {
  return locator.evaluate(
    (canvas: HTMLCanvasElement, [w, h]) => {
      if (!canvas.width || !canvas.height) return 0;
      const scratch = document.createElement("canvas");
      scratch.width = w;
      scratch.height = h;
      const ctx = scratch.getContext("2d", { willReadFrequently: true });
      if (!ctx) return 0;
      ctx.drawImage(canvas, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h).data;
      let painted = 0;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] > 8) painted++;
      }
      return painted / (w * h);
    },
    [sampleW, sampleH] as const,
  );
}

test("the painting at the end of a page can be changed, opened full screen and closed again", async ({
  page,
}) => {
  await page.goto("/writing");
  const bar = page.getByRole("group", { name: "Change the painting" });
  const open = page.getByRole("button", { name: "View full screen" });
  const view = page.getByRole("dialog", { name: /^Painting of/ });
  // The bar does nothing before hydration.
  await expect(page.locator(".nav-scene")).toBeVisible();
  await bar.getByLabel("Place").selectOption("peak-district");
  await bar.getByLabel("Light").selectOption("night");
  await open.click();
  await expect(page.getByRole("dialog", { name: "Painting of Peak District" })).toBeVisible();
  await expect(view.getByLabel("Light")).toHaveValue("night");

  // Paint has to arrive: a view opened before it has a size would stay empty.
  await expect.poll(() => readCanvasCoverage(view.locator("canvas"))).toBeGreaterThan(0.05);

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

test("full screen uncovers the painting on the page, and closing puts it back", async ({
  page,
}) => {
  await page.goto("/writing");
  await expect(page.locator(".nav-scene")).toBeVisible();
  const picture = page.locator(".foot-painting canvas");
  const view = page.getByRole("dialog");
  await page.evaluate(() =>
    window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
  );
  await expect.poll(() => readCanvasCoverage(picture), { timeout: 15_000 }).toBeGreaterThan(0.95);
  const onPage = await picture.boundingBox();

  // The whole picture is there from the first moment, on the canvas that was on the page.
  await picture.evaluate((element) => element.setAttribute("data-same", ""));
  await page.getByRole("button", { name: "View full screen" }).click();
  await expect(view).toBeVisible();
  await expect(picture).toHaveAttribute("data-same");
  expect(await readCanvasCoverage(picture)).toBeGreaterThan(0.95);
  await expect.poll(async () => (await picture.boundingBox())?.y).toBeCloseTo(0);

  // More Escapes, at once or while it closes, must not go back another page.
  await page.evaluate(() => {
    for (let i = 0; i < 2; i++)
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  });
  await expect(page).toHaveURL(/\/writing$/);
  await page.keyboard.press("Escape");
  await expect.poll(() => picture.boundingBox()).toEqual(onPage);
  await expect(page).toHaveURL(/\/writing$/);
  await expect(page.locator("body")).not.toHaveCSS("overflow", "hidden");

  // Closed while it is still opening.
  await page.getByRole("button", { name: "View full screen" }).click();
  await page.getByRole("button", { name: "Leave full screen" }).click();
  await expect.poll(() => picture.boundingBox()).toEqual(onPage);
  await expect(page.locator("body")).not.toHaveCSS("overflow", "hidden");
});

test("a shared full screen link closes to the page it belongs to", async ({ page }) => {
  await page.goto("/nothing-here?view=painting");
  const view = page.getByRole("dialog", { name: /^Painting of/ });
  await expect(view).toBeVisible();
  // The button does nothing before hydration.
  await expect(page.locator(".nav-scene")).toBeAttached();
  await expect(view).toBeFocused();
  await view.getByRole("button", { name: "Leave full screen" }).click();
  await expect(view).toHaveCount(0);
  await expect(page).toHaveURL(/\/nothing-here$/);
});

test.describe("on a narrow phone", () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });

  // The meadow, which is the tallest.
  test("the longest bar fits above the navigation", async ({ page }) => {
    await page.addInitScript(() => (Math.random = () => 0));
    await page.goto("/gear");
    const bar = page.getByRole("group", { name: "Change the painting" });
    await expect(page.locator(".nav-scene")).toBeVisible();
    await bar.getByLabel("Place").selectOption("peak-district");
    await bar.getByLabel("Light").selectOption("golden");
    await page.evaluate(() =>
      window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
    );
    const box = await bar.boundingBox();
    const nav = await page.locator(".nav-bar").boundingBox();
    if (!box || !nav) throw new Error("The bar or the navigation is missing");
    // One line of 44px targets, inside its border.
    expect(box.height).toBeLessThanOrEqual(46);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    expect(box.y + box.height).toBeLessThanOrEqual(nav.y);
  });
});

for (const backend of ["cpu", "webgl2"] as const) {
  test(`rain only falls where the picture is already painted (${backend})`, async ({ page }) => {
    if (backend === "webgl2") await patchWorkerEnvironment(page, FORCE_WEBGL2_PREAMBLE);
    await page.addInitScript(() => {
      localStorage.setItem("painting", JSON.stringify({ light: "day" }));
      // The weather is random. This lands on rain.
      Math.random = () => 0.5;
    });
    await page.goto("/gear?view=painting");
    const canvases = page.getByRole("dialog").locator("canvas");
    await expect(canvases).toHaveCount(1);
    const canvas = canvases.first();
    await expect(canvas).toHaveAttribute("data-engine", backend, { timeout: 10_000 });

    // Follow the first sweep on the single canvas: columns strictly ahead of the ragged sweep
    // front must stay completely bare (zero rain pixels), and all 8 columns must animate with
    // rain once painted.
    const seen = await canvas.evaluate(async (el: HTMLCanvasElement) => {
      const scratch = document.createElement("canvas");
      const w = 320;
      const h = 180;
      scratch.width = w;
      scratch.height = h;
      const ctx = scratch.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("Could not create 2D scratch context");

      const read = () => {
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(el, 0, 0, w, h);
        return ctx.getImageData(0, 0, w, h).data;
      };
      const colCov = (pixels: Uint8ClampedArray, col: number) => {
        const cw = w / 8;
        const x0 = col * cw;
        let count = 0;
        for (let y = 0; y < h; y++) {
          const row = y * w;
          for (let x = x0; x < x0 + cw; x++) {
            if (pixels[(row + x) * 4 + 3] > 8) count++;
          }
        }
        return count / (cw * h);
      };

      const result = { halfPainted: 0, rainOnBare: 0, paintedAtEnd: 0, animatedCols: 0 };
      const deadline = performance.now() + 20_000;
      while (performance.now() < deadline) {
        await new Promise(requestAnimationFrame);
        if (!el.width || !el.height) continue;
        const pixels = read();
        const covs = Array.from({ length: 8 }, (_, i) => colCov(pixels, i));
        let rightmostActive = -1;
        for (let i = 0; i < 8; i++) {
          if (covs[i] > 0.15) rightmostActive = i;
        }
        // Any column at least 2 slots ahead of the sweep front is strictly bare: no rain may appear there.
        if (rightmostActive >= 0 && rightmostActive <= 5) {
          result.halfPainted++;
          for (let i = rightmostActive + 2; i < 8; i++) {
            if (covs[i] > 0) result.rainOnBare++;
          }
        }
        result.paintedAtEnd = covs.filter((c) => c > 0.98).length;
        if (result.paintedAtEnd === 8) break;
      }

      // Confirm rain + strokes actively update across all 8 columns once settled.
      const before = new Uint8ClampedArray(read());
      await new Promise((r) => setTimeout(r, 250));
      const after = read();
      const cw = w / 8;
      for (let col = 0; col < 8; col++) {
        let changed = 0;
        for (let y = 0; y < h; y++) {
          const row = y * w;
          for (let x = col * cw; x < (col + 1) * cw; x++) {
            const p = (row + x) * 4;
            if (
              Math.abs(before[p] - after[p]) +
                Math.abs(before[p + 1] - after[p + 1]) +
                Math.abs(before[p + 2] - after[p + 2]) >
              12
            ) {
              changed++;
            }
          }
        }
        if (changed > 0) result.animatedCols++;
      }
      return result;
    });

    expect(seen.halfPainted).toBeGreaterThan(0);
    expect(seen.rainOnBare).toBe(0);
    expect(seen.paintedAtEnd).toBe(8);
    expect(seen.animatedCols).toBe(8);
  });
}

test("recovers cleanly to CPU rendering if WebGL2 fails after passing the probe", async ({
  page,
}) => {
  // Probe passes (WEBGL_debug_renderer_info hidden), then shader linking fails AFTER the real
  // canvas has already locked its context to webgl2 — proving we swap in a virgin canvas.
  await patchWorkerEnvironment(
    page,
    `
    ${FORCE_WEBGL2_PREAMBLE}
    const __origGetParam = __glProto.getProgramParameter;
    __glProto.getProgramParameter = function(program, pname) {
      if (pname === this.LINK_STATUS) return false;
      return __origGetParam.call(this, program, pname);
    };
  `,
  );
  await page.goto("/gear?view=painting");
  const canvas = page.getByRole("dialog").locator("canvas").first();
  await expect(canvas).toHaveAttribute("data-engine", "cpu", { timeout: 10_000 });
  await expect.poll(() => readCanvasCoverage(canvas)).toBeGreaterThan(0.5);
});

test("resizing keeps the existing picture until fresh paint heals it", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.goto("/gear?view=painting");
  const canvas = page.getByRole("dialog").locator("canvas").first();
  await expect.poll(() => readCanvasCoverage(canvas), { timeout: 15_000 }).toBeGreaterThan(0.95);

  const width = await canvas.evaluate((el: HTMLCanvasElement) => el.width);
  await page.setViewportSize({ width: 760, height: 540 });
  await expect.poll(() => canvas.evaluate((el: HTMLCanvasElement) => el.width)).not.toBe(width);
  // Immediately after resize, old paint must remain visible instead of flashing blank.
  const covAfterResize = await readCanvasCoverage(canvas);
  expect(covAfterResize).toBeGreaterThan(0.9);
});

test("reduced motion paints a finished still picture", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/gear?view=painting");
  const dialog = page.getByRole("dialog");
  const holder = dialog.locator("[aria-hidden='true']").first();
  const canvas = dialog.locator("canvas").first();
  // Wait for the finished still picture to fade in (inline style opacity becomes "1" on finish).
  await expect
    .poll(() => holder.evaluate((el) => (el instanceof HTMLElement ? el.style.opacity : "")), {
      timeout: 15_000,
    })
    .toBe("1");
  expect(await readCanvasCoverage(canvas)).toBeGreaterThan(0.95);

  const changedPixels = await canvas.evaluate(async (el: HTMLCanvasElement) => {
    const s = document.createElement("canvas");
    s.width = 160;
    s.height = 90;
    const ctx = s.getContext("2d", { willReadFrequently: true });
    if (!ctx) return -1;
    const snap = () => {
      ctx.clearRect(0, 0, 160, 90);
      ctx.drawImage(el, 0, 0, 160, 90);
      return new Uint8ClampedArray(ctx.getImageData(0, 0, 160, 90).data);
    };
    const a = snap();
    await new Promise((r) => setTimeout(r, 350));
    const b = snap();
    let diff = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
    return diff;
  });
  expect(changedPixels).toBe(0);

  // Another place must stay hidden until it is finished, however long its photo takes, and whatever
  // the old picture does meanwhile.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.context().route("**/paintings/margate.webp", async (route) => {
    await held;
    await route.continue();
  });
  await dialog.getByLabel("Place").selectOption("margate");
  await expect(holder).toHaveCSS("opacity", "0");
  // Without the page showing through meanwhile.
  await expect(page.locator(".foot-painting-edge")).not.toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  );
  await page.setViewportSize({ width: 1000, height: 600 });
  await page.waitForTimeout(1500);
  await expect(holder).toHaveCSS("opacity", "0");
  release();
  await expect(holder).toHaveCSS("opacity", "1", { timeout: 15_000 });

  // It also closes with nothing sliding.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("paints on the page itself when the worker cannot start", async ({ page }) => {
  await page.route(/\/worker(\.ts|-[^/]+\.js)/, (route) => route.fulfill({ status: 404 }));
  await page.goto("/gear?view=painting");
  const canvas = page.getByRole("dialog").locator("canvas");
  await expect.poll(() => readCanvasCoverage(canvas), { timeout: 15_000 }).toBeGreaterThan(0.98);
});

test("pauses off screen and in a background tab without leaking workers across navigations", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    let count = 0;
    class CountingWorker extends NativeWorker {
      constructor(url: string | URL, opts?: WorkerOptions) {
        count++;
        super(url, opts);
      }
    }
    window.Worker = CountingWorker;
    Object.defineProperty(window, "__workerCount", { get: () => count });
  });

  await page.goto("/writing");
  await expect(page.locator(".nav-scene")).toBeVisible();
  const nav = page.locator("nav");
  for (const label of ["Projects", "Home", "Writing", "Projects", "Home"]) {
    await nav.getByRole("link", { name: label, exact: true }).click();
    await page.waitForTimeout(250);
  }
  const workerCount = await page.evaluate(() => window.__workerCount ?? 0);
  expect(workerCount).toBe(1);

  const countCanvasDiff = (locator: ReturnType<Page["locator"]>) =>
    locator.evaluate(async (el: HTMLCanvasElement) => {
      const s = document.createElement("canvas");
      s.width = 160;
      s.height = 90;
      const ctx = s.getContext("2d", { willReadFrequently: true });
      if (!ctx) return -1;
      const snap = () => {
        ctx.clearRect(0, 0, 160, 90);
        ctx.drawImage(el, 0, 0, 160, 90);
        return new Uint8ClampedArray(ctx.getImageData(0, 0, 160, 90).data);
      };
      const a = snap();
      await new Promise((r) => setTimeout(r, 300));
      const b = snap();
      let diff = 0;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
      return diff;
    });

  // Scroll to bottom so the bottom painting paints, then scroll to top to confirm it pauses off screen.
  await page.evaluate(() =>
    window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
  );
  const bottomCanvas = page.locator(".foot-painting canvas");
  await expect
    .poll(() => readCanvasCoverage(bottomCanvas), { timeout: 10_000 })
    .toBeGreaterThan(0.1);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(200);
  expect(await countCanvasDiff(bottomCanvas)).toBe(0);

  // Full screen, it is alive again.
  await page.evaluate(() =>
    window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
  );
  await page.getByRole("button", { name: "View full screen" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();

  // Nothing is painted in a background tab, and the painting carries on when the tab is back.
  const fullCanvas = page.getByRole("dialog").locator("canvas");
  const setTabHidden = (hidden: boolean) =>
    page.evaluate((value) => {
      Object.defineProperty(document, "hidden", { configurable: true, value });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  await expect.poll(() => countCanvasDiff(fullCanvas), { timeout: 10_000 }).toBeGreaterThan(0);
  await setTabHidden(true);
  await page.waitForTimeout(200);
  expect(await countCanvasDiff(fullCanvas)).toBe(0);
  await setTabHidden(false);
  await expect.poll(() => countCanvasDiff(fullCanvas)).toBeGreaterThan(0);
});

test("survives a lost WebGL2 context and repaints after restore", async ({ page }) => {
  await patchWorkerEnvironment(
    page,
    `
    ${FORCE_WEBGL2_PREAMBLE}
    const __origGetCtx = OffscreenCanvas.prototype.getContext;
    let __triggered = false;
    OffscreenCanvas.prototype.getContext = function(type, attrs) {
      const ctx = __origGetCtx.call(this, type, attrs);
      if (type === "webgl2" && this.width > 2 && ctx && !__triggered) {
        __triggered = true;
        setTimeout(() => {
          const ext = ctx.getExtension("WEBGL_lose_context");
          if (!ext) return;
          ext.loseContext();
          setTimeout(() => ext.restoreContext(), 150);
        }, 1200);
      }
      return ctx;
    };
  `,
  );
  await page.goto("/gear?view=painting");
  const canvas = page.getByRole("dialog").locator("canvas").first();
  await expect(canvas).toHaveAttribute("data-engine", "webgl2", { timeout: 10_000 });
  // Wait past the simulated context loss + restore (~1.35s after context creation), then confirm
  // the painting sweeps cleanly back in rather than staying blank.
  await page.waitForTimeout(2200);
  await expect.poll(() => readCanvasCoverage(canvas), { timeout: 15_000 }).toBeGreaterThan(0.85);
});

test("Safari paints without a worker, as its worker canvases can stay blank", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "vendor", { get: () => "Apple Computer, Inc." });
  });
  await page.goto("/gear?view=painting");
  const canvas = page.getByRole("dialog").locator("canvas");
  await expect.poll(() => readCanvasCoverage(canvas), { timeout: 15_000 }).toBeGreaterThan(0.98);
  expect(page.workers()).toHaveLength(0);
});
