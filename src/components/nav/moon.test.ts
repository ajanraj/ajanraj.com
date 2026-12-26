import { expect, test } from "vite-plus/test";
import { moonPhase } from "./moon";

test("follows the real moon to within a day", () => {
  const day = 1 / 29.5;
  expect(Math.abs(moonPhase(new Date("2026-12-24T01:28Z")) - 0.5)).toBeLessThan(day);
  const newMoon = moonPhase(new Date("2026-08-12T17:37Z"));
  expect(Math.min(newMoon, 1 - newMoon)).toBeLessThan(day);
});
