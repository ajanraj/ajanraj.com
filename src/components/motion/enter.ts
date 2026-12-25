import type { CSSProperties } from "react";

type EnterMotionConfig = {
  /** How far below its place the element starts, in pixels. */
  y?: number;
  /** In seconds, like `delay`. */
  duration?: number;
  delay?: number;
};

type EnterMotion = {
  "data-enter": true;
  style: CSSProperties & Record<"--enter-y", string>;
};

/**
 * Props that fade an element in as it slides up into place. The animation is in `styles.css`, so
 * text from the server shows up without waiting for JavaScript. Visitors who prefer reduced motion
 * see it at once.
 */
export function enterMotion({
  y = 10,
  duration = 0.28,
  delay = 0,
}: EnterMotionConfig = {}): EnterMotion {
  return {
    "data-enter": true,
    style: {
      "--enter-y": `${y}px`,
      animationDuration: `${duration}s`,
      animationDelay: `${delay}s`,
    },
  };
}
