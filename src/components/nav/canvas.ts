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
  dots.clear();
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const brush = brushFor(canvas);
  brush.setTransform(density, 0, 0, density, 0, 0);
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

const COLORS = {
  soft: "#ecf2fc",
  warm: "#ffce78",
  cool: "#b0ceff",
  sun: "#ffe296",
  firefly: "#e2ff8c",
};
type Glow = keyof typeof COLORS;
const dots = new Map<string, HTMLCanvasElement>();

/** Make only the lights this scene needs. The soft gradients need no expensive cubic resampling. */
function softDot(color: Glow, width = 64, height = 64) {
  const key = `${color} ${width} ${height}`;
  const ready = dots.get(key);
  if (ready) return ready;
  const rgb = COLORS[color];
  const dot = stamp(width, height, (brush) => {
    brush.scale(width / 64, height / 64);
    const fill = brush.createRadialGradient(32, 32, 0, 32, 32, 32);
    fill.addColorStop(0, rgb);
    fill.addColorStop(0.35, rgb + "8c");
    fill.addColorStop(1, rgb + "00");
    brush.fillStyle = fill;
    brush.fillRect(0, 0, 64, 64);
  });
  dots.set(key, dot);
  return dot;
}

export function glow(
  brush: Brush,
  color: Glow,
  x: number,
  y: number,
  radius: number,
  alpha: number,
) {
  if (alpha <= 0 || radius <= 0) return;
  brush.globalAlpha = Math.min(1, alpha);
  brush.drawImage(softDot(color), x - radius, y - radius, radius * 2, radius * 2);
  brush.globalAlpha = 1;
}

/** Broad, soft clouds drift without changing shape. Stamp them at screen size, pixel for pixel. */
export function cloud(
  brush: Brush,
  color: Glow,
  x: number,
  y: number,
  width: number,
  height: number,
  alpha: number,
  moving: boolean,
) {
  const scale = brush.getTransform().a;
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  // The first frame, still pictures and changing sizes only need the small dot.
  const dot = moving ? softDot(color, w, h) : softDot(color);
  brush.save();
  brush.resetTransform();
  brush.globalAlpha = alpha;
  brush.drawImage(dot, Math.round(x * scale - w / 2), Math.round(y * scale - h / 2), w, h);
  brush.restore();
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
