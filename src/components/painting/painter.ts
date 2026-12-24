import { SPAN, type Subject } from "./subject";
import { supportsWebGL2Painting, WebGLPaintingRenderer, type GpuViewParams } from "./webgl-painter";

/**
 * Paints a photo as a picture that never dries.
 *
 * The canvas is never cleared. Every frame a few strokes are taken from the scene as it is at that
 * moment (drifting clouds, wind, light on the water) and laid over what is already there. A new
 * scene is brushed across the old one from left to right. Things too quick for a brush (rain, snow,
 * birds, stars) are drawn afresh each frame on a second canvas in front, but only where the scene they
 * belong to is painted: it never rains on bare canvas.
 *
 * The graphics card does the painting (webgl-painter.ts). Without a suitable one, the same picture is
 * painted here with Canvas 2D, so a change to how a scene looks has to be made in both.
 */
export const LIGHTS = ["day", "golden", "night"] as const;
export const WEATHERS = ["clear", "mist", "rain", "snow"] as const;
export type Light = (typeof LIGHTS)[number];
export type Weather = (typeof WEATHERS)[number];

const LIGHT_CODE = { day: 0, golden: 1, night: 2 } as const satisfies Record<Light, number>;
const WEATHER_CODE = { clear: 0, mist: 1, rain: 2, snow: 3 } as const satisfies Record<
  Weather,
  number
>;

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

/** A scene as it falls on a canvas of a certain size. */
interface View extends Scene {
  /** Screen pixels per unit of the 420-wide measurements, across and down. */
  zoomX: number;
  zoomY: number;
  left: number;
  top: number;
  sunX: number;
  sunY: number;
}

/** A raindrop or a snowflake. Those further off are smaller and slower. */
interface Flake {
  x: number;
  y: number;
  near: number;
  phase: number;
}

const SWEEP_SECONDS = 2.1;
const SETTLED_SECONDS = 6;
/** Once a picture is done it only needs to stay alive, so it is painted at half the frame rate. */
const SETTLED_FRAME_MS = 32;
/** How much of a photo a strip tries to show from top to bottom, and how far it may squeeze it. */
const STRIP_SPAN = 96;
const MOST_SQUEEZE = 2.2;
/** The canvas size the stroke counts were tuned on. */
const TUNED_AREA = 728 * 455;
/** Caps how many reduced-motion steps can queue per idle slice so slow GPUs stay responsive. */
const MAX_ADVANCE_STEPS_PER_SLICE = 32;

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
function noise(x: number, y: number) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = (x - i) ** 2 * (3 - 2 * (x - i));
  const v = (y - j) ** 2 * (3 - 2 * (y - j));
  return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v);
}

type Ground = "sky" | "water" | "land";

/** What the brush sees at a point (Canvas 2D fallback). Reused across calls to avoid allocations. */
class Look {
  r = 0;
  g = 0;
  b = 0;
  ground: Ground = "land";

  blend(r: number, g: number, b: number, amount: number) {
    this.r = mix(this.r, r, amount);
    this.g = mix(this.g, g, amount);
    this.b = mix(this.b, b, amount);
  }
  scale(amount: number) {
    this.r *= amount;
    this.g *= amount;
    this.b *= amount;
  }
  get brightness() {
    return (this.r * 0.3 + this.g * 0.59 + this.b * 0.11) / 255;
  }
}

function toGpuView(view: View): GpuViewParams {
  return {
    subject: view.subject,
    lightCode: LIGHT_CODE[view.light],
    weatherCode: WEATHER_CODE[view.weather],
    zoomX: view.zoomX,
    zoomY: view.zoomY,
    left: view.left,
    top: view.top,
    sunX: view.sunX,
    sunY: view.sunY,
  };
}

/** Stochastic rounding so fractional stroke counts keep the exact expected density across frames. */
function roundStrokes(expected: number): number {
  const whole = Math.floor(expected);
  return whole + (Math.random() < expected - whole ? 1 : 0);
}

export class Painter {
  private readonly gpu: WebGLPaintingRenderer | null;
  private readonly paint2d: CanvasRenderingContext2D | null;
  private readonly air2d: CanvasRenderingContext2D | null;
  private readonly look = new Look();

  // Pre-allocated typed arrays for batched WebGL2 air primitives (zero per-frame allocations)
  private readonly airLines = new Float32Array(300 * 8);
  private readonly airDiscs = new Float32Array(512 * 8);
  private readonly airCurves = new Float32Array(16 * 8);

  private width = 0;
  private height = 0;
  private ratio = 1.25;
  /** The size of a stroke, by the size of the canvas. */
  private unit = 1;
  private scene: Scene | null = null;
  private current: View | null = null;
  private previous: View | null = null;
  private time = 0;
  private startedAt = 0;
  /** How far across there has ever been paint, as a fraction of the width. */
  private painted = 0;
  private readonly rain: Flake[] = [];
  private readonly snow: Flake[] = [];
  private birds: { x: number; y: number; speed: number; phase: number; size: number }[] = [];
  private frame = 0;
  private lastFrame = 0;
  /** How much of its usual work a frame does. Falls when the device cannot keep up. */
  private effort = 1;
  private running = false;

