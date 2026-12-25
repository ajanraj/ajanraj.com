import { SPAN, type Subject } from "./subject";

/**
 * The single living-painting engine.
 *
 * Every visual decision lives here and nowhere else: sweep timing, brush stroke size/reach,
 * every bristle's offset/length/bow/width/shade/opacity, drifting clouds, water shimmer,
 * weather, light, sun/moon glow, rain, snow, stars, and birds (including their colours).
 *
 * Each frame emits flat typed-array geometric primitives handed to a thin drawer (`drawer.ts`)
 * that knows nothing about the look and simply fills the shapes it is given.
 */
export const LIGHTS = ["day", "golden", "night"] as const;
export const WEATHERS = ["clear", "mist", "rain", "snow"] as const;
export type Light = (typeof LIGHTS)[number];
export type Weather = (typeof WEATHERS)[number];

export interface Scene {
  subject: Subject;
  light: Light;
  weather: Weather;
}

/** How a canvas shows a scene. */
export interface Framing {
  /** How far down the canvas the horizon should sit, as a fraction. */
  horizon: number;
  /** A narrow strip has a finer brush and no birds, and squeezes more of the photo into its height. */
  strip: boolean;
}

/** Packed per-frame ephemeral air geometry (coordinates, radii, widths, colours, and alpha). */
export interface AirFrame {
  /** Rain capsules: (x0, y0, x1, y1, halfW, packedRGBA, 0, 0) — 8 floats each. */
  lines: Float32Array;
  linesU32: Uint32Array;
  lineCount: number;
  /** Snow, stars, sun/moon: (cx, cy, innerR, outerR, packedRGBA, 0, 0, 0) — 8 floats each. */
  discs: Float32Array;
  discsU32: Uint32Array;
  discCount: number;
  /** Bird wings: (x0, y0, x1, y1, x2, y2, halfW, packedRGBA) — 8 floats each. */
  curves: Float32Array;
  curvesU32: Uint32Array;
  curveCount: number;
}

/** 8 floats (32 bytes) per bristle: (startX, startY, fromX, toX, angle, bow, halfW, rgbaBits). */
export const BRISTLE_STRIDE = 8;
export const AIR_STRIDE = 8;

/** Once a picture is done it only needs to stay alive, so it is painted at half the frame rate. */
export const SETTLED_FRAME_MS = 32;

const LIGHT_DAY = 0;
const LIGHT_GOLDEN = 1;
const LIGHT_NIGHT = 2;
const WEATHER_CLEAR = 0;
const WEATHER_MIST = 1;
const WEATHER_RAIN = 2;
const WEATHER_SNOW = 3;
const GROUND_SKY = 0;
const GROUND_WATER = 1;
const GROUND_LAND = 2;

const SWEEP_SECONDS = 2.1;
const SETTLED_SECONDS = 6;
const STRIP_SPAN = 96;
const MOST_SQUEEZE = 2.2;
const TUNED_AREA = 728 * 455;
const MAX_LINES = 300;
const MAX_DISCS = 512;
const MAX_CURVES = 16;
// 0.028 * 13 * 255 = 92.82 -> byte threshold for sharpening strokes in packed `subject.map`.
const DETAIL_SHARP_BYTE = 93;
const ANGLE_FROM_U16 = Math.PI / 65535;

interface Star {
  x: number;
  y: number;
  r: number;
  freq: number;
  phase: number;
}

interface View extends Scene {
  lightCode: number;
  weatherCode: number;
  zoomX: number;
  zoomY: number;
  invZoomX: number;
  invZoomY: number;
  left: number;
  top: number;
  sunX: number;
  sunY: number;
  invSunSpread: number;
  waterHorizonY: number;
  skySpeed: number;
  pixelsU32: Uint32Array;
  skyU32: Uint32Array;
  stars: Star[];
}

interface Flake {
  x: number;
  y: number;
  near: number;
  phase: number;
}

interface Bird {
  x: number;
  y: number;
  speed: number;
  phase: number;
  size: number;
}

// Fast lookup tables for hot-loop trig, night luminance curve, and exponential glow falloff.
const SIN_LUT = new Float32Array(1024);
const TWO_PI = Math.PI * 2;
const HALF_PI = Math.PI * 0.5;
const SIN_SCALE = 1024 / TWO_PI;
for (let i = 0; i < 1024; i++) SIN_LUT[i] = Math.sin((i / 1024) * TWO_PI);
const fastSin = (angle: number) => SIN_LUT[(angle * SIN_SCALE) & 1023];

const MOONLIT_LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) MOONLIT_LUT[i] = (i / 255) ** 1.25;

const EXP_LUT_SIZE = 1024;
const EXP_LUT_MAX = 8;
const EXP_LUT_SCALE = EXP_LUT_SIZE / EXP_LUT_MAX;
const EXP_NEG_LUT = new Float32Array(EXP_LUT_SIZE + 1);
for (let i = 0; i <= EXP_LUT_SIZE; i++) EXP_NEG_LUT[i] = Math.exp(-i / EXP_LUT_SCALE);

