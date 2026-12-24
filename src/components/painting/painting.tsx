import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { PaintingRunner } from "./drawer";
import type { Framing } from "./painter";
import type { Place } from "./places";
import { lightAt, useSceneSettings } from "./scene-settings";
import { loadSubject } from "./subject";
import type { WorkerInMessage, WorkerOutMessage } from "./worker";

/** The longest the painting waits for a slow page. */
const PATIENCE_MS = 3000;

/** Runs once the browser has nothing better to do. Safari has no way to ask, so there it waits. */
const whenIdle = (callback: () => void) => {
  if ("requestIdleCallback" in window) window.requestIdleCallback(callback, { timeout: 1000 });
  else setTimeout(callback, 50);
};

let ready: Promise<void> | null = null;
/** The page comes first: painting any earlier would hold up its text on a slow phone. */
const pageReady = () =>
  (ready ??= new Promise((resolve) => {
    const begin = () => whenIdle(resolve);
    if (document.readyState === "complete") return begin();
    window.addEventListener("load", begin, { once: true });
    setTimeout(begin, PATIENCE_MS);
  }));

// Single shared module worker across all mounted paintings on the page.
let sharedWorker: Worker | null = null;
let workerFailed = false;
let nextPaintingId = 1;
interface WorkerListener {
  onMessage: (msg: WorkerOutMessage) => void;
  /** The worker is gone, so the painting has to start again without it. */
  onWorkerFailed: () => void;
}
const workerListeners = new Map<number, WorkerListener>();

/**
 * Safari, and every browser on an iPhone, paints on the main thread. In WebKit 27.2 on Linux a canvas
 * handed to a worker stayed blank on screen although its pixels were there, and nothing in the page
 * can tell.
 */
const isWebKit = () => navigator.vendor.startsWith("Apple");

function canUseWorkerOffscreen(): boolean {
  return (
    !isWebKit() &&
    "Worker" in globalThis &&
    "OffscreenCanvas" in globalThis &&
    "transferControlToOffscreen" in HTMLCanvasElement.prototype
  );
}

function getSharedWorker(): Worker | null {
  if (workerFailed || !canUseWorkerOffscreen()) return null;
  if (!sharedWorker) {
    try {
      const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (event: MessageEvent<WorkerOutMessage>) => {
        workerListeners.get(event.data.id)?.onMessage(event.data);
      };
      // Its script may be missing, for example after a new version of the site went live.
      worker.onerror = () => {
        worker.terminate();
        workerFailed = true;
        sharedWorker = null;
        for (const listener of workerListeners.values()) listener.onWorkerFailed();
      };
      sharedWorker = worker;
    } catch {
      return null;
    }
  }
  return sharedWorker;
}

function sendWorker(message: WorkerInMessage, transfer?: Transferable[]) {
  const worker = getSharedWorker();
  if (!worker) return;
  if (transfer) worker.postMessage(message, transfer);
  else worker.postMessage(message);
}

function subscribeToTab(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}
const useTabHidden = () =>
  useSyncExternalStore(
    subscribeToTab,
    () => document.hidden,
    () => false,
  );

const WHOLE = [0, 1] as const;

