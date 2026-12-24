import { useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Painting } from "./painting";
import { PLACES, type Place } from "./places";
import { SceneControls } from "./scene-controls";

/** The painting on its own, filling the window. */
export function FullView({ start, onClose }: { start: Place; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [place, setPlace] = useState(start);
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
      <div className="absolute inset-x-4 bottom-4 mx-auto flex w-fit items-center gap-4 rounded-2xl bg-background/85 py-2 pr-2 pl-4 shadow-lg sm:bottom-6">
        <SceneControls
          place={place.id}
          onPlaceChange={(id) => setPlace(PLACES.find((item) => item.id === id) ?? start)}
        />
        <button
          type="button"
          onClick={onClose}
          className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
          aria-label="Close the painting"
        >
          <X size={20} />
        </button>
      </div>
    </dialog>
  );
}