function fastExpNeg(x: number): number {
  if (x <= 0) return 1;
  if (x >= EXP_LUT_MAX) return 0;
  const f = x * EXP_LUT_SCALE;
  const i = f | 0;
  const a = EXP_NEG_LUT[i];
  return a + (EXP_NEG_LUT[i + 1] - a) * (f - i);
}

const clamp = (value: number, low = 0, high = 1) =>
  value < low ? low : value > high ? high : value;
const mix = (from: number, to: number, amount: number) => from + (to - from) * amount;
const smooth = (from: number, to: number, value: number) => {
  const t = clamp((value - from) / (to - from));
  return t * t * (3 - 2 * t);
};
const hash = (x: number, y: number) => {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return value - Math.floor(value);
};

function hash2i(x: number, y: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) * (1 / 4294967296);
}

function noise(x: number, y: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const fx = x - i;
  const fy = y - j;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2i(i, j);
  const b = hash2i(i + 1, j);
  const c = hash2i(i, j + 1);
  const d = hash2i(i + 1, j + 1);
  const top = a + (b - a) * u;
  return top + (c + (d - c) * u - top) * v;
}

const packRgba = (r: number, g: number, b: number, a: number) =>
  (r | (g << 8) | (b << 16) | (a << 24)) >>> 0;

/** Backing-pixel ratio tuned for soft brush strokes. */
export function backingRatio(width: number, devicePixelRatio: number): number {
  return Math.min(width > 1000 ? 1.5 : 2, Math.max(1.25, devicePixelRatio));
}

export class LookEngine {
  /** Packed per-bristle output for the current step (8 floats / 32 bytes per bristle). */
  bristles: Float32Array;
  bristlesU32: Uint32Array;
  bristleCount = 0;

  readonly air: AirFrame;

  width = 0;
  height = 0;
  ratio = 1.25;
  /** The size of a stroke, by the size of the canvas. */
  unit = 1;
  /** How much of its usual work a frame does. Falls when the device cannot keep up. */
  effort = 1;

  /**
   * The part that can be seen, from its top to its bottom as fractions of the height. A finished
   * picture is kept alive only there.
   */
  seen: readonly [number, number] = [0, 1];

  private framing: Framing;
  private scene: Scene | null = null;
  private current: View | null = null;
  private previous: View | null = null;
  private time = 0;
  private startedAt = 0;
  /** How far across there has ever been paint, as a fraction of the width. */
  private painted = 0;
  private readonly rain: Flake[] = [];
  private readonly snow: Flake[] = [];
  private birds: Bird[] = [];
  // Stored in an Int32Array so 32-bit xorshift state never boxes into a V8 HeapNumber.
  private readonly rngBuf = new Int32Array(1);

  private lookR = 0;
  private lookG = 0;
  private lookB = 0;
  private lookGround = GROUND_LAND;
  private lookU = 0;
  private lookDepth = 0;
  private lookSkyEnds = 0;

  constructor(framing: Framing, seed?: number) {
    this.framing = framing;
    this.rngBuf[0] = (seed ?? (Math.random() * 0x7fffffff) | 0) | 1;

    const bBuf = new ArrayBuffer(8192 * BRISTLE_STRIDE * 4);
    this.bristles = new Float32Array(bBuf);
    this.bristlesU32 = new Uint32Array(bBuf);

    const lineBuf = new ArrayBuffer(MAX_LINES * AIR_STRIDE * 4);
    const discBuf = new ArrayBuffer(MAX_DISCS * AIR_STRIDE * 4);
    const curveBuf = new ArrayBuffer(MAX_CURVES * AIR_STRIDE * 4);
    this.air = {
      lines: new Float32Array(lineBuf),
      linesU32: new Uint32Array(lineBuf),
      lineCount: 0,
      discs: new Float32Array(discBuf),
      discsU32: new Uint32Array(discBuf),
      discCount: 0,
      curves: new Float32Array(curveBuf),
      curvesU32: new Uint32Array(curveBuf),
      curveCount: 0,
    };
  }

  private nextRand(): number {
    let x = this.rngBuf[0];
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngBuf[0] = x;
    return (x >>> 0) * (1 / 4294967296);
  }

  resize(width: number, height: number, devicePixelRatio: number, framing: Framing): boolean {
    const sameBrush = framing.strip === this.framing.strip;
    this.framing = framing;
    const ratio = backingRatio(width, devicePixelRatio);
    if (sameBrush && width === this.width && height === this.height && ratio === this.ratio)
      return false;
    this.width = width;
    this.height = height;
    this.ratio = ratio;
    this.unit = framing.strip ? 0.8 : clamp(Math.sqrt(width * height) / 620, 0.72, 1.6);
    if (this.scene) this.show(this.scene);
    return true;
  }

