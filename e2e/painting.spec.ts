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
