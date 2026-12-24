import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from "lucide-react";
import { Skeleton } from "./ui/skeleton";
import { cn } from "@/lib/utils";
import type { Photo } from "@/lib/photography/types";

export function PhotoImage({
  photo,
  full = false,
  cover = false,
}: {
  photo: Photo;
  full?: boolean;
  cover?: boolean;
}) {
  const [status, setStatus] = useState<"loading" | "loaded" | "error">("loading");
  // If the full version fails, the smaller one is still worth showing.
  const [useFull, setUseFull] = useState(full);
  return (
    <div className={cn("photo-image", cover && "photo-image-cover")}>
      {full && status !== "error" ? (
        <FullPhotoPlaceholder photo={photo} loading={status === "loading"} />
      ) : (
        status === "loading" && <Skeleton className="absolute inset-0 rounded-none" />
      )}
      {status === "error" ? (
        <span className="photo-image-message" role="status">
          This photograph could not load.
        </span>
      ) : (
        <img
          alt={photo.alt}
          width={photo.width}
          height={photo.height}
          className={status === "loaded" ? "opacity-100" : "opacity-0"}
          loading={full ? "eager" : "lazy"}
          decoding="async"
          onLoad={() => setStatus("loaded")}
          onError={() => (useFull ? setUseFull(false) : setStatus("error"))}
          // Hotlink protection rejects other origins, including localhost, but allows no referrer.
          referrerPolicy="no-referrer"
          src={useFull ? photo.fullSize : photo.thumbnail}
        />
      )}
    </div>
  );
}

/**
 * Shows the smaller version, usually loaded already, until the full one covers it. Before that, a
 * block in the photo's shape. An SVG fits itself inside the screen the same way the photo does.
 */
function FullPhotoPlaceholder({ photo, loading }: { photo: Photo; loading: boolean }) {
  return (
    <div aria-hidden="true" className="absolute inset-0">
      {loading && (
        <svg
          className="absolute inset-0 size-full animate-pulse fill-white/10 motion-reduce:animate-none"
          viewBox={`0 0 ${photo.width ?? 3} ${photo.height ?? 4}`}
        >
          <rect width="100%" height="100%" />
        </svg>
      )}
      <img alt="" referrerPolicy="no-referrer" src={photo.thumbnail} />
    </div>
  );
}

const PHOTO_GUTTER = 16;

// Fill rows near 260px high; cap the last row instead of stretching a lone photo.
// Extreme ratios get a reserved frame, with the entire image contained inside it.
function photoRows(photos: Photo[], width: number) {
  const rows: { photo: Photo; width: number; height: number }[][] = [];
  let pending: Photo[] = [];
  let sum = 0;
  const ratio = (photo: Photo) =>
    Math.min(4, Math.max(1 / 3, photo.width && photo.height ? photo.width / photo.height : 4 / 3));
  const flush = (last: boolean) => {
    const height = Math.min(last ? 260 : 360, (width - (pending.length - 1) * PHOTO_GUTTER) / sum);
    rows.push(pending.map((photo) => ({ photo, width: ratio(photo) * height, height })));
    pending = [];
    sum = 0;
  };
  for (const photo of photos) {
    const nextHeight = (width - pending.length * PHOTO_GUTTER) / (sum + ratio(photo));
    const previousHeight = (width - (pending.length - 1) * PHOTO_GUTTER) / sum;
    if (
      pending.length &&
      nextHeight < 260 &&
      Math.abs(previousHeight - 260) < Math.abs(nextHeight - 260)
    )
      flush(false);
    pending.push(photo);
    sum += ratio(photo);
    if (sum * 260 + (pending.length - 1) * PHOTO_GUTTER >= width) flush(false);
  }
  if (pending.length) flush(true);
  return rows;
}

/** Opens photos in the full-screen viewer and returns focus to the button that opened it. */
function usePhotoViewer(photos: Photo[], name: string) {
  const [activeName, setActiveName] = useState<string | null>(null);
  const triggers = useRef(new Map<string, HTMLButtonElement>());
  const origin = useRef<string | null>(null);
  const restoreFocus = useCallback(() => {
    if (origin.current) triggers.current.get(origin.current)?.focus({ preventScroll: true });
  }, []);
  const activeIndex = photos.findIndex((photo) => photo.name === activeName);

  const triggerProps = (photo: Photo): ComponentProps<"button"> => ({
    type: "button",
    "aria-label": `Open ${photo.alt} in ${name}`,
    ref: (element) => {
      if (element) triggers.current.set(photo.name, element);
      return () => {
        triggers.current.delete(photo.name);
      };
    },
    onClick: () => {
      origin.current = photo.name;
      setActiveName(photo.name);
    },
  });
  const viewer = activeIndex >= 0 && (
    <PhotoViewer
      restoreFocus={restoreFocus}
      photos={photos}
      name={name}
      activeIndex={activeIndex}
      onClose={() => setActiveName(null)}
      onMove={(direction) =>
        setActiveName(photos[(activeIndex + direction + photos.length) % photos.length].name)
      }
    />
  );
  return { triggerProps, viewer };
}