  show(scene: Scene) {
    this.scene = scene;
    if (!this.width || !this.height) return;
    const { subject } = scene;
    const { place } = subject;
    const zoomX = Math.max(this.width / SPAN, this.height / place.height);
    const squeeze = this.framing.strip
      ? clamp((zoomX * STRIP_SPAN) / this.height, 1, MOST_SQUEEZE)
      : 1;
    const zoomY = zoomX / squeeze;
    const left = (SPAN - this.width / zoomX) / 2;
    const top = clamp(
      (place.focus ?? place.horizon) - (this.framing.horizon * this.height) / zoomY,
      0,
      place.height - this.height / zoomY,
    );
    const sunX = this.width * place.sun;
    const skyEnds = (subject.skylineAt(left + sunX / zoomX) - top) * zoomY;
    const sunY =
      scene.light === "golden"
        ? skyEnds - (this.framing.strip ? 14 : 34) * this.unit
        : Math.max(skyEnds * 0.34, 26);
    const lightCode =
      scene.light === "day" ? LIGHT_DAY : scene.light === "golden" ? LIGHT_GOLDEN : LIGHT_NIGHT;
    const weatherCode =
      scene.weather === "clear"
        ? WEATHER_CLEAR
        : scene.weather === "mist"
          ? WEATHER_MIST
          : scene.weather === "rain"
            ? WEATHER_RAIN
            : WEATHER_SNOW;
    const pixelsU32 = new Uint32Array(
      subject.pixels.buffer,
      subject.pixels.byteOffset,
      subject.pixels.byteLength >>> 2,
    );
    const skyU32 =
      subject.sky === subject.pixels
        ? pixelsU32
        : new Uint32Array(subject.sky.buffer, subject.sky.byteOffset, subject.sky.byteLength >>> 2);
    const sunSpread = Math.min(this.width, 900) * (lightCode === LIGHT_NIGHT ? 0.07 : 0.16);
    const stars: Star[] = [];
    if (weatherCode === WEATHER_CLEAR && lightCode === LIGHT_NIGHT) {
      const minSunDist = 34 * this.unit;
      for (let star = 0; star < 90; star++) {
        const x = hash(star, 3) * this.width;
        const y = hash(star, 7) * this.height * 0.6;
        const skyY = (subject.skylineAt(left + x / zoomX) - top) * zoomY;
        const dx = x - sunX;
        const dy = y - sunY;
        if (y > skyY - 24 || Math.sqrt(dx * dx + dy * dy) < minSunDist) continue;
        stars.push({
          x,
          y,
          r: (0.5 + hash(star, 9) * 0.9) * this.unit,
          freq: 0.6 + hash(star, 1),
          phase: star,
        });
      }
    }

    this.previous = this.current;
    this.current = {
      ...scene,
      lightCode,
      weatherCode,
      zoomX,
      zoomY,
      invZoomX: 1 / zoomX,
      invZoomY: 1 / zoomY,
      left,
      top,
      sunX,
      sunY,
      invSunSpread: 1 / Math.max(1e-5, sunSpread),
      waterHorizonY: (place.horizon - top) * zoomY,
      skySpeed: weatherCode === WEATHER_RAIN ? 5.5 : 2.6,
      pixelsU32,
      skyU32,
      stars,
    };
    this.startedAt = this.time;
  }

  /** Resets coverage after a lost WebGL context so the active scene sweeps cleanly back in. */
  resetAfterRestore() {
    this.painted = 0;
    this.previous = null;
    if (this.scene) this.show(this.scene);
  }

  /** True as well while there is nothing to paint. */
  get finished(): boolean {
    return !this.current || this.time - this.startedAt > SETTLED_SECONDS;
  }

  /** Adjusts work scale when frames run late so slow devices stay responsive. */
  updateEffort(elapsed: number) {
    // 30 frames a second is not late: phones saving power never go faster.
    const late = elapsed > SETTLED_FRAME_MS + 12;
    this.effort = clamp(this.effort * (late ? 0.75 : 1.05), 0.12);
  }

  /** Where the brush is, and up to where it has covered what was there before. */
  get sweep() {
    const progress = ((this.time - this.startedAt) / SWEEP_SECONDS) * 1.15;
    const front = progress * this.width;
    return {
      progress,
      front,
      covered: progress > 1.27 ? 2 * this.width : front - this.width * 0.16,
    };
  }

  private presence(view: View, x: number): number {
    const { front, covered } = this.sweep;
    const edge = this.width * 0.1;
    if (view === this.current) return 1 - smooth(covered - edge, covered, x);
    const painted = this.painted * this.width;
    return smooth(front, front + edge, x) * (1 - smooth(painted - edge, painted, x));
  }

  private presenceWhere(matches: (view: View) => boolean) {
    const cur = this.current && matches(this.current) ? this.current : null;
    const prev = this.previous && matches(this.previous) ? this.previous : null;
    return (x: number) => {
      const a = cur ? this.presence(cur, x) : 0;
      const b = prev ? this.presence(prev, x) : 0;
      return a > b ? a : b;
    };
  }

