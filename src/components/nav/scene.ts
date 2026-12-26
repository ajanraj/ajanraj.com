import type { Light, Weather } from "@/components/painting/painter";

export interface SceneProps {
  /** Which name is selected, from the left. -1 on a page that is not in the navigation. */
  active: number;
  light: Light;
  weather: Weather;
  /** Nothing moves while the bar can't be seen. */
  paused: boolean;
}

/** What it is like outside. The amounts go from 0 to 1, so the weather can turn slowly. */
export interface Conditions {
  light: Light;
  mist: number;
  rain: number;
  snow: number;
  /** The visitor prefers reduced motion, so the scene is a picture. */
  still: boolean;
}

export interface Layout {
  width: number;
  /** The middle of each name, and of the selected one, from the left edge of the bar. */
  names: number[];
  at: number;
  /** Narrow windows get a simpler scene. */
  narrow: boolean;
  /** The space between the bar and the bottom and sides of the window, as far as scenes use it. */
  below: number;
  beside: number;
}

export interface SceneEngine {
  /** Puts everything where it belongs, at first and whenever the size changes. */
  place: (layout: Layout) => void;
  /** Sets off to another name. */
  travel: (layout: Layout) => void;
  /** Draws one frame, and tells whether something is on its way. */
  step: (seconds: number, time: number) => boolean;
}

export type CreateEngine = (
  root: HTMLElement,
  conditions: Conditions,
  signal: AbortSignal,
) => SceneEngine;

/** Swaying and drifting looks the same at half the frames. The paintings rest at this pace too. */
const RESTING_FRAME = 1 / 32;
const LONGEST_FRAME = 0.05;
/** Matches the breakpoint in the stylesheets. */
const NARROW = "(max-width: 539px)";
const MOST_BESIDE = 46;

/** Runs one scene: the only clock, and the only place that measures the bar. */
export class SceneRunner {
  private readonly engine: SceneEngine;
  private readonly conditions: Conditions;
  private readonly stop = new AbortController();
  private readonly sizes: ResizeObserver;
  private props: SceneProps | null = null;
  private layout: Layout | null = null;
  private density = 0;
  private frame = 0;
  private last = 0;
  private time = 0;
  private travelling = false;

  constructor(
    private readonly root: HTMLElement,
    create: CreateEngine,
    still: boolean,
  ) {
    this.conditions = { light: "night", mist: 0, rain: 0, snow: 0, still };
    this.engine = create(root, this.conditions, this.stop.signal);
    this.sizes = new ResizeObserver(this.resize);
    this.sizes.observe(root);
    window.addEventListener("resize", this.resize, { signal: this.stop.signal });
  }

  update(props: SceneProps) {
    const before = this.props;
    this.props = props;
    this.conditions.light = props.light;
    if (!before) this.resize();
    else if (this.layout && before.active !== props.active) {
      this.layout = this.measure(props);
      this.engine.travel(this.layout);
      this.travelling = true;
    }
    if (this.conditions.still) {
      if (before) this.draw();
    } else if (props.paused) this.rest();
    else if (!this.frame) this.wake();
  }

  dispose() {
    this.rest();
    this.sizes.disconnect();
    this.stop.abort();
  }

  /** Pictures that arrive later show up with the next frame, and a still scene has no next frame. */
  readonly draw = () => {
    this.turnWeather(Infinity);
    if (this.layout) this.engine.step(0, 2);
  };

  private readonly resize = () => {
    if (!this.props) return;
    const layout = this.measure(this.props);
    const { width, below, beside } = this.layout ?? {};
    const same = width === layout.width && below === layout.below && beside === layout.beside;
    // Zooming in, or another screen, can need sharper canvases of the same size.
    const density = window.devicePixelRatio;
    if ((same && density === this.density) || layout.width === 0) return;
    this.density = density;
    this.layout = layout;
    this.engine.place(layout);
    this.draw();
  };

  private measure({ active }: SceneProps): Layout {
    const box = this.root.getBoundingClientRect();
    const names = Array.from(this.root.parentElement?.querySelectorAll("a") ?? [], (link) => {
      const { left, width } = link.getBoundingClientRect();
      return left + width / 2 - box.left;
    });
    return {
      width: box.width,
      names,
      at: names[active] ?? box.width / 2,
      narrow: window.matchMedia(NARROW).matches,
      below: Math.max(0, window.innerHeight - box.bottom),
      beside: Math.min(MOST_BESIDE, Math.max(0, box.left)),
    };
  }

  private wake() {
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private rest() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private readonly tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const passed = (now - this.last) / 1000;
    // A little less, or a 60 Hz screen would skip two frames out of three.
    if (!this.travelling && passed < RESTING_FRAME - 0.004) return;
    // A hidden bar has no size yet.
    if (!this.layout) return;
    this.last = now;
    // After a pause, go on from there instead of catching up.
    const seconds = Math.min(passed, LONGEST_FRAME);
    this.time += seconds;
    this.turnWeather(seconds);
    this.travelling = this.engine.step(seconds, this.time);
  };

  private turnWeather(seconds: number) {
    const step = Math.min(1, seconds * 3);
    for (const kind of ["mist", "rain", "snow"] as const) {
      const goal = this.props?.weather === kind ? 1 : 0;
      const amount = this.conditions[kind] + (goal - this.conditions[kind]) * step;
      this.conditions[kind] = Math.abs(goal - amount) < 0.004 ? goal : amount;
    }
  }
}
