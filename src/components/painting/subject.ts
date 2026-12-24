import type { Place } from "./places";

/** Places are measured on a photo this wide. */
export const SPAN = 420;

/** CPU-side pixel and structure-tensor maps, built lazily only for the Canvas 2D fallback. */
export interface SubjectMaps {
  pixels: Uint8ClampedArray;
  /** The photo with any tower painted out, for the sky behind it. */
  sky: Uint8ClampedArray;
  light: Float32Array;
  /** The way each part of the picture runs, and how clearly. */
  angle: Float32Array;
  grain: Float32Array;
  /** How much is going on around a point: small strokes there, broad ones elsewhere. */
  detail: Float32Array;
}

/** A decoded photo and its horizon geometry; heavy CPU maps are built only when needed. */
export interface Subject {
  place: Place;
  image: HTMLImageElement;
  width: number;
  height: number;
  /** Photo pixels per unit of the 420-wide measurements. */
  scale: number;
  skyline: Float32Array;
  cloudline: Float32Array;
  skylineAt: (x: number) => number;
  cloudlineAt: (x: number) => number;
  /** Returns CPU pixel/tensor maps for the 2D fallback, computing and caching them once. */
  getMaps: () => SubjectMaps;
}

const loading = new Map<string, Promise<Subject>>();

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
  const image = new Image();
  image.src = `/paintings/${place.id}.webp`;
  await image.decode();
  const { naturalWidth: width, naturalHeight: height } = image;
  const scale = width / SPAN;
  const skyline = buildLine(place.skyline);
  const cloudline = place.cloudline ? buildLine(place.cloudline) : skyline;
  let cachedMaps: SubjectMaps | null = null;
  return {
    place,
    image,
    width,
    height,
    scale,
    skyline,
    cloudline,
    skylineAt: (x: number) => skyline[Math.min(SPAN, Math.max(0, Math.round(x)))],
    cloudlineAt: (x: number) => cloudline[Math.min(SPAN, Math.max(0, Math.round(x)))],
    getMaps: () => (cachedMaps ??= computeCpuMaps(image, place, width, height, scale)),
  };
}

/** Computes pixel, luminance, and structure-tensor maps on the CPU for the 2D fallback. */
function computeCpuMaps(
  image: HTMLImageElement,
  place: Place,
  width: number,
  height: number,
  scale: number,
): SubjectMaps {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("This browser cannot read the painting's photo.");
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, width, height).data;
  const count = width * height;

  const light = new Float32Array(count);
  for (let i = 0, p = 0; i < count; i++, p += 4) {
    light[i] = (pixels[p] * 0.3 + pixels[p + 1] * 0.59 + pixels[p + 2] * 0.11) / 255;
  }

  // The structure tensor: averaged over a neighbourhood, gradients agree on which way things run.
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

  const angle = across;
  const grain = twist;
  for (let i = 0; i < count; i++) {
    const ai = a[i];
    const bi = b[i];
    angle[i] = Math.atan2(bi, ai) / 2 + Math.PI / 2;
    grain[i] = Math.min(1, Math.sqrt(ai * ai + bi * bi) * 900);
  }

  return {
    pixels,
    sky: withoutTower(pixels, width, height, place.tower, scale),
    light,
    angle,
    grain,
    detail,
  };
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
    const fromIdx = 4 * (base + left - 2);
    const toIdx = 4 * (base + right + 2);
    const fr = pixels[fromIdx];
    const fg = pixels[fromIdx + 1];
    const fb = pixels[fromIdx + 2];
    const dr = pixels[toIdx] - fr;
    const dg = pixels[toIdx + 1] - fg;
    const db = pixels[toIdx + 2] - fb;
    for (let x = left; x <= right; x++) {
      const t = (x - left) / span;
      const dst = 4 * (base + x);
      sky[dst] = fr + dr * t;
      sky[dst + 1] = fg + dg * t;
      sky[dst + 2] = fb + db * t;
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

/** A separable box blur writing into `result` using a reusable `rows` scratch buffer. */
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