/** One of my photos, being painted. */
export function Painting({
  place,
  horizon,
  strip,
  paused: covered = false,
  seen = WHOLE,
  className,
}: Framing & {
  place: Place;
  paused?: boolean;
  /** The part the page shows, from its top to its bottom as fractions of the height. */
  seen?: readonly [number, number];
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  // Defer attaching paused background paintings (e.g. behind an initial full-screen view) until unpaused.
  const [activated, setActivated] = useState(!covered);
  if (!covered && !activated) setActivated(true);
  // A settled painting runs on a timer, which browsers do not stop in a background tab.
  const paused = useTabHidden() || covered;
  // Incrementing `attempt` mounts a virgin <canvas> if WebGL2 fails after acquiring a context.
  const [attempt, setAttempt] = useState(0);
  const forceCpuRef = useRef(false);
  const idRef = useRef(0);
  const visibleRef = useRef(false);
  const pausedRef = useRef(paused);
  const startedRef = useRef(false);
  const requestRef = useRef(0);
  const localRef = useRef<PaintingRunner | null>(null);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  const { light, weather } = useSceneSettings();
  const still = useReducedMotion();

  // Create <canvas> imperatively so Strict Mode remounts and fallback retries always get a virgin canvas.
  useEffect(() => {
    if (!activated) return;
    const element = box.current;
    if (!element) return;
    if (!idRef.current) idRef.current = nextPaintingId++;
    const id = idRef.current;

    const canvas = document.createElement("canvas");
    canvas.className = "absolute inset-0 size-full";
    element.append(canvas);

    const framing: Framing = { horizon: 0.5, strip: false };
    const worker = getSharedWorker();
    const onReady = (backend: string) => {
      canvas.dataset.engine = backend;
    };
    const onFallback = () => {
      forceCpuRef.current = true;
      setAttempt((n) => n + 1);
    };
    const onFinished = (request: number) => {
      if (request === requestRef.current) element.style.opacity = "1";
    };

    if (worker) {
      workerListeners.set(id, {
        onMessage: (msg) => {
          if (msg.type === "ready") onReady(msg.backend);
          else if (msg.type === "fallback") onFallback();
          else if (msg.type === "finished") onFinished(msg.request);
        },
        onWorkerFailed: () => setAttempt((n) => n + 1),
      });
      const offscreen = canvas.transferControlToOffscreen();
      sendWorker(
        {
          type: "attach",
          id,
          canvas: offscreen,
          width: element.clientWidth,
          height: element.clientHeight,
          dpr: window.devicePixelRatio,
          framing,
          forceCpu: forceCpuRef.current,
        },
        [offscreen],
      );
      return () => {
        workerListeners.delete(id);
        sendWorker({ type: "dispose", id });
        canvas.remove();
      };
    }

    // On the main thread, for Safari and browsers without Worker + OffscreenCanvas.
    const runner = new PaintingRunner(
      canvas,
      element.clientWidth,
      element.clientHeight,
      window.devicePixelRatio,
      framing,
      forceCpuRef.current,
      { onReady, onFallback, onFinished },
    );
    localRef.current = runner;
    return () => {
      runner.dispose();
      localRef.current = null;
      canvas.remove();
    };
  }, [activated, attempt]);

  // Keep canvas sized to its container
  useEffect(() => {
    if (!activated) return;
    const element = box.current;
    if (!element) return;
    const framing = { horizon, strip };
    const fit = () => {
      const w = element.clientWidth;
      const h = element.clientHeight;
      if (!w || !h) return;
      if (getSharedWorker() && idRef.current) {
        sendWorker({
          type: "resize",
          id: idRef.current,
          width: w,
          height: h,
          dpr: window.devicePixelRatio,
          framing,
        });
      } else {
        localRef.current?.resize(w, h, window.devicePixelRatio, framing);
      }
    };
    fit();
    const sizes = new ResizeObserver(fit);
    sizes.observe(element);
    return () => sizes.disconnect();
  }, [activated, horizon, strip, attempt]);

  useEffect(() => {
    if (!activated) return;
    if (getSharedWorker() && idRef.current) sendWorker({ type: "see", id: idRef.current, seen });
    else if (localRef.current) localRef.current.engine.seen = seen;
  }, [activated, seen, attempt]);

  // Wait for pageReady(), then load and show the requested scene
  useEffect(() => {
    if (!activated) return;
    const element = box.current;
    if (!element) return;
    let cancelled = false;
    const resolvedLight = light === "now" ? lightAt(new Date().getHours()) : light;

    pageReady()
      .then(() => {
        if (cancelled) return;
        startedRef.current = true;
        const request = ++requestRef.current;
        element.style.opacity = still ? "0" : "1";
        if (getSharedWorker() && idRef.current) {
          sendWorker({
            type: "show",
            id: idRef.current,
            place,
            light: resolvedLight,
            weather,
            still,
            request,
          });
          if (visibleRef.current && !pausedRef.current) {
            sendWorker({ type: "start", id: idRef.current, still });
          }
          return;
        }
        return loadSubject(place).then((subject) => {
          if (cancelled || !localRef.current) return;
          localRef.current.show({ subject, light: resolvedLight, weather }, still, request);
          if (visibleRef.current && !pausedRef.current) localRef.current.start(still);
        });
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [activated, place, light, weather, still, attempt]);

  // Pause off screen, behind the full view and in a background tab
  useEffect(() => {
    if (!activated) return;
    const element = box.current;
    if (!element) return;
    const worker = getSharedWorker();

    if (paused) {
      if (worker && idRef.current) sendWorker({ type: "stop", id: idRef.current });
      localRef.current?.stop();
      return;
    }

    const observer = new IntersectionObserver(([entry]) => {
      visibleRef.current = entry.isIntersecting;
      if (entry.isIntersecting) {
        if (worker && idRef.current && startedRef.current) {
          sendWorker({ type: "start", id: idRef.current, still });
        } else if (!worker) {
          localRef.current?.start(still);
        }
      } else {
        if (worker && idRef.current) sendWorker({ type: "stop", id: idRef.current });
        localRef.current?.stop();
      }
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      visibleRef.current = false;
      if (worker && idRef.current) sendWorker({ type: "stop", id: idRef.current });
      localRef.current?.stop();
    };
  }, [activated, still, paused, attempt]);

  return (
    <div
      ref={box}
      aria-hidden="true"
      className={cn("relative w-full overflow-hidden", className)}
    />
  );
}