/** Photos shown per trip on the index: one large lead and eight smaller tiles. */
export const PREVIEW_COUNT = 9;

/** The first few photos of a trip. The viewer still moves through all of them. */
export function PhotoPreview({ photos, name }: { photos: Photo[]; name: string }) {
  const { triggerProps, viewer } = usePhotoViewer(photos, name);
  return (
    <>
      <div
        className={cn("photo-preview", photos.length >= PREVIEW_COUNT && "photo-preview-featured")}
      >
        {photos.slice(0, PREVIEW_COUNT).map((photo) => (
          <button key={photo.name} className="photo-trigger photo-tile" {...triggerProps(photo)}>
            <PhotoImage photo={photo} cover />
          </button>
        ))}
      </div>
      {viewer}
    </>
  );
}

export function PhotoGallery({ photos, name }: { photos: Photo[]; name: string }) {
  const container = useRef<HTMLDivElement>(null);
  const { triggerProps, viewer } = usePhotoViewer(photos, name);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const rows =
    width >= 600
      ? photoRows(photos, width)
      : photos.map((photo) => [{ photo, width: 0, height: 0 }]);
  return (
    <>
      <div ref={container} className="photo-rows" style={{ gap: PHOTO_GUTTER }}>
        {photos.length === 0 && (
          <p className="py-12 text-muted-foreground">No photographs here yet.</p>
        )}
        {rows.map((row) => (
          <div className="photo-row" style={{ gap: PHOTO_GUTTER }} key={row[0].photo.name}>
            {row.map(({ photo, width: imageWidth, height }) => (
              <button
                key={photo.name}
                className="photo-trigger"
                style={{
                  width: imageWidth || "100%",
                  aspectRatio: height
                    ? `${imageWidth} / ${height}`
                    : `${photo.width || 4} / ${photo.height || 3}`,
                }}
                {...triggerProps(photo)}
              >
                <PhotoImage photo={photo} />
              </button>
            ))}
          </div>
        ))}
      </div>
      {viewer}
    </>
  );
}

/** How far a photo enlarges from fitting the screen. Small originals stop sooner, to stay sharp. */
const MAX_ZOOM = 4;
const MIN_ZOOM = 2;
const DOUBLE_TAP_MS = 300;
const DRAG_THRESHOLD = 4;
const PAN_STEP = 120;
const PAN_KEYS = new Map([
  ["ArrowLeft", { left: -PAN_STEP, top: 0 }],
  ["ArrowRight", { left: PAN_STEP, top: 0 }],
  ["ArrowUp", { left: 0, top: -PAN_STEP }],
  ["ArrowDown", { left: 0, top: PAN_STEP }],
]);

interface Zoom {
  width: number;
  height: number;
  /** The point to centre on, as fractions of the photo. */
  x: number;
  y: number;
}

/**
 * Enlarges the open photo inside a scrolling frame, so touch, trackpad and wheel panning are native.
 * Click or double-tap toggles it, and a mouse can drag. Moving to another photo resets it.
 */
function usePhotoZoom(photo: Photo) {
  const frame = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ name: string; zoom: Zoom } | null>(null);
  // Cleared on every move, so returning to a photo also starts it fitted.
  if (state && state.name !== photo.name) setState(null);
  const zoom = state?.name === photo.name ? state.zoom : null;
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const dragged = useRef(false);
  const pointerType = useRef("mouse");
  const lastTap = useRef(0);

  useLayoutEffect(() => {
    const element = frame.current;
    if (!element || !zoom) return;
    element.scrollLeft = zoom.x * zoom.width - element.clientWidth / 2;
    element.scrollTop = zoom.y * zoom.height - element.clientHeight / 2;
  }, [zoom]);
  // The enlarged size is measured from the screen, so a rotation or resize starts over.
  useEffect(() => {
    const reset = () => setState(null);
    window.addEventListener("resize", reset);
    return () => window.removeEventListener("resize", reset);
  }, []);

  const toggle = (point?: { clientX: number; clientY: number }) => {
    if (zoom) return setState(null);
    const element = frame.current;
    const image = element?.querySelector<HTMLImageElement>(".photo-image > img");
    if (!element || !image?.naturalWidth) return;
    const width = photo.width ?? image.naturalWidth;
    const height = photo.height ?? image.naturalHeight;
    const box = element.getBoundingClientRect();
    const fit = Math.min(box.width / width, box.height / height);
    const scale = fit * Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, 1 / fit));
    const fraction = (offset: number, fitted: number) =>
      Math.min(1, Math.max(0, 0.5 + offset / fitted));
    setState({
      name: photo.name,
      zoom: {
        width: width * scale,
        height: height * scale,
        x: point ? fraction(point.clientX - box.left - box.width / 2, width * fit) : 0.5,
        y: point ? fraction(point.clientY - box.top - box.height / 2, height * fit) : 0.5,
      },
    });
  };
  const pan = (key: string) => {
    const step = PAN_KEYS.get(key);
    if (!zoom || !step) return false;
    frame.current?.scrollBy(step);
    return true;
  };
  const frameProps: ComponentProps<"div"> = {
    ref: frame,
    onDragStart: (event) => event.preventDefault(),
    onPointerDown: (event) => {
      pointerType.current = event.pointerType;
      dragged.current = false;
      if (!zoom || event.pointerType !== "mouse" || event.button !== 0) return;
      const { scrollLeft: left, scrollTop: top } = event.currentTarget;
      drag.current = { x: event.clientX, y: event.clientY, left, top };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event) => {
      const start = drag.current;
      if (!start) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (Math.hypot(dx, dy) > DRAG_THRESHOLD) dragged.current = true;
      if (dragged.current)
        event.currentTarget.scrollTo({ left: start.left - dx, top: start.top - dy });
    },
    onPointerUp: () => {
      drag.current = null;
    },
    onPointerCancel: () => {
      drag.current = null;
    },
    onClick: (event) => {
      if (dragged.current) return;
      if (pointerType.current !== "mouse") {
        const isDoubleTap = event.timeStamp - lastTap.current < DOUBLE_TAP_MS;
        lastTap.current = isDoubleTap ? 0 : event.timeStamp;
        if (!isDoubleTap) return;
      }
      toggle(event);
    },
  };
  return { zoom, toggle, pan, frameProps };
}