  constructor(
    paintCanvas: HTMLCanvasElement,
    airCanvas: HTMLCanvasElement,
    private framing: Framing,
  ) {
    let gpu: WebGLPaintingRenderer | null = null;
    if (supportsWebGL2Painting()) {
      try {
        gpu = new WebGLPaintingRenderer(paintCanvas, airCanvas, () => {
          this.painted = 0;
          if (this.scene) this.show(this.scene);
        });
      } catch {
        gpu = null;
      }
    }
    this.gpu = gpu;
    if (gpu) {
      this.paint2d = null;
      this.air2d = null;
    } else {
      this.paint2d = paintCanvas.getContext("2d");
      this.air2d = airCanvas.getContext("2d");
    }
  }

  /** Fits the canvases to their box. The old picture is stretched over until fresh paint heals it. */
  resize(width: number, height: number, framing: Framing) {
    this.framing = framing;
    if (width === this.width && height === this.height) return;
    // Strokes are soft, so a very large canvas gains nothing from every last pixel.
    const ratio = Math.min(width > 1000 ? 1.5 : 2, Math.max(1.25, window.devicePixelRatio));
    const backingWidth = Math.round(width * ratio);
    const backingHeight = Math.round(height * ratio);

    if (this.gpu) {
      this.gpu.resize(backingWidth, backingHeight);
    } else if (this.paint2d && this.air2d) {
      const { canvas } = this.paint2d;
      const old = document.createElement("canvas");
      old.width = canvas.width;
      old.height = canvas.height;
      if (this.width) old.getContext("2d")?.drawImage(canvas, 0, 0);
      for (const context of [this.paint2d, this.air2d]) {
        context.canvas.width = backingWidth;
        context.canvas.height = backingHeight;
      }
      if (this.width) this.paint2d.drawImage(old, 0, 0, canvas.width, canvas.height);
      for (const context of [this.paint2d, this.air2d]) {
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.lineCap = "round";
      }
    }

    this.width = width;
    this.height = height;
    this.ratio = ratio;
    this.unit = framing.strip ? 0.8 : clamp(Math.sqrt(width * height) / 620, 0.72, 1.6);
    if (this.scene) this.show(this.scene);
  }

