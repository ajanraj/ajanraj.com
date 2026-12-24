import { useLayoutEffect, useRef } from "react";
import { Minimize2 } from "lucide-react";
import { Painting } from "./painting";
import type { Place } from "./places";
import { barButtonClass, SceneControls } from "./scene-controls";

/** A page's painting on its own, filling the window. */
export function FullView({
  place,
  onPlaceChange,
  onClose,
}: {
  place: Place;
  onPlaceChange: (place: Place) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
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
  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      aria-label={`Painting of ${place.name}`}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-background text-foreground outline-none"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <Painting place={place} horizon={0.56} strip={false} className="h-full" />
      <div className="absolute inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] flex justify-center">
        <SceneControls place={place} onPlaceChange={onPlaceChange}>
          <button
            type="button"
            onClick={onClose}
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