  /** Advances brush strokes by `milliseconds` and fills `this.bristles[0..bristleCount*8)`. */
  step(milliseconds: number) {
    this.bristleCount = 0;
    const { current, previous, width, height } = this;
    if (!current || !width || !height) return;
    this.time += milliseconds * 0.001;
    const age = this.time - this.startedAt;
    const pace = (Math.min(2.2, (width * height) / TUNED_AREA) * milliseconds) / 16;
    const { progress, front, covered } = this.sweep;
    this.painted = Math.max(this.painted, covered / width);

    if (progress < 1.44) {
      const strokes = Math.ceil(190 * pace) + 6;
      for (let i = 0; i < strokes; i++) {
        const x = front - this.nextRand() ** 1.6 * width * 0.3;
        if (x < -10 || x > width + 10) continue;
        const broad = mix(1.25, 2.7, clamp(1 - (front - x) / (width * 0.24)));
        this.emitStroke(current, clamp(x, 0, width), this.nextRand() * height, broad);
      }
    }

    const rate = (age < SETTLED_SECONDS ? mix(330, 130, smooth(2, 6, age)) : 90) * pace;
    const paintedPx = this.painted * width;
    const [top, bottom] = this.finished ? this.seen : [0, 1];
    for (let i = 0; i < rate * (bottom - top); i++) {
      const x = this.nextRand() * width;
      const view = x < covered ? current : x < paintedPx ? previous : null;
      if (view) this.emitStroke(view, x, mix(top, bottom, this.nextRand()) * height, 1);
      if (i % 5 < 2 && covered > 0) this.sharpen(current, covered, top, bottom);
    }
  }

  /** Advances ephemeral air elements (rain, snow, stars, sun/moon, birds) into `this.air`. */
  stepAir(seconds: number) {
    const { air, current, previous, width, height, unit, time } = this;
    air.lineCount = 0;
    air.discCount = 0;
    air.curveCount = 0;
    if (!current || !width || !height) return;

    this.stepFalling("rain", seconds);
    this.stepFalling("snow", seconds);

    for (const view of [previous, current]) {
      if (view?.weather !== "clear") continue;
      if (view.lightCode === LIGHT_NIGHT) {
        for (const star of view.stars) {
          const p = this.presence(view, star.x);
          if (p <= 0.001 || air.discCount >= MAX_DISCS) continue;
          const s = fastSin(time * star.freq + star.phase);
          const o = air.discCount++ * AIR_STRIDE;
          air.discs[o] = star.x;
          air.discs[o + 1] = star.y;
          air.discs[o + 2] = star.r;
          air.discs[o + 3] = star.r;
          air.discsU32[o + 4] = packRgba(
            240,
            244,
            255,
            (clamp(p * (0.35 + 0.5 * s * s)) * 255 + 0.5) | 0,
          );
        }
      }
      if (view.lightCode !== LIGHT_DAY && air.discCount < MAX_DISCS) {
        const p = this.presence(view, view.sunX);
        if (p > 0.001) {
          const radius = (this.framing.strip ? 8 : 14) * unit;
          const o = air.discCount++ * AIR_STRIDE;
          air.discs[o] = view.sunX;
          air.discs[o + 1] = view.sunY;
          air.discs[o + 2] = radius * 0.8;
          air.discs[o + 3] = radius * 1.25;
          air.discsU32[o + 4] =
            view.lightCode === LIGHT_NIGHT
              ? packRgba(250, 247, 232, (clamp(p) * 255 + 0.5) | 0)
              : packRgba(255, 248, 222, (clamp(p) * 255 + 0.5) | 0);
        }
      }
    }

    if (!this.framing.strip) {
      const presence = this.presenceWhere(
        (view) => view.weather === "clear" && view.light !== "night",
      );
      if (!this.birds.length) {
        this.birds = Array.from({ length: 4 }, () => ({
          x: this.nextRand() * width,
          y: 0.16 + 0.14 * this.nextRand(),
          speed: 16 + 8 * this.nextRand(),
          phase: this.nextRand() * 6,
          size: 0.7 + this.nextRand() * 0.5,
        }));
      }
      for (const bird of this.birds) {
        bird.x = (bird.x + bird.speed * seconds) % (width + 80);
        const x = bird.x - 40;
        const p = presence(x);
        if (p <= 0.001 || air.curveCount + 2 > MAX_CURVES) continue;
        const y = height * bird.y + 9 * Math.sin(time * 0.4 + bird.phase);
        const flap = Math.sin(time * (4 + bird.size) + bird.phase) * 3.4;
        const wing = 6 * bird.size * unit;
        const lift = 3 * bird.size;
        const halfW = 0.675 * unit * bird.size;
        const color = packRgba(38, 46, 62, (clamp(p * 0.75) * 255 + 0.5) | 0);

        let o = air.curveCount++ * AIR_STRIDE;
        air.curves[o] = x - wing;
        air.curves[o + 1] = y - flap;
        air.curves[o + 2] = x - wing * 0.45;
        air.curves[o + 3] = y - lift;
        air.curves[o + 4] = x;
        air.curves[o + 5] = y;
        air.curves[o + 6] = halfW;
        air.curvesU32[o + 7] = color;

        o = air.curveCount++ * AIR_STRIDE;
        air.curves[o] = x;
        air.curves[o + 1] = y;
        air.curves[o + 2] = x + wing * 0.45;
        air.curves[o + 3] = y - lift;
        air.curves[o + 4] = x + wing;
        air.curves[o + 5] = y - flap;
        air.curves[o + 6] = halfW;
        air.curvesU32[o + 7] = color;
      }
    }
  }

