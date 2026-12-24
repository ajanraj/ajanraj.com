import type { Place } from "./places";

/** Places are measured on a photo this wide. */
export const SPAN = 420;

/** A photo, and what the brush needs to know about it. */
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
  /** The way each part of the picture runs, and how clearly. */
  angle: Float32Array;
  grain: Float32Array;
  /** How much is going on around a point: small strokes there, broad ones elsewhere. */
  detail: Float32Array;
  skylineAt: (x: number) => number;
  cloudlineAt: (x: number) => number;
}

/** Lets the page respond between two pieces of heavy work. */
const breathe = () => new Promise((resolve) => setTimeout(resolve));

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
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("This browser cannot read the painting's photo.");
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, width, height).data;
  const scale = width / SPAN;
  const count = width * height;

  const light = new Float32Array(count);
  for (let i = 0; i < count; i++)
    light[i] = (pixels[4 * i] * 0.3 + pixels[4 * i + 1] * 0.59 + pixels[4 * i + 2] * 0.11) / 255;

  await breathe();
  // The structure tensor: averaged over a neighbourhood, gradients agree on which way things run.
  const across = new Float32Array(count);
  const twist = new Float32Array(count);
  const edges = new Float32Array(count);
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const dx = (light[i + 1] - light[i - 1]) * scale;
      const dy = (light[i + width] - light[i - width]) * scale;
      across[i] = dx * dx - dy * dy;
      twist[i] = 2 * dx * dy;
      edges[i] = Math.hypot(dx, dy);
    }
  await breathe();
  const reach = Math.round(4 * scale);
  const a = blur(across, width, height, reach);
  await breathe();
  const b = blur(twist, width, height, reach);
  await breathe();
  const angle = new Float32Array(count);
  const grain = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    angle[i] = Math.atan2(b[i], a[i]) / 2 + Math.PI / 2;
    grain[i] = Math.min(1, Math.hypot(a[i], b[i]) * 900);
  }

  await breathe();
  return {
    place,
    width,
    height,
    scale,
    pixels,
    sky: withoutTower(pixels, width, height, place.tower, scale),
    light,
    angle,
    grain,
    detail: blur(edges, width, height, reach),
    skylineAt: lineThrough(place.skyline),
    cloudlineAt: lineThrough(place.cloudline ?? place.skyline),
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
  for (let y = 0; y < height; y++)
    for (let x = left; x <= right; x++)
      for (let channel = 0; channel < 3; channel++) {
        const from = pixels[4 * (y * width + left - 2) + channel];
        const to = pixels[4 * (y * width + right + 2) + channel];
        sky[4 * (y * width + x) + channel] = from + ((to - from) * (x - left)) / (right - left);
      }
  return sky;
}

/** Heights along a line of points, looked up by x. */
function lineThrough(points: [number, number][]) {
  const heights = new Float32Array(SPAN + 1);
  let next = 1;
  for (let x = 0; x <= SPAN; x++) {
    while (next < points.length - 1 && points[next][0] < x) next++;
    const [x0, y0] = points[next - 1];
    const [x1, y1] = points[next];
    heights[x] = y0 + (y1 - y0) * Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
  }
  return (x: number) => heights[Math.min(SPAN, Math.max(0, Math.round(x)))];
}

/** A box blur, one direction after the other. */
function blur(values: Float32Array, width: number, height: number, reach: number) {
  const rows = new Float32Array(values.length);
  const result = new Float32Array(values.length);
  const area = (2 * reach + 1) ** 2;
  for (let y = 0; y < height; y++) {
    let sum = 0;
    for (let x = -reach; x < width; x++) {
      if (x + reach < width) sum += values[y * width + x + reach];
      if (x - reach - 1 >= 0) sum -= values[y * width + x - reach - 1];
      if (x >= 0) rows[y * width + x] = sum;
    }
  }
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let y = -reach; y < height; y++) {
      if (y + reach < height) sum += rows[(y + reach) * width + x];
      if (y - reach - 1 >= 0) sum -= rows[(y - reach - 1) * width + x];
      if (y >= 0) result[y * width + x] = sum / area;
    }
  }
  return result;
}
