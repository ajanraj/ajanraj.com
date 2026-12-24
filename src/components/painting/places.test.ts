import { existsSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { PLACES } from "./places";
import { SPAN } from "./subject";

test.each(PLACES)("$name has a photo and a skyline that runs across all of it", (place) => {
  expect(existsSync(`public/paintings/${place.id}.webp`)).toBe(true);
  const across = place.skyline.map(([x]) => x);
  expect(across[0]).toBe(0);
  expect(across.at(-1)).toBe(SPAN);
  expect(across.every((x, i) => i === 0 || x >= across[i - 1])).toBe(true);
  for (const [, y] of place.skyline) {
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y).toBeLessThan(place.height);
  }
});
