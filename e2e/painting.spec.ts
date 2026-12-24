import { expect, test } from "@playwright/test";

test("the full painting opens from Photos, keeps its settings and closes back to the page", async ({
  page,
}) => {
  await page.route("**/api/photos", (route) =>
    route.fulfill({ json: { photos: [], trips: [], unorganized: [], warnings: [] } }),
  );
  await page.goto("/photos");
  const toggle = page.getByRole("link", { name: "Full painting" });
  const view = page.getByRole("dialog", { name: /^Painting of/ });
  // The link works before hydration too, but then nothing holds the focus to give back.
  await expect(page.locator(".glass-surface--svg")).toBeVisible();
  await toggle.click();
  await expect(view).toBeVisible();
  await view.getByLabel("Place").selectOption("cornwall");
  await expect(page.getByRole("dialog", { name: "Painting of Cornwall" })).toBeVisible();
  await view.getByLabel("Light").selectOption("night");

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
  await expect(toggle).toBeFocused();
  await toggle.click();
  await expect(view.getByLabel("Light")).toHaveValue("night");
  await page.goBack();
  await expect(view).toHaveCount(0);
  await expect(page).toHaveURL(/\/photos$/);
});
