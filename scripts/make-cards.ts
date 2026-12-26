/**
 * Makes the pictures that link previews show, in public/cards: the painting of a page with its title.
 * Run it after adding a page or changing a title, while the site runs with `bun run dev`:
 *
 *   bun run cards                       every page in the sitemap that has a card
 *   bun run cards /writing/new-post     only these pages
 */
import { mkdir } from "node:fs/promises";
import { chromium, type Browser } from "@playwright/test";
import { cardPath } from "../src/lib/page-head";

const SITE = "http://localhost:3000";
const AT_ONCE = 3;
/** The painting starts with loose strokes and is finished well within this time. */
const PAINTING_MS = 9000;

async function read(path: string) {
  const response = await fetch(SITE + path);
  if (!response.ok) throw new Error(`${path} answered with ${response.status}.`);
  return response.text();
}

async function pagesWithCard() {
  const sitemap = await read("/sitemap.xml");
  const paths = [...sitemap.matchAll(/<loc>https?:\/\/[^/<]+([^<]*)<\/loc>/g)].map(
    ([, path]) => path,
  );
  const pages = await Promise.all(paths.map(async (path) => ({ path, html: await read(path) })));
  return pages.filter(({ path, html }) => html.includes(cardPath(path))).map(({ path }) => path);
}

async function makeCard(browser: Browser, path: string) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  // The same evening light on every card, whatever time it is made, under a clear sky.
  await page.addInitScript(() => {
    localStorage.setItem("painting", JSON.stringify({ light: "golden" }));
    // The weather is random, and clear comes first.
    Math.random = () => 0;
  });
  await page.goto(`${SITE}${path}?view=painting`);
  const title = await page.locator("h1").first().textContent();
  if (!title) throw new Error(`${path} has no title to put on its card.`);

  await page.addStyleTag({
    content: `
      .foot-painting-bar, nav, [data-testid="tanstack_devtools"] { display: none !important }
      #card {
        position: fixed; inset: 0; z-index: 9999;
        display: flex; flex-direction: column; justify-content: flex-end;
        padding: 0 72px 56px; color: var(--foreground);
        background: linear-gradient(transparent 38%, var(--background) 92%);
      }
      #card strong {
        font: 400 ${title.length > 24 ? 84 : 136}px/1 var(--font-heading);
        letter-spacing: -0.02em; text-wrap: balance;
        text-shadow: 0 0 0.4em var(--background);
      }
      #card span { margin-top: 20px; font: 400 30px var(--font-sans); opacity: 0.85 }`,
  });
  await page.evaluate((text) => {
    const card = document.createElement("div");
    card.id = "card";
    const heading = document.createElement("strong");
    heading.textContent = text;
    const site = document.createElement("span");
    site.textContent = "ajanraj.com";
    card.append(heading, site);
    document.body.append(card);
  }, title);
  await page.waitForTimeout(PAINTING_MS);
  await page.screenshot({ path: `public${cardPath(path)}`, type: "jpeg", quality: 82 });
  await page.close();
  console.log(`public${cardPath(path)}  ${title}`);
}

const asked = process.argv.slice(2);
const queue = asked.length > 0 ? asked : await pagesWithCard();
await mkdir("public/cards", { recursive: true });
const browser = await chromium.launch();
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    for (let path = queue.shift(); path; path = queue.shift()) await makeCard(browser, path);
  }),
);
await browser.close();
