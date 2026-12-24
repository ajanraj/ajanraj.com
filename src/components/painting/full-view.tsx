import { useLayoutEffect, useRef, useState } from "react";
import { usePresence } from "framer-motion";
import { Minimize2 } from "lucide-react";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { FULL_FRAMING, growFromPage, returnCanvas, shrinkToPage, type PageParts } from "./grow";
import { Painting } from "./painting";
import type { Place } from "./places";
import { barButtonClass, SceneControls } from "./scene-controls";

/**
 * A page's painting on its own, filling the window. It grows out of the painting on the page and
 * shrinks back into it, for which it has to be inside an AnimatePresence.
 */
export function FullView({
  place,
  grows,
  getPage,
  onPlaceChange,
  onClose,
}: {
  place: Place;
  /** Off when the visitor came straight here from a link, and there is nothing to grow from. */
  grows: boolean;
  getPage: () => PageParts | null;
  onPlaceChange: (place: Place) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const ground = useRef<HTMLDivElement>(null);
  const painting = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [present, remove] = usePresence();
  const still = useReducedMotion();

  // Before the page is painted and before it is torn down: the painting needs the size of an open
  // dialog, and only a dialog closed while still in the page hands focus back.
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const previous = document.body.style.overflow;
    element.showModal();
    // Otherwise it opens with the first setting outlined over the painting.
    element.focus();
    document.body.style.overflow = "hidden";
    return () => {
      element.close();
      document.body.style.overflow = previous;
    };
  }, []);

  // The brush waits until the picture has grown. Before that, it would paint in a moving corner.
  const [grown, setGrown] = useState(!grows || still);
  const moving = useRef<Animation[]>([]);
  const wasPresent = useRef<boolean | null>(null);
  useLayoutEffect(() => {
    if (wasPresent.current === present) return;
    const first = wasPresent.current === null;
    wasPresent.current = present;
    const page = getPage();
    const full = dialog.current &&
      ground.current &&
      painting.current &&
      bar.current && {
        dialog: dialog.current,
        ground: ground.current,
        painting: painting.current,
        bar: bar.current,
      };
    if ((first && grown) || !page || !full) return;
    // A second Escape while it shrinks makes Chrome close the dialog itself.
    if (present && !dialog.current?.open) dialog.current?.showModal();
    if (moving.current.length > 0) {
      // Closed before it was fully open, or the other way round.
      for (const animation of moving.current) animation.reverse();
    } else {
      moving.current = present
        ? growFromPage(full, page, place)
        : shrinkToPage(full, page, place, still);
    }
    moving.current[0].onfinish = () => {
      if (!present) {
        returnCanvas(full, page);
        return remove?.();
      }
      for (const animation of moving.current) animation.cancel();
      moving.current = [];
      setGrown(true);
    };
  }, [present, remove, still, grown, place, getPage]);

  // Closing goes back in the history, so asking again while it shrinks would leave the page.
  const close = () => {
    if (present) onClose();
  };
  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      aria-label={`Painting of ${place.name}`}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-transparent text-foreground outline-none backdrop:bg-transparent"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div ref={ground} className="absolute inset-0 bg-background" />
      <div ref={painting} className="absolute inset-0 origin-top-left">
        <Painting place={place} {...FULL_FRAMING} paused={!present || !grown} className="h-full" />
      </div>
      <div
        ref={bar}
        className="absolute inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] flex justify-center"
      >
        <SceneControls place={place} onPlaceChange={onPlaceChange}>
          <button
            type="button"
            onClick={close}
            className={barButtonClass}
            aria-label="Leave full screen"
          >
            <Minimize2 aria-hidden="true" className="size-3.5" />
          </button>
        </SceneControls>
      </div>
    </dialog>
  );
}