  private stepFalling(weather: "rain" | "snow", seconds: number) {
    const { air, current, previous, width, height, unit, time } = this;
    if (current?.weather !== weather && previous?.weather !== weather) return;
    const presence = this.presenceWhere((view) => view.weather === weather);
    const flakes = this[weather];
    const count = Math.ceil(140 * Math.min(1.8, (width * height) / TUNED_AREA));
    while (flakes.length < count) {
      flakes.push({
        x: this.nextRand() * width,
        y: this.nextRand() * height,
        near: 0.4 + this.nextRand() * 0.6,
        phase: this.nextRand() * 9,
      });
    }
    flakes.length = count;
    for (const flake of flakes) {
      const { near } = flake;
      const p = presence(flake.x);
      if (weather === "rain") {
        flake.y += seconds * 620 * near * unit;
        flake.x -= seconds * 130 * near * unit;
        if (p > 0.001 && air.lineCount < MAX_LINES) {
          const o = air.lineCount++ * AIR_STRIDE;
          air.lines[o] = flake.x;
          air.lines[o + 1] = flake.y;
          air.lines[o + 2] = flake.x + 3.6 * near * unit;
          air.lines[o + 3] = flake.y - 17 * near * unit;
          air.lines[o + 4] = 0.45 * near * unit;
          air.linesU32[o + 5] = packRgba(
            214,
            226,
            240,
            (clamp(p * (0.13 + 0.2 * near)) * 255 + 0.5) | 0,
          );
        }
      } else {
        flake.y += seconds * 42 * near * unit;
        flake.x += seconds * (14 * Math.sin(time * 0.7 + flake.phase) - 9) * near;
        if (p > 0.001 && air.discCount < MAX_DISCS) {
          const r = (0.8 + 1.7 * near) * unit * 0.8;
          const o = air.discCount++ * AIR_STRIDE;
          air.discs[o] = flake.x;
          air.discs[o + 1] = flake.y;
          air.discs[o + 2] = r;
          air.discs[o + 3] = r;
          air.discsU32[o + 4] = packRgba(
            252,
            253,
            255,
            (clamp(p * (0.45 + 0.5 * near)) * 255 + 0.5) | 0,
          );
        }
      }
      if (flake.y > height + 10) {
        flake.y = -10;
        flake.x = this.nextRand() * (width + 60);
      }
      if (flake.x < -10) flake.x = width + 8;
    }
  }

  private sharpen(view: View, covered: number, top: number, bottom: number) {
    const { map, width: sw, height: sh, scale } = view.subject;
    for (let attempt = 0; attempt < 3; attempt++) {
      const x = this.nextRand() * this.width;
      const y = mix(top, bottom, this.nextRand()) * this.height;
      if (x >= covered) continue;
      const col = clamp(((view.left + x * view.invZoomX) * scale) | 0, 0, sw - 1);
      const row = clamp(((view.top + y * view.invZoomY) * scale) | 0, 0, sh - 1);
      if ((map[row * sw + col] & 255) < DETAIL_SHARP_BYTE) continue;
      this.emitStroke(view, x, y, 0.62);
      return;
    }
  }

  /** Base photo sample at photo coordinates (u0, v0): sky drift, foliage sway, water shimmer. */
  private sampleBaseUv(view: View, u0: number, v0: number): number {
    const { subject } = view;
    const { place } = subject;
    const time = this.time;
    let u = u0 < 0 ? 0 : u0 > SPAN - 1 ? SPAN - 1 : u0;
    let v = v0 < 0 ? 0 : v0 > place.height - 1 ? place.height - 1 : v0;

    const depth = v;
    const uRound = (u + 0.5) | 0;
    const skyEnds = subject.skyline[uRound];
    let sky = v < skyEnds - 1;
    if (!sky && place.tower && u > place.tower[0] && u < place.tower[1] && v < place.horizon - 2) {
      const col = Math.min(subject.width - 1, (u * subject.scale) | 0);
      const row = Math.min(subject.height - 1, (v * subject.scale) | 0);
      sky = subject.light[row * subject.width + col] > 0.33;
    }

    if (sky) {
      u = (u + time * view.skySpeed) % (2 * SPAN);
      if (u >= SPAN) u = 2 * SPAN - 1 - u;
      const end = subject.cloudline[(u + 0.5) | 0];
      if (v > end - 3) v = Math.max(0, end - 3 - (v - end) * 0.15);
    } else {
      u = clamp(u + fastSin(time * 1.3 + v * 0.09 + u * 0.03) * 1.1, 0, SPAN - 1);
    }

    const source = sky ? view.skyU32 : view.pixelsU32;
    const col = Math.min(subject.width - 1, (u * subject.scale) | 0);
    const row = Math.min(subject.height - 1, (v * subject.scale) | 0);
    const px = source[row * subject.width + col];
    let r = px & 255;
    let g = (px >>> 8) & 255;
    let b = (px >>> 16) & 255;

    const blue = b - r;
    const water =
      !sky &&
      place.water &&
      ((depth > place.horizon && blue > 12) ||
        (depth < skyEnds + 9 && depth > place.horizon - 3 && blue > 0));
    const ground = sky ? GROUND_SKY : water ? GROUND_WATER : GROUND_LAND;

    if (water) {
      const shimmer = 0.9 + 0.24 * noise(u * 0.06 + time * 0.25, depth * 0.35 - time * 0.35);
      r *= shimmer;
      g *= shimmer;
      b *= shimmer;
    }

    this.lookR = r;
    this.lookG = g;
    this.lookB = b;
    this.lookGround = ground;
    this.lookU = u;
    this.lookDepth = depth;
    this.lookSkyEnds = skyEnds;
    return uRound;
  }

