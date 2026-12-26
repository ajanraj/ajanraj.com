export type Brush = CanvasRenderingContext2D;

export const TAU = Math.PI * 2;
export const clamp = (value: number, low: number, high: number) =>
  Math.max(low, Math.min(high, value));
export const between = (low: number, high: number) => low + Math.random() * (high - low);

/** The same numbers every time, for what should not look different after a resize. */
export function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export function find<T extends Element>(root: Element, selector: string, kind: new () => T): T {
  const element = root.querySelector(selector);
  if (!(element instanceof kind)) throw new Error(`The scene has no ${selector}`);
  return element;
}

function brushFor(canvas: HTMLCanvasElement): Brush {
  const brush = canvas.getContext("2d");
  if (!brush) throw new Error("This browser cannot draw the scene");
  return brush;
}

/** Sizes a canvas for the screen. Afterwards one unit is one CSS pixel. */
export function fit(canvas: HTMLCanvasElement, width: number, height: number): Brush {
  const density = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const brush = brushFor(canvas);
  brush.setTransform(density, 0, 0, density, 0, 0);
  brush.imageSmoothingQuality = "high";
  return brush;
}

/** A small canvas that is drawn once and stamped many times. */
export function stamp(width: number, height: number, draw: (brush: Brush) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const brush = brushFor(canvas);
  brush.imageSmoothingQuality = "high";
  draw(brush);
  return canvas;
}

export type Stops = [offset: number, color: string][];

export function gradient(
  brush: Brush,
  [x0, y0, x1, y1]: [number, number, number, number],
  stops: Stops,
) {
  const fill = brush.createLinearGradient(x0, y0, x1, y1);
  for (const [offset, color] of stops) fill.addColorStop(offset, color);
  return fill;
}

function softDot(rgb: string) {
  return stamp(64, 64, (brush) => {
    const fill = brush.createRadialGradient(32, 32, 0, 32, 32, 32);
    fill.addColorStop(0, `rgba(${rgb},1)`);
    fill.addColorStop(0.35, `rgba(${rgb},0.55)`);
    fill.addColorStop(1, `rgba(${rgb},0)`);
    brush.fillStyle = fill;
    brush.fillRect(0, 0, 64, 64);
  });
}

/** Soft dots of light, steam and fog. */
export const makeGlows = () => ({
  soft: softDot("236,242,252"),
  warm: softDot("255,206,120"),
  cool: softDot("176,206,255"),
  sun: softDot("255,226,150"),
  firefly: softDot("226,255,140"),
});

export function glow(
  brush: Brush,
  dot: HTMLCanvasElement,
  x: number,
  y: number,
  radius: number,
  alpha: number,
) {
  if (alpha <= 0 || radius <= 0) return;
  brush.globalAlpha = Math.min(1, alpha);
  brush.drawImage(dot, x - radius, y - radius, radius * 2, radius * 2);
  brush.globalAlpha = 1;
}

export function disc(brush: Brush, x: number, y: number, radius: number) {
  brush.beginPath();
  brush.arc(x, y, radius, 0, TAU);
  brush.fill();
}

export function line(brush: Brush, x0: number, y0: number, x1: number, y1: number) {
  brush.beginPath();
  brush.moveTo(x0, y0);
  brush.lineTo(x1, y1);
  brush.stroke();
}

/** `flap` goes from -1 to 1. */
export function drawBird(
  brush: Brush,
  x: number,
  y: number,
  size: number,
  flap: number,
  color: string,
) {
  brush.strokeStyle = color;
  brush.lineWidth = 1.1;
  brush.lineCap = "round";
  brush.beginPath();
  brush.moveTo(x - 5 * size, y - flap * 3 * size);
  brush.quadraticCurveTo(x - 2 * size, y - (1.5 + flap) * size, x, y);
  brush.quadraticCurveTo(x + 2 * size, y - (1.5 + flap) * size, x + 5 * size, y - flap * 3 * size);
  brush.stroke();
}
