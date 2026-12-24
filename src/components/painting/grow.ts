import { framePlace, type Framing } from "./painter";
import type { Place } from "./places";

/** How a place is framed at the foot of a page, and how when it fills the window. */
export const PAGE_FRAMING: Framing = { horizon: 0.4, strip: false };
export const FULL_FRAMING: Framing = { horizon: 0.56, strip: false };

/** Quick to respond, then slow to settle. */
const EASING = "cubic-bezier(0.32, 0.72, 0, 1)";
const GROW: KeyframeAnimationOptions = { duration: 700, easing: EASING, fill: "both" };
const SHRINK: KeyframeAnimationOptions = { duration: 520, easing: EASING, fill: "both" };

/** What moves. Each has a painting and a bar, and the full view also has a ground behind them. */
export interface PageParts {
  painting: HTMLElement;
  bar: HTMLElement;
}
export interface FullViewParts extends PageParts {
  dialog: HTMLElement;
  ground: HTMLElement;
}

/**
 * Where the full view has to be for its picture to lie exactly on the page's painting, with the same
 * waves on the same waves, whatever the size of the window.
 */
function poseOnPage(full: FullViewParts, page: PageParts, place: Place) {
  const { clientWidth, clientHeight } = full.dialog;
  const box = page.painting.getBoundingClientRect();
  const small = framePlace(place, box.width, box.height, PAGE_FRAMING);
  const large = framePlace(place, clientWidth, clientHeight, FULL_FRAMING);
  const scale = small.zoomX / large.zoomX;
  const x = box.left + (large.left - small.left) * small.zoomX;
  const y = box.top + (large.top - small.top) * small.zoomY;
  const edges = [box.top, clientWidth - box.right, clientHeight - box.bottom, box.left];
  const barShift = page.bar.getBoundingClientRect().top - full.bar.getBoundingClientRect().top;
  return {
    scale,
    painting: `translate(${x}px, ${y}px) scale(${scale})`,
    clip: `inset(${edges.map((edge) => `${Math.max(0, edge)}px`).join(" ")})`,
    bar: `translateY(${barShift}px)`,
    /** The page's painting, as seen from inside the full one. */
    page: {
      left: `${(box.left - x) / scale}px`,
      top: `${(box.top - y) / scale}px`,
      width: `${box.width / scale}px`,
      height: `${box.height / scale}px`,
    },
  };
}

/** Grows the full view out of the page's painting. */
export function growFromPage(full: FullViewParts, page: PageParts, place: Place): Animation[] {
  const pose = poseOnPage(full, page, place);
  lendCanvas(full, page, pose.page);
  return [
    full.dialog.animate({ clipPath: [pose.clip, "inset(0px)"] }, GROW),
    full.painting.animate({ transform: [pose.painting, "none"] }, GROW),
    full.bar.animate({ transform: [pose.bar, "none"] }, GROW),
    full.ground.animate({ opacity: [0, 1, 1] }, GROW),
  ];
}

/** Shrinks the full view back onto the page's painting and fades it out there, or is there at once. */
export function shrinkToPage(
  full: FullViewParts,
  page: PageParts,
  place: Place,
  instantly: boolean,
): Animation[] {
  const timing = instantly ? { ...SHRINK, duration: 0 } : SHRINK;
  returnCanvas(full, page);
  const pose = poseOnPage(full, page, place);
  // A tall window shows less of the width than the page does, so its sides have to blend in there.
  const feather = pose.scale < 0.99 ? "35%" : "0%";
  full.painting.style.maskImage =
    "linear-gradient(to right, transparent, #000 var(--feather), #000 calc(100% - var(--feather)), transparent)";
  return [
    full.dialog.animate({ clipPath: ["inset(0px)", pose.clip] }, timing),
    full.painting.animate({ "--feather": ["0%", feather] }, timing),
    full.painting.animate({ transform: ["none", pose.painting] }, timing),
    full.bar.animate({ transform: ["none", pose.bar] }, timing),
    full.ground.animate({ opacity: [1, 0] }, { ...timing, easing: "ease-in-out" }),
    full.painting.animate({ opacity: [1, 1, 0] }, { ...timing, easing: "linear" }),
  ];
}

/**
 * The brush needs a moment to fill the window, and longer on a slow device. The page's own canvas
 * shows the picture behind it. The canvas itself moves, because Safari can't copy what is on it.
 */
function lendCanvas(full: FullViewParts, page: PageParts, place: Partial<CSSStyleDeclaration>) {
  const canvas = page.painting.querySelector("canvas");
  if (!canvas) return;
  const carrier = document.createElement("div");
  carrier.dataset.lent = "";
  // The page's painting fades at its edge. Here its other edge has to fade too.
  carrier.className = "absolute mask-y-from-70%";
  Object.assign(carrier.style, place);
  carrier.append(canvas);
  full.painting.prepend(carrier);
}

/** Gives the page its canvas back. Has to happen before the full view goes. */
export function returnCanvas(full: FullViewParts, page: PageParts) {
  const carrier = full.painting.querySelector("[data-lent]");
  const canvas = carrier?.querySelector("canvas");
  if (canvas) page.painting.append(canvas);
  carrier?.remove();
}