function PhotoViewer({
  photos,
  name,
  activeIndex,
  onClose,
  onMove,
  restoreFocus,
}: {
  photos: Photo[];
  name: string;
  activeIndex: number;
  onClose: () => void;
  restoreFocus: () => void;
  onMove: (direction: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const scroll = { x: window.scrollX, y: window.scrollY };
    const previous = document.body.style.overflow;
    element.showModal();
    // Opening focuses the first control, which is Zoom.
    closeButton.current?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      element.close();
      document.body.style.overflow = previous;
      restoreFocus();
      window.scrollTo({ left: scroll.x, top: scroll.y, behavior: "instant" });
    };
  }, [restoreFocus]);
  const active = photos[activeIndex];
  const { zoom, toggle, pan, frameProps } = usePhotoZoom(active);
  return (
    <dialog
      ref={dialog}
      className="photo-viewer"
      aria-label={`${name} photo viewer`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Tab") {
          const controls = event.currentTarget.querySelectorAll<HTMLButtonElement>("button");
          const first = controls.item(0);
          const last = controls.item(controls.length - 1);
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }
        if (pan(event.key)) {
          event.preventDefault();
          return;
        }
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          if (photos.length > 1) onMove(event.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      <header className="flex items-center justify-between gap-4">
        <p className="page-heading text-2xl truncate">{name}</p>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            className="viewer-control"
            onClick={() => toggle()}
            aria-label={zoom ? "Zoom out" : "Zoom in"}
          >
            {zoom ? <ZoomOut size={20} /> : <ZoomIn size={20} />}
          </button>
          <button
            type="button"
            className="viewer-control"
            onClick={onClose}
            aria-label="Close photo viewer"
            ref={closeButton}
          >
            <X size={20} />
            <span>Close</span>
          </button>
        </div>
      </header>
      <div
        {...frameProps}
        className={cn("photo-viewer-image", zoom && "photo-viewer-zoomed")}
        onTouchStart={(event) => {
          touch.current =
            event.touches.length === 1 && !zoom
              ? { x: event.touches[0].clientX, y: event.touches[0].clientY }
              : null;
        }}
        onTouchCancel={() => {
          touch.current = null;
        }}
        onTouchEnd={(event) => {
          const start = touch.current;
          touch.current = null;
          if (!start || photos.length < 2 || event.touches.length) return;
          const end = event.changedTouches.item(0);
          if (!end) return;
          const dx = end.clientX - start.x;
          const dy = end.clientY - start.y;
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) onMove(dx < 0 ? 1 : -1);
        }}
      >
        <div
          className="photo-viewer-frame"
          style={zoom ? { width: zoom.width, height: zoom.height } : undefined}
        >
          <PhotoImage photo={active} full key={active.name} />
          {/* Covers the smaller version once it arrives. If it fails, that version stays. */}
          {zoom && <img alt="" referrerPolicy="no-referrer" src={active.zoom} />}
        </div>
      </div>
      <footer className="flex items-center justify-between gap-3">
        {photos.length > 1 && (
          <button
            className="viewer-control"
            type="button"
            onClick={() => onMove(-1)}
            aria-label="Previous photo"
          >
            <ChevronLeft size={20} />
          </button>
        )}
        <div className="min-w-0 flex-1 text-center text-sm" aria-live="polite" aria-atomic="true">
          <p>
            {name} · {activeIndex + 1} / {photos.length}
          </p>
          <p className="mt-1 break-words text-white/60">Camera: {active.camera}</p>
        </div>
        {photos.length > 1 && (
          <button
            className="viewer-control"
            type="button"
            onClick={() => onMove(1)}
            aria-label="Next photo"
          >
            <ChevronRight size={20} />
          </button>
        )}
      </footer>
    </dialog>
  );
}
