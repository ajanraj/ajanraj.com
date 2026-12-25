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
      const overflow = await title.evaluate((el) => ({
        x: el.scrollWidth - el.clientWidth,
        y: el.scrollHeight - el.clientHeight,
      }));
      expect(overflow.x).toBeLessThanOrEqual(0);
      // The 32.5px line height can round to 1px of overflow without clipping any text.
      expect(overflow.y).toBeLessThanOrEqual(1);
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

test("a post arrives as finished text, and its code can be copied", async ({ page, context }) => {
  const url = "/writing/reducing-codex-token-usage-with-subagents";
  // Without any script, as link previews and search engines read it.
  const html = await (await page.request.get(url)).text();
  const article = /<article[\s\S]*<\/article>/.exec(html)?.[0] ?? "";
  expect(article).toContain("The hidden cost of delegation");
  expect(article).toContain("pele-flowchart");

  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(url);
  await expect(page.locator(".glass-surface--svg")).toBeVisible();
  await page.getByRole("button", { name: "Copy code" }).last().click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    "hide_spawn_agent_metadata = false",
  );
  await expect(page.getByRole("button", { name: "Copied" })).toHaveCount(0);
});

test("a long post lists its sections, marks the one being read, and leads to the next post", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  // It has sections shorter than the window, which are the easy ones to mark wrongly.
  await page.goto("/writing/rise-of-agents");
  await expect(page.locator(".glass-surface--svg")).toBeVisible();

  const contents = page.getByRole("navigation", { name: "On this page" });
  for (const link of await contents.getByRole("link").all()) {
    await link.click();
    await expect(link).toHaveAttribute("aria-current", "location");
    await expect(link).toBeInViewport();
  }
  await expectPageToFit(page);

  // Without room beside the text, the list is folded away above it.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/writing/reducing-codex-token-usage-with-subagents");
  await expect(page.locator(".glass-surface--svg")).toBeVisible();
  await expect(contents).toHaveCount(0);
  await page.locator("summary", { hasText: "On this page" }).click();
  await contents.getByRole("link", { name: "Use /goal, not Ultra" }).click();
  await expect(page.getByRole("heading", { name: "Use /goal, not Ultra" })).toBeInViewport();

  const next = page.getByRole("link", { name: /^Read next/ });
  await next.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("The Rise of Agents");
  await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
  // The next post starts with its own list folded away.
  await expect(page.locator("summary", { hasText: "On this page" })).toBeVisible();
  await expect(contents).toHaveCount(0);

  await next.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Personal Stack");
  // Too short to need a list.
  await expect(page.getByText("On this page")).toHaveCount(0);
});

test("a project tells its story, and leads to a post and the next project", async ({ page }) => {
  await page.goto("/projects/os-chat");
  await expect(page.locator(".glass-surface--svg")).toBeVisible();
  await expect(page.locator("figure.diagram svg")).toBeVisible();

  // Goes away if the link loads the whole page again.
  await page.evaluate(() => (document.body.dataset.same = "yes"));
  await page.getByRole("link", { name: "The Rise of Agents" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("The Rise of Agents");
  await expect(page.locator("body")).toHaveAttribute("data-same", "yes");

  await page.goBack();
  await page.getByRole("link", { name: /^Next project/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Nano Banana");
});

test("every page in the sitemap exists and has a picture for link previews", async ({
  request,
}) => {
  const sitemap = await (await request.get("/sitemap.xml")).text();
  const paths = [...sitemap.matchAll(/<loc>https:\/\/ajanraj\.com([^<]+)<\/loc>/g)].map(
    ([, path]) => path,
  );
  expect(paths).toContain("/writing/rise-of-agents");
  for (const path of paths) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const html = await response.text();
    const picture = /property="og:image" content="https:\/\/ajanraj\.com([^"]+)"/.exec(html)?.[1];
    expect(picture, path).toBeDefined();
    // A new page gets its picture from `bun run cards`.
    const { status, type } = await request
      .get(picture!)
      .then((file) => ({ status: file.status(), type: file.headers()["content-type"] }));
    expect({ path, status, type }).toEqual({
      path,
      status: 200,
      type: expect.stringMatching(/^image\//),
    });
  }
});

test("the tilted gear pictures stay within a phone screen", async ({ page }) => {
  await page.goto("/gear");
  // They are straight and unscaled until the page is interactive. This is the most enlarged one.
  await expect(page.getByRole("img", { name: "Polar H10" })).toHaveAttribute(
    "style",
    /scale\(1\.2\) rotate\(5deg\)/,
  );
  for (const width of [320, 390, 639]) {
    await page.setViewportSize({ width, height: 844 });
    await expectPageToFit(page);
  }
});

test("the narrow activity chart has an unobscured keyboard focus ring and can scroll", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const chart = page.getByRole("region", { name: /GitHub contributions/ });
  // The last link before the chart.
  await page.getByRole("link", { name: "Stripe Partners" }).first().focus();
  await page.keyboard.press("Tab");
  await expect(chart).toBeFocused();
  await expect(chart).toHaveCSS("mask-image", "none");
  await expect(chart).not.toHaveCSS("outline-style", "none");
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => chart.evaluate((el) => el.scrollLeft)).toBeLessThan(0);
});

test("large browser text keeps mobile controls and project dates in bounds", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "The browser font preference uses Chromium's protocol.");
  await page.setViewportSize({ width: 320, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const session = await page.context().newCDPSession(page);
  await session.send("Page.setFontSizes", { fontSizes: { standard: 32 } });
  await page.goto("/projects/batchwork");
  const nav = page.getByRole("navigation", { name: "Main" });
  for (const name of ["Home", "Writing", "Projects", "Photos", "Gear"]) {
    const tab = nav.getByRole("link", { name, exact: true });
    await expect(tab).toBeInViewport({ ratio: 1 });
    expect(await tab.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await expectPageToFit(page);
  await nav.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Projects");
  await expectPageToFit(page);
});
