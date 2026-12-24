import { useCallback, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { Maximize2 } from "lucide-react";
import { useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import { FullView } from "./full-view";
import { PAGE_FRAMING } from "./grow";
import { Painting } from "./painting";
import { placeForPage, type Place } from "./places";
import { barButtonClass, SceneControls } from "./scene-controls";
import { useSceneSettings } from "./scene-settings";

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

/** The painting every page ends with, and the bar that changes it or opens it full screen. */
export function PagePainting({
  place,
  onPlaceChange,
}: {
  place: Place;
  onPlaceChange: (place: Place) => void;
}) {
  const open = useFullViewOpen();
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
  const root = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const getPage = useCallback(() => {
    const painting = root.current?.firstElementChild;
    if (!(painting instanceof HTMLElement) || !bar.current) return null;
    return { painting, bar: bar.current };
  }, []);
  const { version, seen } = usePagePainting(place, open);
  return (
    <div ref={root} className="relative">
      <Painting
        key={version}
        place={place}
        {...PAGE_FRAMING}
        paused={open}
        className="h-[300px] mask-t-from-50% md:h-[450px]"
      />
      {/* Just above the navigation bar once the page is scrolled to its end. The left padding is as
        wide as the scrollbar, which keeps both centered on the same line. */}
      <div
        ref={bar}
        className="pointer-events-none absolute inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-30 flex justify-center pl-[calc(100vw-100%)]"
      >
        <SceneControls place={place} onPlaceChange={onPlaceChange}>
          <button
            type="button"
            onClick={() => {
              openedHere.current = true;
              show("painting");
            }}
            className={barButtonClass}
            aria-label="View full screen"
          >
            <Maximize2 aria-hidden="true" className="size-3.5" />
          </button>
        </SceneControls>
      </div>
      <AnimatePresence>
        {open && (
          <FullView
            place={place}
            grows={seen}
            getPage={getPage}
            onPlaceChange={onPlaceChange}
            onClose={() => {
              if (openedHere.current) router.history.back();
              else show(undefined);
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Follows the page's painting behind the full view. `seen` is whether it has ever been on show.
 * `version` changes when the full view closes on another scene than it opened with: the page's
 * painting then starts on bare canvas, instead of showing the old place before painting over it.
 */
function usePagePainting(place: Place, open: boolean) {
  const { light, weather } = useSceneSettings();
  const scene = `${place.id} ${light} ${weather}`;
  const [page, setPage] = useState({ scene, open, version: 0, seen: !open });
  if (page.open !== open || (!open && page.scene !== scene)) {
    const closedChanged = page.open && page.scene !== scene;
    setPage({
      open,
      scene: open ? page.scene : scene,
      version: closedChanged ? page.version + 1 : page.version,
      seen: true,
    });
  }
  return page;
}
