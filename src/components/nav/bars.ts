/** The scenes the navigation bar can show. Every page load gets one at random. */
export const BARS = ["meadow", "sea", "train"] as const;
export type Bar = (typeof BARS)[number];

/**
 * Picks the bar while the page is still being read, before anything is on screen. Each bar has its
 * own height, so picking later would make it jump.
 */
export const PICK_BAR = `document.documentElement.dataset.bar=${JSON.stringify(BARS)}[Math.floor(Math.random()*${BARS.length})]`;

export const pickedBar = () => BARS.find((bar) => bar === document.documentElement.dataset.bar);
