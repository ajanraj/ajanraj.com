import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { Painter, type Framing } from "./painter";
import { PLACES } from "./places";
import { lightAt, useSceneSettings } from "./scene-settings";
import { loadSubject } from "./subject";

/** Time given to a still picture per frame, so preparing it never blocks the page. */
const STILL_BUDGET_MS = 12;

/** One of my photos, being painted. Every painting on the page shows the same scene. */
export function Painting({ horizon, strip, className }: Framing & { className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const paintLayer = useRef<HTMLCanvasElement>(null);
  const airLayer = useRef<HTMLCanvasElement>(null);
  const painter = useRef<Painter | null>(null);
  const visible = useRef(false);
  const { place, light, weather } = useSceneSettings();
  const still = useReducedMotion();

  useEffect(() => {
    const element = box.current;
    const paint = paintLayer.current?.getContext("2d");
    const air = airLayer.current?.getContext("2d");
    if (!element || !paint || !air) return;
    const framing = { horizon, strip };
    const current = (painter.current ??= new Painter(paint, air, framing));
    const fit = () => current.resize(element.clientWidth, element.clientHeight, framing);
    fit();
    const sizes = new ResizeObserver(fit);
    sizes.observe(element);
    return () => sizes.disconnect();
  }, [horizon, strip]);

  useEffect(() => {
    const element = box.current;
    const current = painter.current;
    const chosen = PLACES.find((item) => item.id === place);
    if (!element || !current || !chosen) return;
    let cancelled = false;
    let frame = 0;
    const finishStill = () => {
      current.advance(STILL_BUDGET_MS);
      if (current.finished) element.style.opacity = "1";
      else frame = requestAnimationFrame(finishStill);
    };
    loadSubject(chosen)
      .then((subject) => {
        if (cancelled) return;
        current.show({
          subject,
          light: light === "now" ? lightAt(new Date().getHours()) : light,
          weather,
        });
        if (still) {
          element.style.opacity = "0";
          finishStill();
        } else if (visible.current) current.start();
      })
      // The page is complete without its painting.
      .catch(() => undefined);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [place, light, weather, still]);

  useEffect(() => {
    const element = box.current;
    const current = painter.current;
    if (!element || !current || still) return;
    element.style.opacity = "1";
    const observer = new IntersectionObserver(([entry]) => {
      visible.current = entry.isIntersecting;
      if (entry.isIntersecting) current.start();
      else current.stop();
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      current.stop();
    };
  }, [still]);

  return (
    <div ref={box} aria-hidden="true" className={cn("relative w-full overflow-hidden", className)}>
      <canvas ref={paintLayer} className="absolute inset-0 size-full" />
      <canvas ref={airLayer} className="absolute inset-0 size-full" />
    </div>
  );
}
