import { expect, test, type Page } from "@playwright/test";

async function expectPageToFit(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

for (const width of [320, 640, 1280]) {
  test(`read a post and reach project actions at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/writing");

    const nav = page.getByRole("navigation", { name: "Main" });
    for (const name of ["Home", "Writing", "Projects", "Photos", "Gear"]) {
      const tab = nav.getByRole("link", { name, exact: true });
      await expect(tab).toHaveText(name);
      await expect(tab).toBeInViewport({ ratio: 1 });
      const target = await tab.boundingBox();
      expect(target?.height).toBeGreaterThanOrEqual(44);
      expect(target?.width).toBeGreaterThanOrEqual(44);
    }

    const posts = page.locator("main li");
    await expect(posts.first()).toBeVisible();
    for (const post of await posts.all()) {
      await expect(post.getByRole("link")).toHaveCount(1);
      const title = post.getByRole("heading", { level: 2 });
      expect(
        await title.evaluate(
          (el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight,
        ),
      ).toBe(true);
    }
    await expectPageToFit(page);

    const first = posts.first();
    const title = await first.getByRole("heading").innerText();
    const published = await first.locator("time").getAttribute("datetime");
    await first.getByRole("link").press("Enter");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(page.locator("article time")).toHaveAttribute("datetime", published!);
    await expect(nav.getByRole("link", { name: "Writing" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expectPageToFit(page);

    await nav.getByRole("link", { name: "Projects" }).click();
    await page.getByRole("link", { name: /Batchwork/ }).click();
    await expect(nav.getByRole("link", { name: "Projects" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    for (const name of ["View Source", "Live Demo"]) {
      const action = page.getByRole("link", { name });
      await expect(action).toBeVisible();
      const box = await action.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
    await expectPageToFit(page);
  });
}
