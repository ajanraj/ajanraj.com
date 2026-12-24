import { useRef, useState } from "react";
import { Maximize2 } from "lucide-react";
import { useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import { FullView } from "./full-view";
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
  return (
    <div className="relative">
      <Painting
        place={place}
        horizon={0.4}
        strip={false}
        paused={open}
        className="h-[300px] mask-t-from-50% md:h-[450px]"
      />
      {/* Just above the navigation bar once the page is scrolled to its end. The left padding is as
        wide as the scrollbar, which keeps both centered on the same line. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-30 flex justify-center pl-[calc(100vw-100%)]">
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
      {open && (
        <FullView
          place={place}
          onPlaceChange={onPlaceChange}
          onClose={() => {
            if (openedHere.current) router.history.back();
            else show(undefined);
          }}
        />
      )}
    </div>
  );
}