  /** Applies rain, snow, or mist grading to the current sampled pixel. */
  private applyWeather(view: View, height: number) {
    const { weatherCode } = view;
    const { lookGround: ground, lookU: u, lookDepth: depth, lookSkyEnds: skyEnds, time } = this;
    let { lookR: r, lookG: g, lookB: b } = this;
    const far =
      ground === GROUND_SKY
        ? 1
        : 1 - smooth(skyEnds, skyEnds + (view.subject.place.height - skyEnds) * 0.75, depth);
    const bright = (r * 0.3 + g * 0.59 + b * 0.11) * (1 / 255);

    if (weatherCode === WEATHER_RAIN) {
      const amt = ground === GROUND_SKY ? 0.72 : 0.5;
      r += (bright * 205 + 18 - r) * amt;
      g += (bright * 222 + 22 - g) * amt;
      b += (bright * 240 + 30 - b) * amt;
      const sc =
        ground === GROUND_SKY ? 0.72 + 0.3 * noise(u * 0.018 + time * 0.03, depth * 0.03) : 0.76;
      r *= sc;
      g *= sc;
      b *= sc;
      const fAmt = far * 0.34;
      r += (120 - r) * fAmt;
      g += (134 - g) * fAmt;
      b += (152 - b) * fAmt;
    } else if (weatherCode === WEATHER_SNOW) {
      if (ground === GROUND_SKY) {
        const cloud = noise(u * 0.02, depth * 0.03 + time * 0.02);
        r += (176 + 34 * cloud - r) * 0.84;
        g += (190 + 30 * cloud - g) * 0.84;
        b += (212 + 24 * cloud - b) * 0.84;
      } else if (ground === GROUND_WATER) {
        r += (120 - r) * 0.45;
        g += (146 - g) * 0.45;
        b += (178 - b) * 0.45;
      } else {
        const lAmt = smooth(0.1, 0.42, bright + 0.32 * noise(u * 0.09, depth * 0.13) - 0.06) * 0.74;
        r += (226 - r) * lAmt;
        g += (234 - g) * lAmt;
        b += (246 - b) * lAmt;
        const fAmt = far * 0.34;
        r += (168 - r) * fAmt;
        g += (184 - g) * fAmt;
        b += (210 - b) * fAmt;
      }
    } else {
      const bank = noise(u * 0.012 + time * 0.05, depth * 0.03);
      const amount =
        ground === GROUND_SKY ? 0.82 - 0.2 * height : clamp(0.2 + far * 0.8 + 0.3 * (bank - 0.5));
      const mAmt = amount * 0.92;
      r += (214 - r) * mAmt;
      g += (221 - g) * mAmt;
      b += (228 - b) * mAmt;
    }

    this.lookR = r;
    this.lookG = g;
    this.lookB = b;
  }

