import type { Place } from "./places";

/** Places are measured on a photo this wide. */
export const SPAN = 420;

/** A photo and the luminance/orientation/detail maps the brush samples from. */
export interface Subject {
  place: Place;
  width: number;
  height: number;
  /** Photo pixels per unit of the 420-wide measurements. */
  scale: number;
  pixels: Uint8ClampedArray;
  /** The photo with any tower painted out, for the sky behind it. */
  sky: Uint8ClampedArray;
  light: Float32Array;
  /** Full-res packed structure-tensor map: byte0=detail*13, byte1=grain, hi16=angle in [0,pi]. */
  map: Uint32Array;
  skyline: Float32Array;
  cloudline: Float32Array;
  skylineAt: (x: number) => number;
  cloudlineAt: (x: number) => number;
}

const loading = new Map<string, Promise<Subject>>();

/** Loads, decodes, and analyzes a place photo once, caching the result for every painting. */
export function loadSubject(place: Place): Promise<Subject> {
  let subject = loading.get(place.id);
  if (!subject) {
    subject = readSubject(place);
    // A failed download should be tried again, not remembered.
    subject.catch(() => loading.delete(place.id));
    loading.set(place.id, subject);
  }
  return subject;
}

async function readSubject(place: Place): Promise<Subject> {
  const response = await fetch(`/paintings/${place.id}.webp`);
  if (!response.ok) throw new Error(`Failed to load painting photo: ${place.id}`);
  const bitmap = await createImageBitmap(await response.blob());
  try {
    return analyzeBitmap(bitmap, place);
  } finally {
    bitmap.close();
  }
}

/** Extracts pixel, sky, luminance, and full-resolution structure-tensor maps from a bitmap. */
export function analyzeBitmap(bitmap: ImageBitmap, place: Place): Subject {
  const { width, height } = bitmap;
  const pixels = readBitmapPixels(bitmap, width, height);
  const pixelsU32 = new Uint32Array(pixels.buffer, pixels.byteOffset, pixels.byteLength >>> 2);
  const scale = width / SPAN;
  const count = width * height;

  const light = new Float32Array(count);
  const inv255 = 1 / 255;
  for (let i = 0; i < count; i++) {
    const px = pixelsU32[i];
    light[i] = ((px & 255) * 0.3 + ((px >>> 8) & 255) * 0.59 + ((px >>> 16) & 255) * 0.11) * inv255;
  }

  // Full-resolution structure tensor: averaged over a neighbourhood, gradients agree on direction.
  const across = new Float32Array(count);
  const twist = new Float32Array(count);
  const edges = new Float32Array(count);
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const i = row + x;
      const dx = (light[i + 1] - light[i - 1]) * scale;
      const dy = (light[i + width] - light[i - width]) * scale;
      across[i] = dx * dx - dy * dy;
      twist[i] = 2 * dx * dy;
      edges[i] = Math.sqrt(dx * dx + dy * dy);
    }
  }

  const reach = Math.round(4 * scale);
  const scratch = new Float32Array(count);
  const a = new Float32Array(count);
  const b = new Float32Array(count);
  const detail = new Float32Array(count);
  blurInto(across, scratch, a, width, height, reach);
  blurInto(twist, scratch, b, width, height, reach);
  blurInto(edges, scratch, detail, width, height, reach);

  const map = new Uint32Array(count);
  const invPi = 65535 / Math.PI;
  for (let i = 0; i < count; i++) {
    const ai = a[i];
    const bi = b[i];
    const angle = Math.atan2(bi, ai) * 0.5 + Math.PI * 0.5;
    const grain = Math.min(1, Math.sqrt(ai * ai + bi * bi) * 900);
    const det = Math.min(1, detail[i] * 13);
    const detB = (det * 255 + 0.5) | 0;
    const grainB = (grain * 255 + 0.5) | 0;
    const angleU16 = Math.min(65535, Math.max(0, (angle * invPi + 0.5) | 0));
    map[i] = detB | (grainB << 8) | (angleU16 << 16);
  }

  const skyline = buildLine(place.skyline);
  const cloudline = place.cloudline ? buildLine(place.cloudline) : skyline;
  return {
    place,
    width,
    height,
    scale,
    pixels,
    sky: withoutTower(pixels, width, height, place.tower, scale),
    light: place.tower ? light : new Float32Array(0),
    map,
    skyline,
    cloudline,
    skylineAt: (x: number) => skyline[Math.min(SPAN, Math.max(0, Math.round(x)))],
    cloudlineAt: (x: number) => cloudline[Math.min(SPAN, Math.max(0, Math.round(x)))],
  };
}

function readBitmapPixels(bitmap: ImageBitmap, width: number, height: number): Uint8ClampedArray {
  if ("OffscreenCanvas" in globalThis) {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context) {
      context.drawImage(bitmap, 0, 0);
      return context.getImageData(0, 0, width, height).data;
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("This browser cannot read the painting's photo.");
  context.drawImage(bitmap, 0, 0);
  return context.getImageData(0, 0, width, height).data;
}

/** Fills the columns of a tower with the sky on either side of it. */
function withoutTower(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  tower: Place["tower"],
  scale: number,
) {
  if (!tower) return pixels;
  const sky = pixels.slice();
  const left = Math.round(tower[0] * scale);
  const right = Math.round(tower[1] * scale);
  const span = right - left;
  for (let y = 0; y < height; y++) {
    const base = y * width;
    const f = 4 * (base + left - 2);
    const t = 4 * (base + right + 2);
    const fr = pixels[f];
    const fg = pixels[f + 1];
    const fb = pixels[f + 2];
    const dr = pixels[t] - fr;
    const dg = pixels[t + 1] - fg;
    const db = pixels[t + 2] - fb;
    for (let x = left; x <= right; x++) {
      const k = (x - left) / span;
      const dst = 4 * (base + x);
      sky[dst] = fr + dr * k;
      sky[dst + 1] = fg + dg * k;
      sky[dst + 2] = fb + db * k;
    }
  }
  return sky;
}

/** Heights along a line of points, sampled at every integer x in [0, SPAN]. */
function buildLine(points: [number, number][]) {
  const heights = new Float32Array(SPAN + 1);
  let next = 1;
  for (let x = 0; x <= SPAN; x++) {
    while (next < points.length - 1 && points[next][0] < x) next++;
    const [x0, y0] = points[next - 1];
    const [x1, y1] = points[next];
    heights[x] = y0 + (y1 - y0) * Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
  }
  return heights;
}

/** Separable box blur writing into `result` via a reusable `rows` scratch buffer. */
function blurInto(
  values: Float32Array,
  rows: Float32Array,
  result: Float32Array,
  width: number,
  height: number,
  reach: number,
) {
  const invArea = 1 / (2 * reach + 1) ** 2;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let sum = 0;
    for (let x = -reach; x < width; x++) {
      if (x + reach < width) sum += values[row + x + reach];
      if (x - reach - 1 >= 0) sum -= values[row + x - reach - 1];
      if (x >= 0) rows[row + x] = sum;
    }
  }
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let y = -reach; y < height; y++) {
      if (y + reach < height) sum += rows[(y + reach) * width + x];
      if (y - reach - 1 >= 0) sum -= rows[(y - reach - 1) * width + x];
      if (y >= 0) result[y * width + x] = sum * invArea;
    }
  }
}
