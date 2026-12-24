import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { Painter, type Framing } from "./painter";
import type { Place } from "./places";
import { lightAt, useSceneSettings } from "./scene-settings";
import { loadSubject } from "./subject";

/** Time given to a still picture at once, so preparing it never blocks the page. */
const STILL_BUDGET_MS = 6;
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

/** One of my photos, being painted. */
export function Painting({
  place,
  horizon,
  strip,
  paused = false,
  className,
}: Framing & { place: Place; paused?: boolean; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const paintLayer = useRef<HTMLCanvasElement>(null);
  const airLayer = useRef<HTMLCanvasElement>(null);
  const painter = useRef<Painter | null>(null);
  /** Carries on painting, if the picture is on screen. */
  const resume = useRef(() => {});
  const { light, weather } = useSceneSettings();
  const still = useReducedMotion();

  // Create and tear down the Painter once with the mounted canvases so WebGL contexts never leak.
  // The resize effect immediately syncs the real framing before any painting occurs.
  useEffect(() => {
    const paint = paintLayer.current;
    const air = airLayer.current;
    if (!paint || !air) return;
    const current = new Painter(paint, air, { horizon: 0.5, strip: false });
    painter.current = current;
    return () => {
      current.dispose();
      painter.current = null;
    };
  }, []);

  useEffect(() => {
    const element = box.current;
    const current = painter.current;
    if (!element || !current) return;
    const framing = { horizon, strip };
    const fit = () => {
      current.resize(element.clientWidth, element.clientHeight, framing);
      resume.current();
    };
    fit();
    const sizes = new ResizeObserver(fit);
    sizes.observe(element);
    return () => sizes.disconnect();
  }, [horizon, strip]);

  useEffect(() => {
    const element = box.current;
    const current = painter.current;
    if (!element || !current) return;
    let cancelled = false;
    pageReady()
      .then(() => loadSubject(place))
      .then((subject) => {
        if (cancelled) return;
        current.show({
          subject,
          light: light === "now" ? lightAt(new Date().getHours()) : light,
          weather,
        });
        // A still picture appears when it is done.
        element.style.opacity = still ? "0" : "1";
        resume.current();
      })
      // The page is complete without its painting.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [place, light, weather, still]);

  useEffect(() => {
    const element = box.current;
    const current = painter.current;
    if (!element || !current || paused) return;
    let visible = false;
    let waiting = false;
    const paintStill = () => {
      waiting = false;
      if (!visible) return;
      current.advance(STILL_BUDGET_MS);
      if (current.finished) {
        element.style.opacity = "1";
      } else {
        waiting = true;
        whenIdle(paintStill);
      }
    };
    resume.current = () => {
      if (!visible) return;
      if (!still) current.start();
      else if (!waiting) paintStill();
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) resume.current();
      else current.stop();
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      visible = false;
      resume.current = () => {};
      current.stop();
    };
  }, [still, paused]);

  return (
    <div ref={box} aria-hidden="true" className={cn("relative w-full overflow-hidden", className)}>
      <canvas ref={paintLayer} className="absolute inset-0 size-full" />
      <canvas ref={airLayer} className="absolute inset-0 size-full" />
    </div>
  );
}