  /** Applies golden-hour / night light and clear sun/moon glow & water reflection path. */
  private applyLight(view: View, x: number, y: number, height: number) {
    const { lightCode } = view;
    const ground = this.lookGround;
    let { lookR: r, lookG: g, lookB: b } = this;
    const bright = (r * 0.3 + g * 0.59 + b * 0.11) * (1 / 255);
    const low = 1 - height;

    if (lightCode === LIGHT_GOLDEN) {
      if (ground === GROUND_SKY) {
        const amt = 0.34 + 0.4 * low;
        r += (120 + 135 * low - r) * amt;
        g += (132 + 44 * low - g) * amt;
        b += (182 - 78 * low - b) * amt;
        const hi = smooth(0.62, 0.95, bright) * 0.35;
        r += (255 - r) * hi;
        g += (214 - g) * hi;
        b += (168 - b) * hi;
      } else {
        const lit = 0.74 + 0.42 * bright;
        r = Math.min(255, (r * 1.16 + 30) * lit);
        g = (g * 0.98 + 12) * lit;
        b = (b * 0.76 + 8) * lit;
        if (ground === GROUND_WATER) {
          r += (255 - r) * 0.24;
          g += (184 - g) * 0.24;
          b += (120 - b) * 0.24;
        }
      }
    } else if (ground === GROUND_SKY) {
      const cloud = smooth(0.45, 0.95, bright);
      r = 15 + 23 * low + cloud * 32;
      g = 24 + 34 * low + cloud * 42;
      b = 56 + 46 * low + cloud * 56;
    } else {
      const bi = clamp((bright * 255 + 0.5) | 0, 0, 255);
      const moonlit = MOONLIT_LUT[bi];
      r = (moonlit * 88 + 8) * 0.76 + r * 0.0816;
      g = (moonlit * 118 + 17) * 0.76 + g * 0.0912;
      b = (moonlit * 172 + 36) * 0.76 + b * 0.12;
    }

    if (view.weatherCode === WEATHER_CLEAR) {
      const night = lightCode === LIGHT_NIGHT;
      if (ground === GROUND_SKY) {
        const dx = x - view.sunX;
        const dy = y - view.sunY;
        const amt =
          fastExpNeg(Math.sqrt(dx * dx + dy * dy) * view.invSunSpread) * (night ? 0.55 : 0.85);
        r += ((night ? 176 : 255) - r) * amt;
        g += ((night ? 196 : 226) - g) * amt;
        b += ((night ? 232 : 168) - b) * amt;
      } else if (ground === GROUND_WATER) {
        const spread = (8 + (y - view.waterHorizonY) * 0.24) * this.unit;
        const dxS = (x - view.sunX) / spread;
        const dx2 = dxS * dxS;
        if (dx2 < EXP_LUT_MAX) {
          const invUnit = 1 / this.unit;
          const path =
            fastExpNeg(dx2) *
            smooth(
              0.38,
              0.7,
              noise(x * 0.035 * invUnit + this.time * 0.4, y * 0.22 * invUnit - this.time * 0.9),
            );
          const amt = path * (night ? 0.8 : 0.9);
          r += ((night ? 214 : 255) - r) * amt;
          g += ((night ? 226 : 236) - g) * amt;
          b += ((night ? 246 : 186) - b) * amt;
        }
      }
    }

    this.lookR = r;
    this.lookG = g;
    this.lookB = b;
  }

  private seeUv(view: View, x: number, y: number, u0: number, v0: number) {
    const uRound = this.sampleBaseUv(view, u0, v0);
    if (view.weatherCode !== WEATHER_CLEAR || view.lightCode !== LIGHT_DAY) {
      const cloudsEnd = view.subject.cloudline[uRound];
      const height = clamp((cloudsEnd - this.lookDepth) / (cloudsEnd - view.top + 1));
      if (view.weatherCode !== WEATHER_CLEAR) this.applyWeather(view, height);
      if (view.lightCode !== LIGHT_DAY) this.applyLight(view, x, y, height);
    }
  }

  private reach(
    view: View,
    x: number,
    y: number,
    u0: number,
    v0: number,
    stepX: number,
    stepY: number,
    limit: number,
    r0: number,
    g0: number,
    b0: number,
    ground0: number,
  ): number {
    let clear = 0;
    let px = x;
    let py = y;
    let pu = u0;
    let pv = v0;
    const du = stepX * view.invZoomX;
    const dv = stepY * view.invZoomY;
    const hasWeather = view.weatherCode !== WEATHER_CLEAR;
    const hasLight = view.lightCode !== LIGHT_DAY;
    for (let part = 1; part <= 4; part++) {
      px += stepX;
      py += stepY;
      pu += du;
      pv += dv;
      const uRound = this.sampleBaseUv(view, pu, pv);
      if (this.lookGround !== ground0) break;
      if (hasWeather || hasLight) {
        const cloudsEnd = view.subject.cloudline[uRound];
        const height = clamp((cloudsEnd - this.lookDepth) / (cloudsEnd - view.top + 1));
        if (hasWeather) this.applyWeather(view, height);
        if (hasLight) this.applyLight(view, px, py, height);
      }
      const change =
        Math.abs(this.lookR - r0) + Math.abs(this.lookG - g0) + Math.abs(this.lookB - b0);
      if (change > limit) break;
      clear = part * 0.25;
    }
    return clear;
  }

