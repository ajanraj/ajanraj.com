import { useEffect, useRef } from "react";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { SceneRunner, type CreateEngine, type SceneProps } from "./scene";

/** Brings a scene to life. Returns the ref for the element that holds its parts. */
export function useScene(create: CreateEngine, { active, light, weather, paused }: SceneProps) {
  const root = useRef<HTMLDivElement>(null);
  const runner = useRef<SceneRunner>(null);
  const still = useReducedMotion();
  useEffect(() => {
    try {
      if (!root.current?.querySelector("canvas")?.getContext("2d")) return;
      runner.current = new SceneRunner(root.current, create, still);
    } catch {
      // Without a canvas the names still have their picture behind them.
      return;
    }
    return () => {
      runner.current?.dispose();
      runner.current = null;
    };
  }, [create, still]);
  // Also after a new runner, which knows nothing yet.
  useEffect(() => {
    runner.current?.update({ active, light, weather, paused });
  }, [create, still, active, light, weather, paused]);
  return root;
}