  show(scene: Scene) {
    this.scene = scene;
    // Without a size yet, it is shown as soon as there is one.
    if (!this.width || !this.height) return;
    const { subject } = scene;
    if (this.gpu) this.gpu.prepareSubject(subject);
    const zoomX = Math.max(this.width / SPAN, this.height / subject.place.height);
    const squeeze = this.framing.strip
      ? clamp((zoomX * STRIP_SPAN) / this.height, 1, MOST_SQUEEZE)
      : 1;
    const zoomY = zoomX / squeeze;
    const left = (SPAN - this.width / zoomX) / 2;
    const top = clamp(
      subject.place.horizon - (this.framing.horizon * this.height) / zoomY,
      0,
      subject.place.height - this.height / zoomY,
    );
    const sunX = this.width * subject.place.sun;
    const skyEnds = (subject.skylineAt(left + sunX / zoomX) - top) * zoomY;
    const sunY =
      scene.light === "golden"
        ? skyEnds - (this.framing.strip ? 14 : 34) * this.unit
        : Math.max(skyEnds * 0.34, 26);
    this.previous = this.current;
    this.current = { ...scene, zoomX, zoomY, left, top, sunX, sunY };
    this.startedAt = this.time;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastFrame = 0;
    this.frame = requestAnimationFrame(this.tick);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.frame);
  }

  /** Releases graphics contexts and animation handles when the component unmounts. */
  dispose() {
    this.stop();
    this.gpu?.dispose();
  }

  /** Paints for a while without showing motion. Call until `finished`, for a still picture. */
  advance(milliseconds: number) {
    const until = performance.now() + milliseconds;
    let steps = 0;
    while (performance.now() < until && !this.finished && steps < MAX_ADVANCE_STEPS_PER_SLICE) {
      this.step(8);
      steps++;
    }
    this.drawAir(0);
  }

  /** True as well while there is nothing to paint. */
  get finished() {
    return !this.current || this.time - this.startedAt > SETTLED_SECONDS;
  }

  private readonly tick = (now: number) => {
    if (!this.running) return;
    this.frame = requestAnimationFrame(this.tick);
    const elapsed = this.lastFrame ? now - this.lastFrame : 16;
    if (this.finished && elapsed < SETTLED_FRAME_MS - 4) return;
    this.lastFrame = now;
    // A slow device takes longer over the picture, so that the page stays quick to use.
    const late = elapsed > (this.finished ? SETTLED_FRAME_MS : 16) + 12;
    this.effort = clamp(this.effort * (late ? 0.75 : 1.05), 0.12);
    // After a pause, carry on from where it was instead of catching up.
    const step = Math.min(40, elapsed);
    this.step(step * this.effort);
    this.drawAir(step / 1000);
  };

  /** Where the brush is, and up to where it has covered what was there before. */
  private get sweep() {
    const progress = ((this.time - this.startedAt) / SWEEP_SECONDS) * 1.15;
    const front = progress * this.width;
    return {
      progress,
      front,
      covered: progress > 1.27 ? 2 * this.width : front - this.width * 0.16,
    };
  }

  /** How much of a scene there is to see at a point across the canvas, from 0 to 1. */
  private presence(view: View, x: number) {
    const { front, covered } = this.sweep;
    const edge = this.width * 0.1;
    if (view === this.current) return 1 - smooth(covered - edge, covered, x);
    const painted = this.painted * this.width;
    return smooth(front, front + edge, x) * (1 - smooth(painted - edge, painted, x));
  }

  /** The same for everything both scenes have in common, like rain that goes on in another place. */
  private presenceWhere(matches: (view: View) => boolean) {
    const views = [this.current, this.previous].filter((view) => view !== null).filter(matches);
    return (x: number) => views.reduce((most, view) => Math.max(most, this.presence(view, x)), 0);
  }

  private step(milliseconds: number) {
    const { current, previous, width, height } = this;
    if (!current) return;
    this.time += milliseconds / 1000;
    const age = this.time - this.startedAt;
    const pace = (Math.min(2.2, (width * height) / TUNED_AREA) * milliseconds) / 16;
    const { progress, front, covered } = this.sweep;
    this.painted = Math.max(this.painted, covered / width);

    if (this.gpu) {
      const sweepCount = progress < 1.44 ? Math.ceil(190 * pace) + 6 : 0;
      const rate = (age < SETTLED_SECONDS ? mix(330, 130, smooth(2, 6, age)) : 90) * pace;
      const fillLoops = Math.ceil(rate);
      const sharpenLoops =
        covered > 0 ? Math.floor(fillLoops / 5) * 2 + Math.min(2, fillLoops % 5) : 0;

      const curMaxX = clamp(covered, 0, width);
      const curFrac = curMaxX / width;
      const curFillCount = roundStrokes(fillLoops * curFrac);

      const frameSeed = (Math.random() * 0x100000000) >>> 0;
      this.gpu.paintStrokes(
        toGpuView(current),
        this.time,
        this.unit,
        width,
        height,
        this.ratio,
        front,
        covered,
        0,
        curMaxX,
        sweepCount,
        curFillCount,
        sharpenLoops,
        frameSeed,
      );

      // Ahead of the sweep the old picture is still kept alive, as far as there is one.
      if (previous && curMaxX < this.painted * width) {
        const prevMinX = curMaxX;
        const prevMaxX = Math.min(this.painted * width, width);
        const prevFrac = (prevMaxX - prevMinX) / width;
        const prevFillCount = roundStrokes(fillLoops * prevFrac);
        if (prevFillCount > 0) {
          this.gpu.paintStrokes(
            toGpuView(previous),
            this.time,
            this.unit,
            width,
            height,
            this.ratio,
            front,
            covered,
            prevMinX,
            prevMaxX,
            0,
            prevFillCount,
            0,
            (frameSeed ^ 0x517cc1b7) >>> 0,
          );
        }
      }
      return;
    }

    // Canvas 2D fallback path
    if (progress < 1.44) {
      const strokes = Math.ceil(190 * pace) + 6;
      for (let i = 0; i < strokes; i++) {
        const x = front - Math.random() ** 1.6 * width * 0.3;
        if (x < -10 || x > width + 10) continue;
        const broad = mix(1.25, 2.7, clamp(1 - (front - x) / (width * 0.24)));
        this.stroke2d(current, clamp(x, 0, width), Math.random() * height, broad);
      }
    }
    const rate = (age < SETTLED_SECONDS ? mix(330, 130, smooth(2, 6, age)) : 90) * pace;
    for (let i = 0; i < rate; i++) {
      const x = Math.random() * width;
      const view = x < covered ? current : x < this.painted * width ? previous : null;
      if (view) this.stroke2d(view, x, Math.random() * height, 1);
      if (i % 5 < 2) this.sharpen2d(current, covered);
    }
  }

  // ============================================================================
  // Air layer (WebGL2 batched path + Canvas 2D fallback)
  // ============================================================================

  private drawAir(seconds: number) {
    if (this.gpu) {
      this.drawAirGpu(seconds);
      return;
    }
    this.drawAir2d(seconds);
  }

  private drawAirGpu(seconds: number) {
    const { gpu, current, previous, width, height, unit, time } = this;
    if (!gpu) return;
    if (!current) {
      gpu.renderAir({
        width,
        height,
        ratio: this.ratio,
        lines: this.airLines,
        lineCount: 0,
        discs: this.airDiscs,
        discCount: 0,
        curves: this.airCurves,
        curveCount: 0,
      });
      return;
    }

    let lineCount = 0;
    let discCount = 0;
    let curveCount = 0;

    // Rain & snow
    for (const weather of ["rain", "snow"] as const) {
      if (current.weather !== weather && previous?.weather !== weather) continue;
      const presence = this.presenceWhere((view) => view.weather === weather);
      const flakes = this[weather];
      const count = Math.ceil(140 * Math.min(1.8, (width * height) / TUNED_AREA));
      while (flakes.length < count) {
        flakes.push({
          x: Math.random() * width,
          y: Math.random() * height,
          near: 0.4 + Math.random() * 0.6,
          phase: Math.random() * 9,
        });
      }
      flakes.length = count;
      for (const flake of flakes) {
        const { near } = flake;
        const p = presence(flake.x);
        if (weather === "rain") {
          flake.y += seconds * 620 * near * unit;
          flake.x -= seconds * 130 * near * unit;
          if (p > 0.001 && lineCount < 300) {
            const o = lineCount * 8;
            this.airLines[o] = flake.x;
            this.airLines[o + 1] = flake.y;
            this.airLines[o + 2] = flake.x + 3.6 * near * unit;
            this.airLines[o + 3] = flake.y - 17 * near * unit;
            this.airLines[o + 4] = 0.45 * near * unit;
            this.airLines[o + 5] = p * (0.13 + 0.2 * near);
            this.airLines[o + 6] = 0;
            this.airLines[o + 7] = 0;
            lineCount++;
          }
        } else {
          flake.y += seconds * 42 * near * unit;
          flake.x += seconds * (14 * Math.sin(time * 0.7 + flake.phase) - 9) * near;
          if (p > 0.001 && discCount < 512) {
            const r = (0.8 + 1.7 * near) * unit * 0.8;
            const o = discCount * 8;
            this.airDiscs[o] = flake.x;
            this.airDiscs[o + 1] = flake.y;
            this.airDiscs[o + 2] = r;
            this.airDiscs[o + 3] = r;
            this.airDiscs[o + 4] = 252 / 255;
            this.airDiscs[o + 5] = 253 / 255;
            this.airDiscs[o + 6] = 1;
            this.airDiscs[o + 7] = p * (0.45 + 0.5 * near);
            discCount++;
          }
        }
        if (flake.y > height + 10) {
          flake.y = -10;
          flake.x = Math.random() * (width + 60);
        }
        if (flake.x < -10) flake.x = width + 8;
      }
    }

    // Stars & sun/moon
    for (const view of [previous, current]) {
      if (view?.weather !== "clear") continue;
      if (view.light === "night") {
        for (let star = 0; star < 90; star++) {
          const x = hash(star, 3) * width;
          const y = hash(star, 7) * height * 0.6;
          const skyEnds =
            (view.subject.skylineAt(view.left + x / view.zoomX) - view.top) * view.zoomY;
          if (y > skyEnds - 24 || Math.hypot(x - view.sunX, y - view.sunY) < 34 * unit) continue;
          const p = this.presence(view, x);
          if (p <= 0.001 || discCount >= 512) continue;
          const twinkle = Math.sin(time * (0.6 + hash(star, 1)) + star) ** 2;
          const r = (0.5 + hash(star, 9) * 0.9) * unit;
          const o = discCount * 8;
          this.airDiscs[o] = x;
          this.airDiscs[o + 1] = y;
          this.airDiscs[o + 2] = r;
          this.airDiscs[o + 3] = r;
          this.airDiscs[o + 4] = 240 / 255;
          this.airDiscs[o + 5] = 244 / 255;
          this.airDiscs[o + 6] = 1;
          this.airDiscs[o + 7] = p * (0.35 + 0.5 * twinkle);
          discCount++;
        }
      }
      if (view.light !== "day" && discCount < 512) {
        const p = this.presence(view, view.sunX);
        if (p > 0.001) {
          const radius = (this.framing.strip ? 8 : 14) * unit;
          const o = discCount * 8;
          this.airDiscs[o] = view.sunX;
          this.airDiscs[o + 1] = view.sunY;
          this.airDiscs[o + 2] = radius * 0.8;
          this.airDiscs[o + 3] = radius * 1.25;
          if (view.light === "night") {
            this.airDiscs[o + 4] = 250 / 255;
            this.airDiscs[o + 5] = 247 / 255;
            this.airDiscs[o + 6] = 232 / 255;
          } else {
            this.airDiscs[o + 4] = 1;
            this.airDiscs[o + 5] = 248 / 255;
            this.airDiscs[o + 6] = 222 / 255;
          }
          this.airDiscs[o + 7] = p;
          discCount++;
        }
      }
    }

    // Birds
    if (!this.framing.strip) {
      const presence = this.presenceWhere(
        (view) => view.weather === "clear" && view.light !== "night",
      );
      if (!this.birds.length) {
        this.birds = Array.from({ length: 4 }, () => ({
          x: Math.random() * width,
          y: 0.16 + 0.14 * Math.random(),
          speed: 16 + 8 * Math.random(),
          phase: Math.random() * 6,
          size: 0.7 + Math.random() * 0.5,
        }));
      }
      for (const bird of this.birds) {
        bird.x = (bird.x + bird.speed * seconds) % (width + 80);
        const x = bird.x - 40;
        const p = presence(x);
        if (p <= 0.001 || curveCount + 2 > 16) continue;
        const y = height * bird.y + 9 * Math.sin(time * 0.4 + bird.phase);
        const flap = Math.sin(time * (4 + bird.size) + bird.phase) * 3.4;
        const wing = 6 * bird.size * unit;
        const lift = 3 * bird.size;
        const halfW = 0.675 * unit * bird.size;
        const alpha = p * 0.75;

        // Left wing
        let o = curveCount * 8;
        this.airCurves[o] = x - wing;
        this.airCurves[o + 1] = y - flap;
        this.airCurves[o + 2] = x - wing * 0.45;
        this.airCurves[o + 3] = y - lift;
        this.airCurves[o + 4] = x;
        this.airCurves[o + 5] = y;
        this.airCurves[o + 6] = halfW;
        this.airCurves[o + 7] = alpha;
        curveCount++;

        // Right wing
        o = curveCount * 8;
        this.airCurves[o] = x;
        this.airCurves[o + 1] = y;
        this.airCurves[o + 2] = x + wing * 0.45;
        this.airCurves[o + 3] = y - lift;
        this.airCurves[o + 4] = x + wing;
        this.airCurves[o + 5] = y - flap;
        this.airCurves[o + 6] = halfW;
        this.airCurves[o + 7] = alpha;
        curveCount++;
      }
    }

    gpu.renderAir({
      width,
      height,
      ratio: this.ratio,
      lines: this.airLines,
      lineCount,
      discs: this.airDiscs,
      discCount,
      curves: this.airCurves,
      curveCount,
    });
  }

  // ============================================================================
  // Canvas 2D Fallback Engine (used only when WebGL2 is unavailable)
  // ============================================================================

  /** One small stroke somewhere with something to see, so that details survive the broad ones. */
  private sharpen2d(view: View, covered: number) {
    const maps = view.subject.getMaps();
    for (let attempt = 0; attempt < 3; attempt++) {
      const x = Math.random() * this.width;
      const y = Math.random() * this.height;
      if (x >= covered || maps.detail[this.indexAt(view, x, y)] < 0.028) continue;
      this.stroke2d(view, x, y, 0.62);
      return;
    }
  }

  private indexAt(view: View, x: number, y: number) {
    const { width, height, scale } = view.subject;
    const column = clamp(((view.left + x / view.zoomX) * scale) | 0, 0, width - 1);
    const row = clamp(((view.top + y / view.zoomY) * scale) | 0, 0, height - 1);
    return row * width + column;
  }

  /** The colour of the scene at a point on the canvas, right now. */
  private see(view: View, x: number, y: number) {
    const { look, time } = this;
    const { subject, weather } = view;
    const { place } = subject;
    const maps = subject.getMaps();
    let u = clamp(view.left + x / view.zoomX, 0, SPAN - 1);
    let v = clamp(view.top + y / view.zoomY, 0, place.height - 1);
    const depth = v;
    const skyEnds = subject.skylineAt(u);
    const cloudsEnd = subject.cloudlineAt(u);
    const besideTower =
      place.tower !== undefined &&
      u > place.tower[0] &&
      u < place.tower[1] &&
      v < place.horizon - 2 &&
      maps.light[this.indexAt(view, x, y)] > 0.33;
    const sky = v < skyEnds - 1 || besideTower;
    if (sky) {
      // Clouds drift by reading the sky further along, there and back again at the photo's edges.
      u = (u + time * (weather === "rain" ? 5.5 : 2.6)) % (2 * SPAN);
      if (u >= SPAN) u = 2 * SPAN - 1 - u;
      const end = subject.cloudlineAt(u);
      if (v > end - 3) v = Math.max(0, end - 3 - (v - end) * 0.15);
    } else {
      u = clamp(u + Math.sin(time * 1.3 + v * 0.09 + u * 0.03) * 1.1, 0, SPAN - 1);
    }
    const source = sky ? maps.sky : maps.pixels;
    const column = Math.min(subject.width - 1, (u * subject.scale) | 0);
    const row = Math.min(subject.height - 1, (v * subject.scale) | 0);
    const i = 4 * (row * subject.width + column);
    look.r = source[i];
    look.g = source[i + 1];
    look.b = source[i + 2];

    const blue = look.b - look.r;
    const water =
      !sky &&
      place.water &&
      ((depth > place.horizon && blue > 12) ||
        (depth < skyEnds + 9 && depth > place.horizon - 3 && blue > 0));
    look.ground = sky ? "sky" : water ? "water" : "land";
    if (water) look.scale(0.9 + 0.24 * noise(u * 0.06 + time * 0.25, depth * 0.35 - time * 0.35));

    // 0 at the horizon, 1 at the top of the canvas; and how far off something is.
    const height = clamp((cloudsEnd - depth) / (cloudsEnd - view.top + 1));
    const far = sky ? 1 : 1 - smooth(skyEnds, skyEnds + (place.height - skyEnds) * 0.75, depth);
    this.addWeather(weather, u, depth, height, far);
    this.addLight(view.light, height);
    if (view.light !== "day" && weather === "clear") this.addGlow(view, x, y);
    return look;
  }

  private addWeather(weather: Weather, u: number, v: number, height: number, far: number) {
    const { look, time } = this;
    const { brightness, ground } = look;
    if (weather === "rain") {
      const sky = ground === "sky";
      look.blend(
        brightness * 205 + 18,
        brightness * 222 + 22,
        brightness * 240 + 30,
        sky ? 0.72 : 0.5,
      );
      look.scale(sky ? 0.72 + 0.3 * noise(u * 0.018 + time * 0.03, v * 0.03) : 0.76);
      look.blend(120, 134, 152, far * 0.34);
    } else if (weather === "snow") {
      if (ground === "sky") {
        const cloud = noise(u * 0.02, v * 0.03 + time * 0.02);
        look.blend(176 + 34 * cloud, 190 + 30 * cloud, 212 + 24 * cloud, 0.84);
      } else if (ground === "water") {
        look.blend(120, 146, 178, 0.45);
      } else {
        const lies = smooth(0.1, 0.42, brightness + 0.32 * noise(u * 0.09, v * 0.13) - 0.06);
        look.blend(226, 234, 246, lies * 0.74);
        look.blend(168, 184, 210, far * 0.34);
      }
    } else if (weather === "mist") {
      const bank = noise(u * 0.012 + time * 0.05, v * 0.03);
      const amount =
        ground === "sky" ? 0.82 - 0.2 * height : clamp(0.2 + far * 0.8 + 0.3 * (bank - 0.5));
      look.blend(214, 221, 228, amount * 0.92);
    }
  }

  private addLight(light: Light, height: number) {
    const { look } = this;
    const { brightness, ground } = look;
    const low = 1 - height;
    if (light === "golden") {
      if (ground === "sky") {
        look.blend(mix(120, 255, low), mix(132, 176, low), mix(182, 104, low), 0.34 + 0.4 * low);
        look.blend(255, 214, 168, smooth(0.62, 0.95, brightness) * 0.35);
        return;
      }
      const lit = 0.74 + 0.42 * brightness;
      look.r = Math.min(255, (look.r * 1.16 + 30) * lit);
      look.g = (look.g * 0.98 + 12) * lit;
      look.b = (look.b * 0.76 + 8) * lit;
      if (ground === "water") look.blend(255, 184, 120, 0.24);
    } else if (light === "night") {
      if (ground === "sky") {
        const cloud = smooth(0.45, 0.95, brightness);
        look.r = mix(15, 38, low) + cloud * 32;
        look.g = mix(24, 58, low) + cloud * 42;
        look.b = mix(56, 102, low) + cloud * 56;
        return;
      }
      const moonlit = brightness ** 1.25;
      look.r = mix(moonlit * 88 + 8, look.r * 0.34, 0.24);
      look.g = mix(moonlit * 118 + 17, look.g * 0.38, 0.24);
      look.b = mix(moonlit * 172 + 36, look.b * 0.5, 0.24);
    }
  }

  /** The light around the sun or moon, and the path it lays on the water. */
  private addGlow(view: View, x: number, y: number) {
    const { look, time, unit, width } = this;
    const night = view.light === "night";
    if (look.ground === "sky") {
      const distance = Math.hypot(x - view.sunX, y - view.sunY);
      const spread = Math.min(width, 900) * (night ? 0.07 : 0.16);
      const glow = Math.exp(-distance / spread);
      if (night) look.blend(176, 196, 232, glow * 0.55);
      else look.blend(255, 226, 168, glow * 0.85);
    } else if (look.ground === "water") {
      const below = y - (view.subject.place.horizon - view.top) * view.zoomY;
      const spread = (8 + below * 0.24) * unit;
      const path =
        Math.exp(-(((x - view.sunX) / spread) ** 2)) *
        smooth(0.38, 0.7, noise((x * 0.035) / unit + time * 0.4, (y * 0.22) / unit - time * 0.9));
      if (night) look.blend(214, 226, 246, path * 0.8);
      else look.blend(255, 236, 186, path * 0.9);
    }
  }

  /** How far a stroke can run before it would cross into something of another colour. */
  private reach(
    view: View,
    x: number,
    y: number,
    dx: number,
    dy: number,
    limit: number,
    r: number,
    g: number,
    b: number,
    ground: Ground,
  ) {
    let clear = 0;
    for (let part = 1; part <= 4; part++) {
      const look = this.see(view, x + (dx * part) / 4, y + (dy * part) / 4);
      const change = Math.abs(look.r - r) + Math.abs(look.g - g) + Math.abs(look.b - b);
      if (look.ground !== ground || change > limit) break;
      clear = part / 4;
    }
    return clear;
  }

  /** One stroke of a dry brush: a bundle of ragged bristle lines (Canvas 2D fallback). */
  private stroke2d(view: View, x: number, y: number, broad: number) {
    const paint = this.paint2d;
    if (!paint) return;
    const { unit, time } = this;
    const { subject } = view;
    const maps = subject.getMaps();
    const i = this.indexAt(view, x, y);
    const { r, g, b, ground } = this.see(view, x, y);
    const calm = 1 - clamp(maps.detail[i] * 13);
    const u = view.left + x / view.zoomX;
    const loose = noise(u * 0.03, (view.top + y / view.zoomY) * 0.03) - 0.5;

    let size: number;
    let length: number;
    let angle: number;
    let limit: number;
    if (ground === "sky") {
      size = mix(5, 15, calm);
      length = mix(15, 46, calm);
      angle = -0.1 + loose * 0.9;
      limit = 101;
    } else if (ground === "water") {
      size = mix(2.6, 6, calm);
      length = mix(12, 34, calm);
      angle = loose * 0.12;
      limit = 75;
    } else {
      size = mix(2.3, 8.5, calm);
      length = mix(7, 24, calm);
      // Along whatever is there; where nothing leads the brush, loosely, swaying with the wind.
      const free = loose * 1.6 + (Math.random() < 0.5 ? 0 : 0.5);
      const along = Math.atan2(
        Math.sin(maps.angle[i]) * view.zoomY,
        Math.cos(maps.angle[i]) * view.zoomX,
      );
      angle = mix(free, along, maps.grain[i]) + Math.sin(time * 1.1 + u * 0.05) * 0.14;
      limit = 75;
    }
    if (broad > 1.5) limit = 264;
    size *= unit * broad;
    length *= unit * Math.sqrt(broad);
    angle += (Math.random() - 0.5) * (ground === "sky" ? 0.35 : 0.22);

    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const half = length / 2;
    const ahead = half * this.reach(view, x, y, cos * half, sin * half, limit, r, g, b, ground);
    const behind = half * this.reach(view, x, y, -cos * half, -sin * half, limit, r, g, b, ground);
    if (ahead + behind < length * 0.3) size *= 0.62;

    const tone = (Math.random() - 0.5) * (ground === "sky" ? 11 : 18);
    const warmth = (Math.random() - 0.5) * 7;
    const bristles = Math.max(2, Math.min(7, Math.round(size / 1.7)));
    const bow = (Math.random() - 0.5) * length * 0.12;
    for (let bristle = 0; bristle < bristles; bristle++) {
      const offset = ((bristle + 0.5) / bristles - 0.5) * size;
      const shade = tone + (Math.random() - 0.5) * 15;
      const from = -behind * (0.82 + Math.random() * 0.3) - 1;
      const to = ahead * (0.82 + Math.random() * 0.3) + 1;
      const startX = x - sin * offset;
      const startY = y + cos * offset;
      paint.globalAlpha = (ground === "sky" ? 0.5 : 0.66) + Math.random() * 0.32;
      paint.strokeStyle = `rgb(${(r + shade + warmth) | 0},${(g + shade) | 0},${(b + shade - warmth) | 0})`;
      paint.lineWidth = (size / bristles) * 1.35 * (0.65 + Math.random() * 0.6);
      paint.beginPath();
      paint.moveTo(startX + cos * from, startY + sin * from);
      paint.quadraticCurveTo(
        startX - sin * bow,
        startY + cos * bow,
        startX + cos * to,
        startY + sin * to,
      );
      paint.stroke();
    }
    paint.globalAlpha = 1;
  }

  private drawAir2d(seconds: number) {
    const air = this.air2d;
    if (!air) return;
    const { current, previous, width, height } = this;
    air.clearRect(0, 0, width, height);
    if (!current) return;
    this.drawFalling2d("rain", seconds);
    this.drawFalling2d("snow", seconds);
    for (const view of [previous, current]) {
      if (view?.weather !== "clear") continue;
      if (view.light === "night") this.drawStars2d(view);
      if (view.light !== "day") this.drawSun2d(view);
    }
    if (!this.framing.strip) this.drawBirds2d(seconds);
    air.globalAlpha = 1;
  }

  private drawFalling2d(weather: "rain" | "snow", seconds: number) {
    const air = this.air2d;
    if (!air) return;
    const { current, previous, width, height, unit, time } = this;
    if (current?.weather !== weather && previous?.weather !== weather) return;
    const presence = this.presenceWhere((view) => view.weather === weather);
    const flakes = this[weather];
    const count = Math.ceil(140 * Math.min(1.8, (width * height) / TUNED_AREA));
    while (flakes.length < count)
      flakes.push({
        x: Math.random() * width,
        y: Math.random() * height,
        near: 0.4 + Math.random() * 0.6,
        phase: Math.random() * 9,
      });
    flakes.length = count;
    for (const flake of flakes) {
      const { near } = flake;
      air.globalAlpha = presence(flake.x);
      if (weather === "rain") {
        flake.y += seconds * 620 * near * unit;
        flake.x -= seconds * 130 * near * unit;
        air.strokeStyle = `rgba(214,226,240,${0.13 + 0.2 * near})`;
        air.lineWidth = 0.9 * near * unit;
        air.beginPath();
        air.moveTo(flake.x, flake.y);
        air.lineTo(flake.x + 3.6 * near * unit, flake.y - 17 * near * unit);
        air.stroke();
      } else {
        flake.y += seconds * 42 * near * unit;
        flake.x += seconds * (14 * Math.sin(time * 0.7 + flake.phase) - 9) * near;
        air.fillStyle = `rgba(252,253,255,${0.45 + 0.5 * near})`;
        air.beginPath();
        air.arc(flake.x, flake.y, (0.8 + 1.7 * near) * unit * 0.8, 0, 2 * Math.PI);
        air.fill();
      }
      if (flake.y > height + 10) {
        flake.y = -10;
        flake.x = Math.random() * (width + 60);
      }
      if (flake.x < -10) flake.x = width + 8;
    }
  }

  private drawStars2d(view: View) {
    const air = this.air2d;
    if (!air) return;
    const { width, height, unit, time } = this;
    for (let star = 0; star < 90; star++) {
      const x = hash(star, 3) * width;
      const y = hash(star, 7) * height * 0.6;
      const skyEnds = (view.subject.skylineAt(view.left + x / view.zoomX) - view.top) * view.zoomY;
      if (y > skyEnds - 24 || Math.hypot(x - view.sunX, y - view.sunY) < 34 * unit) continue;
      const twinkle = Math.sin(time * (0.6 + hash(star, 1)) + star) ** 2;
      air.globalAlpha = this.presence(view, x);
      air.fillStyle = `rgba(240,244,255,${0.35 + 0.5 * twinkle})`;
      air.beginPath();
      air.arc(x, y, (0.5 + hash(star, 9) * 0.9) * unit, 0, 2 * Math.PI);
      air.fill();
    }
  }

  private drawSun2d(view: View) {
    const air = this.air2d;
    if (!air) return;
    const { unit } = this;
    const radius = (this.framing.strip ? 8 : 14) * unit;
    const colour = view.light === "night" ? "250,247,232" : "255,248,222";
    const disc = air.createRadialGradient(
      view.sunX,
      view.sunY,
      radius * 0.8,
      view.sunX,
      view.sunY,
      radius * 1.25,
    );
    disc.addColorStop(0, `rgba(${colour},1)`);
    disc.addColorStop(1, `rgba(${colour},0)`);
    air.globalAlpha = this.presence(view, view.sunX);
    air.fillStyle = disc;
    air.beginPath();
    air.arc(view.sunX, view.sunY, radius * 1.25, 0, 2 * Math.PI);
    air.fill();
  }

  private drawBirds2d(seconds: number) {
    const air = this.air2d;
    if (!air) return;
    const { width, height, unit, time } = this;
    const presence = this.presenceWhere(
      (view) => view.weather === "clear" && view.light !== "night",
    );
    if (!this.birds.length)
      this.birds = Array.from({ length: 4 }, () => ({
        x: Math.random() * width,
        y: 0.16 + 0.14 * Math.random(),
        speed: 16 + 8 * Math.random(),
        phase: Math.random() * 6,
        size: 0.7 + Math.random() * 0.5,
      }));
    air.strokeStyle = "rgba(38,46,62,0.75)";
    for (const bird of this.birds) {
      bird.x = (bird.x + bird.speed * seconds) % (width + 80);
      const x = bird.x - 40;
      const y = height * bird.y + 9 * Math.sin(time * 0.4 + bird.phase);
      const flap = Math.sin(time * (4 + bird.size) + bird.phase) * 3.4;
      const wing = 6 * bird.size * unit;
      const lift = 3 * bird.size;
      air.globalAlpha = presence(x);
      air.lineWidth = 1.35 * unit * bird.size;
      air.beginPath();
      air.moveTo(x - wing, y - flap);
      air.quadraticCurveTo(x - wing * 0.45, y - lift, x, y);
      air.quadraticCurveTo(x + wing * 0.45, y - lift, x + wing, y - flap);
      air.stroke();
    }
  }
}
