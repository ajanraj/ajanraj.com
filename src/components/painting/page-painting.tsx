import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { Maximize2, Minimize2 } from "lucide-react";
import { useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { Painting } from "./painting";
import { placeForPage, type Place } from "./places";
import { barButtonClass, SceneControls } from "./scene-controls";

/** The place this page is painted with, until the visitor picks another or moves to another page. */
export function usePagePlace() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const [picked, setPicked] = useState<{ pathname: string; place: Place } | null>(null);
  if (picked && picked.pathname !== pathname) setPicked(null);
  const place = picked?.pathname === pathname ? picked.place : placeForPage(pathname);
  return { place, setPlace: (next: Place) => setPicked({ pathname, place: next }) };
}

/** Whether the painting fills the window. It is in the address, so the back button closes it. */
export const useFullViewOpen = () =>
  useLocation({ select: ({ search }) => search.view === "painting" });

/** The iOS drawer curve: quick to respond, slow to settle. */
const DRAWER = "cubic-bezier(0.32, 0.72, 0, 1)";
const OPEN_MS = 500;
const CLOSE_MS = 400;
const HORIZON = 0.56;

/**
 * The painting every page ends with, and the bar that changes it or opens it full screen. Full
 * screen is the same painting with nothing covering it, so it slides open like a drawer.
 */
export function PagePainting({
  place,
  onPlaceChange,
}: {
  place: Place;
  onPlaceChange: (place: Place) => void;
}) {
  const open = useFullViewOpen();
  const { toggle, close } = useFullViewNavigation(open);
  const root = useRef<HTMLDivElement>(null);
  const shown = useDrawer(root, open);
  const seen = useSeenPart(root, shown, place);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, close]);

  // Opened with the button, focus is in here already. Opened from a link, it is still on the page.
  useEffect(() => {
    if (open && !root.current?.contains(document.activeElement))
      root.current?.focus({ preventScroll: true });
  }, [open]);

  const measures: CSSProperties & Record<`--${string}`, number> = {
    "--photo-height": place.height,
    "--photo-subject": place.focus ?? place.horizon,
    "--horizon": HORIZON,
  };
  const Icon = open ? Minimize2 : Maximize2;
  return (
    <div
      ref={root}
      tabIndex={-1}
      className="foot-painting outline-none"
      style={measures}
      data-shown={shown || undefined}
      {...(open && {
        role: "dialog",
        "aria-modal": true,
        "aria-label": `Painting of ${place.name}`,
      })}
    >
      <div className="foot-painting-window">
        <div className="foot-painting-edge">
          <Painting
            place={place}
            horizon={HORIZON}
            strip={false}
            seen={seen}
            className="foot-painting-canvas"
          />
        </div>
      </div>
      {/* The left padding is as wide as the scrollbar, which centers this on the navigation bar. */}
      <div className="foot-painting-bar pointer-events-none flex justify-center pl-[calc(100vw-100%)]">
        <SceneControls place={place} onPlaceChange={onPlaceChange}>
          <button
            type="button"
            onClick={toggle}
            className={barButtonClass}
            aria-label={open ? "Leave full screen" : "View full screen"}
          >
            <Icon aria-hidden="true" className="size-3.5" />
          </button>
        </SceneControls>
      </div>
    </div>
  );
}

/** Opens and closes the full view through the address. */
function useFullViewNavigation(open: boolean) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const navigate = useNavigate();
  const router = useRouter();
  // Going back leaves no extra step in the history, but only works if the page came first.
  const openedHere = useRef(false);
  const show = (view: "painting" | undefined) =>
    void navigate({
      // Not ".", which means Home on a page that does not exist.
      to: pathname,
      search: (previous) => ({ ...previous, view }),
      hash: true,
      hashScrollIntoView: false,
      resetScroll: false,
      replace: view === undefined,
    });
  // The address changes a moment after asking. Asking twice would go back another page.
  const closing = useRef(false);
  useEffect(() => {
    closing.current = false;
  }, [open]);
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    if (openedHere.current) router.history.back();
    else show(undefined);
  };
  const toggle = () => {
    if (open) return close();
    openedHere.current = true;
    show("painting");
  };
  return { toggle, close };
}

/**
 * Slides the painting between its place on the page and the whole window. Returns whether it is off
 * the page, which it still is while it closes.
 */
function useDrawer(root: RefObject<HTMLDivElement | null>, open: boolean) {
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  const still = useReducedMotion();
  const wasOpen = useRef(open);
  const moving = useRef<Animation[]>([]);

  useLayoutEffect(() => {
    const [view, edge, canvas, bar] = ["window", "edge", "canvas", "bar"].map((part) =>
      root.current?.querySelector(`.foot-painting-${part}`),
    );
    if (wasOpen.current === open || !root.current || !view || !edge || !canvas || !bar) return;
    wasOpen.current = open;

    if (moving.current.length > 0) {
      // Changed their mind halfway.
      for (const animation of moving.current) animation.reverse();
    } else {
      // From where each part is on the page to where the stylesheet puts it in the window.
      const { top, bottom } = root.current.getBoundingClientRect();
      const slide = (part: Element, y: number): [Element, Keyframe, Keyframe] => [
        part,
        { transform: `translateY(${y}px)` },
        { transform: getComputedStyle(part).transform },
      ];
      const parts = [slide(edge, top), slide(canvas, 0), slide(bar, bottom - view.clientHeight)];
      moving.current = parts.map(([part, onPage, inWindow]) =>
        part.animate(open ? [onPage, inWindow] : [inWindow, onPage], {
          // Fading would blank the painting that is already on the page, so it is there at once.
          duration: still ? 0 : open ? OPEN_MS : CLOSE_MS,
          easing: DRAWER,
          fill: "both",
        }),
      );
    }
    moving.current[0].onfinish = () => {
      // In one go, or the painting would be in neither place for a frame.
      if (!open) flushSync(() => setShown(false));
      for (const animation of moving.current) animation.cancel();
      moving.current = [];
    };
  }, [root, open, still]);

  useEffect(() => {
    if (!shown) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [shown]);
  return shown;
}

/** The part of the painting the page shows, once it lies still. All of it while it is off the page. */
function useSeenPart(root: RefObject<HTMLDivElement | null>, shown: boolean, place: Place) {
  const [seen, setSeen] = useState<readonly [number, number]>();
  useEffect(() => {
    const canvas = root.current?.querySelector(".foot-painting-canvas");
    if (shown || !root.current || !canvas) return;
    const page = root.current;
    let timer: ReturnType<typeof setTimeout>;
    const measure = () => {
      const { top, bottom } = page.getBoundingClientRect();
      const whole = canvas.getBoundingClientRect();
      setSeen([(top - whole.top) / whole.height, (bottom - whole.top) / whole.height]);
    };
    const sizes = new ResizeObserver(() => {
      clearTimeout(timer);
      // Another place slides into view first.
      timer = setTimeout(measure, 1000);
    });
    sizes.observe(canvas);
    return () => {
      clearTimeout(timer);
      sizes.disconnect();
    };
  }, [root, shown, place]);
  return shown ? undefined : seen;
}
