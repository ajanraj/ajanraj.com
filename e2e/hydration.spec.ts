import { expect, test } from "@playwright/test";

for (const reducedMotion of ["reduce", "no-preference"] as const) {
  for (const path of ["/", "/writing", "/projects", "/photos", "/gear"]) {
    test(`${path} hydrates without a mismatch (reduced motion: ${reducedMotion})`, async ({
      page,
    }) => {
      const mismatches: string[] = [];
      page.on("console", (message) => {
        if (/hydrat/i.test(message.text())) mismatches.push(message.text());
      });
      await page.emulateMedia({ reducedMotion });
      // Keep the dev server from reading the live photo list.
      await page.route("**/api/photos", (route) =>
        route.fulfill({ json: { photos: [], trips: [], unorganized: [], warnings: [] } }),
      );
      await page.goto(path);
      // The glass effect only turns on after hydration.
      await expect(page.locator(".glass-surface--svg")).toBeVisible();
      await expect(page.locator("main").first()).toHaveCSS("opacity", "1");
      expect(mismatches).toEqual([]);
    });
  }
}