  /** Expands one dry-brush stroke into its 2-7 individual ragged bristle primitives. */
  private emitStroke(view: View, x: number, y: number, broad: number) {
    const { unit, time } = this;
    const { subject } = view;
    const u0 = view.left + x * view.invZoomX;
    const v0 = view.top + y * view.invZoomY;
    const col = clamp((u0 * subject.scale) | 0, 0, subject.width - 1);
    const row = clamp((v0 * subject.scale) | 0, 0, subject.height - 1);
    const packed = subject.map[row * subject.width + col];

    this.seeUv(view, x, y, u0, v0);
    const { lookR: r, lookG: g, lookB: b, lookGround: ground } = this;

    const calm = (255 - (packed & 255)) * (1 / 255);
    const loose = noise(u0 * 0.03, v0 * 0.03) - 0.5;
    let rng = this.rngBuf[0];

    let size: number;
    let length: number;
    let angle: number;
    let limit: number;
    if (ground === GROUND_SKY) {
      size = 5 + 10 * calm;
      length = 15 + 31 * calm;
      angle = -0.1 + loose * 0.9;
      limit = 101;
    } else if (ground === GROUND_WATER) {
      size = 2.6 + 3.4 * calm;
      length = 12 + 22 * calm;
      angle = loose * 0.12;
      limit = 75;
    } else {
      size = 2.3 + 6.2 * calm;
      length = 7 + 17 * calm;
      rng ^= rng << 13;
      rng ^= rng >>> 17;
      rng ^= rng << 5;
      const free = loose * 1.6 + (rng < 0 ? 0.5 : 0);
      const mapAngle = (packed >>> 16) * ANGLE_FROM_U16;
      const grain = ((packed >>> 8) & 255) * (1 / 255);
      const along =
        view.zoomX === view.zoomY
          ? mapAngle
          : Math.atan2(Math.sin(mapAngle) * view.zoomY, Math.cos(mapAngle) * view.zoomX);
      angle = free + (along - free) * grain + fastSin(time * 1.1 + u0 * 0.05) * 0.14;
      limit = 75;
    }
    if (broad > 1.5) limit = 264;
    size *= unit * broad;
    length *= unit * Math.sqrt(broad);

    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    angle += ((rng >>> 0) * (1 / 4294967296) - 0.5) * (ground === GROUND_SKY ? 0.35 : 0.22);

    const cosA = fastSin(angle + HALF_PI);
    const sinA = fastSin(angle);
    const half = length * 0.5;
    const qx = cosA * half * 0.25;
    const qy = sinA * half * 0.25;
    const ahead = half * this.reach(view, x, y, u0, v0, qx, qy, limit, r, g, b, ground);
    const behind = half * this.reach(view, x, y, u0, v0, -qx, -qy, limit, r, g, b, ground);
    if (ahead + behind < length * 0.3) size *= 0.62;

    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    const inv255 = 1 / 255;
    const tone = ((rng & 255) * inv255 - 0.5) * (ground === GROUND_SKY ? 11 : 18);
    const warmth = (((rng >>> 8) & 255) * inv255 - 0.5) * 7;
    const bow = (((rng >>> 16) & 65535) * (1 / 65535) - 0.5) * length * 0.12;
    const bristles = clamp((size / 1.7 + 0.5) | 0, 2, 7);
    const baseAlpha = ground === GROUND_SKY ? 0.5 : 0.66;
    const invBristles = 1 / bristles;
    const halfStep = size * invBristles * 0.675;
    const edge = 0.5 / this.ratio;

    const needed = (this.bristleCount + bristles) * BRISTLE_STRIDE;
    if (needed > this.bristles.length) {
      const nextBuf = new ArrayBuffer(Math.max(needed, this.bristles.length * 2) * 4);
      const nextF32 = new Float32Array(nextBuf);
      nextF32.set(this.bristles);
      this.bristles = nextF32;
      this.bristlesU32 = new Uint32Array(nextBuf);
    }

    const { bristles: out, bristlesU32: outU32 } = this;
    for (let br = 0; br < bristles; br++) {
      const offset = ((br + 0.5) * invBristles - 0.5) * size;
      // Two xorshift32 steps supply 5 independent 8-bit uniform randoms for this bristle.
      rng ^= rng << 13;
      rng ^= rng >>> 17;
      rng ^= rng << 5;
      const rA = rng;
      rng ^= rng << 13;
      rng ^= rng >>> 17;
      rng ^= rng << 5;
      const shade = tone + ((rA & 255) * inv255 - 0.5) * 15;
      const fromX = -behind * (0.82 + ((rA >>> 8) & 255) * inv255 * 0.3) - 1;
      const toX = ahead * (0.82 + ((rA >>> 16) & 255) * inv255 * 0.3) + 1;
      let alpha = Math.min(1, baseAlpha + (rA >>> 24) * inv255 * 0.32);
      let halfW = halfStep * (0.65 + (rng & 255) * inv255 * 0.6);
      if (halfW < edge) {
        alpha *= halfW / edge;
        halfW = edge;
      }

      const cr = clamp((r + shade + warmth) | 0, 0, 255);
      const cg = clamp((g + shade) | 0, 0, 255);
      const cb = clamp((b + shade - warmth) | 0, 0, 255);
      const ca = (alpha * 255 + 0.5) | 0;

      const o = this.bristleCount++ * BRISTLE_STRIDE;
      out[o] = x - sinA * offset;
      out[o + 1] = y + cosA * offset;
      out[o + 2] = fromX;
      out[o + 3] = toX;
      out[o + 4] = angle;
      out[o + 5] = bow;
      out[o + 6] = halfW;
      outU32[o + 7] = cr | (cg << 8) | (cb << 16) | (ca << 24);
    }
    this.rngBuf[0] = rng;
  }
}
