import {
  between,
  clamp,
  cloud,
  disc,
  drawBird,
  find,
  fit,
  glow,
  gradient,
  line,
  seeded,
  stamp,
  TAU,
  type Brush,
  type Stops,
} from "./canvas";
import type { CreateEngine, Layout } from "./scene";
import { clearness, drawFog, makeFalling } from "./weather";

/** One for each name in the navigation. */
export const STOPS = 5;
const HEIGHT = 92;
const RAILS = HEIGHT - 28.5;
/** The width of the drawing of the train, whose parts are measured in its units. */
const TRAIN = 126;
const CHIMNEY = 117;
const HEADLAMP = 121;
/** The middle of the train. Narrow bars leave out the last coach. */
const MIDDLE = { wide: 63, narrow: 82 };
export const DRIVING_WHEEL = 3.7;
const COATS = ["#e0584a", "#f0c050", "#6fa8e8", "#8fc98a", "#e8e2f4"];
const UMBRELLAS = ["#e0443b", "#ffd02e", "#4a8fe0", "#ef7fb0"];

/** A column of the northern lights, which is stamped side by side. */
const curtain = (stops: Stops) =>
  stamp(4, 64, (brush) => {
    brush.fillStyle = gradient(brush, [0, 0, 0, 64], stops);
    brush.fillRect(0, 0, 4, 64);
  });

export const createTrain: CreateEngine = (root, conditions) => {
  const train = find(root, ".train-engine", SVGElement);
  const rod = find(root, ".rod", SVGElement);
  const hills = find(root, ".train-hills", HTMLElement);
  const trees = find(root, ".train-trees", SVGElement);
  const farCanvas = find(root, ".train-far", HTMLCanvasElement);
  const nearCanvas = find(root, ".train-near", HTMLCanvasElement);
  const wheels = Array.from(root.querySelectorAll(".wheel"), (element) => ({
    element,
    radius: Number(element.getAttribute("data-radius")),
  }));
  const coaches = Array.from(root.querySelectorAll(".coach"), (element) => ({
    element,
    x: Number(element.getAttribute("data-x")),
  }));
  const lamps = Array.from(root.querySelectorAll<HTMLElement>(".train-lamp"), (element) => ({
    element,
    x: 0,
  }));
  const falling = makeFalling(47, conditions);
  const makeCurtains = () => [
    {
      column: curtain([
        [0, "rgba(150,120,255,0)"],
        [0.35, "rgba(120,190,255,0.35)"],
        [0.78, "rgba(90,255,190,0.85)"],
        [1, "rgba(90,255,190,0)"],
      ]),
      alpha: 0.52,
      top: -1,
      folds: 1,
      speed: 0.22,
    },
    {
      column: curtain([
        [0, "rgba(255,120,210,0)"],
        [0.6, "rgba(190,120,255,0.6)"],
        [1, "rgba(120,200,255,0)"],
      ]),
      alpha: 0.42,
      top: -10,
      folds: 1.7,
      speed: -0.17,
    },
  ];

  let curtains: ReturnType<typeof makeCurtains> | undefined;
  let far: Brush;
  let near: Brush;
  let layout: Layout;
  let unit = 1;
  let middle = MIDDLE.wide;
  let x = 0;
  let goal = 0;
  let speed = 0;
  let rolled = 0;
  /** How far the couplings are stretched, from -1 to 1. */
  let slack = 0;
  let sincePuff = 0;
  let nextIdlePuff = 0;
  /** From a part of the train to its place in the bar. */
  const on = (part: number) => x + (part - middle) * unit;

  const random = seeded(9);
  const mist = Array.from({ length: 7 }, (_, i) => ({
    across: i / 7,
    y: 50 + random() * 18,
    radius: 34 + random() * 30,
    speed: 3 + random() * 4,
  }));
  const birds = Array.from({ length: 4 }, (_, i) => ({
    behind: i * 13 + random() * 4,
    y: (i % 2 ? 5 : 0) + random() * 3,
    phase: random() * TAU,
  }));
  const cottages = Array.from({ length: 20 }, () => ({
    across: 0.03 + random() * 0.94,
    y: 46 + random() * 12,
    phase: random() * TAU,
    size: 0.55 + random() * 0.5,
  }));
  const people = Array.from({ length: 9 }, (_, i) => ({
    stop: 1 + (i % 4),
    along: random() * 14,
    height: 6.2 + random() * 2.2,
    coat: COATS[i % COATS.length],
    umbrella: i % 4 === 3 ? null : UMBRELLAS[i % UMBRELLAS.length],
    phase: random() * TAU,
  }));
  const steam: {
    x: number;
    y: number;
    across: number;
    up: number;
    radius: number;
    growth: number;
    alpha: number;
    age: number;
    lasts: number;
  }[] = [];

  function puff(size: number, alpha: number, up = between(-26, -17)) {
    steam.push({
      x: on(CHIMNEY) + between(-1, 1),
      y: RAILS - 22.5 * unit,
      across: between(-3, 3) + speed * 0.12,
      up,
      radius: 2.4 * size,
      growth: between(8, 12) * size,
      alpha,
      age: 0,
      lasts: between(1.1, 1.7),
    });
  }

  /** Steam from the cylinders, as it sets off. */
  function hiss() {
    for (let i = 0; i < 9; i++) {
      steam.push({
        x: on(112),
        y: RAILS - 3,
        across: between(-26, 30),
        up: between(-6, 1),
        radius: 2,
        growth: between(9, 14),
        alpha: 0.34,
        age: 0,
        lasts: between(0.6, 1.1),
      });
    }
  }

  function moveTrain() {
    train.style.transform = `translateX(${(x - middle * unit).toFixed(2)}px)`;
    train.toggleAttribute("data-reversing", speed < -6);
    for (const { element, radius } of wheels) {
      const angle = ((rolled / unit / radius) * 360) / TAU;
      element.setAttribute("transform", `rotate(${(angle % 360).toFixed(1)})`);
    }
    const turn = rolled / unit / DRIVING_WHEEL;
    rod.setAttribute(
      "transform",
      `translate(${(Math.cos(turn) * 2).toFixed(2)} ${(Math.sin(turn) * 2).toFixed(2)})`,
    );
    coaches.forEach((coach, i) => {
      const sway = Math.abs(speed) > 8 ? Math.sin(rolled / 8 + i * 2) * 0.28 : 0;
      const lag = slack * (2 - i);
      coach.element.setAttribute(
        "transform",
        `translate(${(coach.x - lag).toFixed(2)} ${sway.toFixed(2)})`,
      );
    });
    // The hills slide by slower than the trees.
    const along = x / layout.width - 0.5;
    hills.style.transform = `translateX(${(along * -22).toFixed(2)}px)`;
    trees.style.transform = `translateX(${(along * -62).toFixed(2)}px)`;
    lamps.forEach(({ element }, i) => {
      element.toggleAttribute("data-lit", Math.abs(goal - x) < 70 && layout.names[i] === layout.at);
    });
  }

  /** Speeds up, slows down in time, and reverses when it has to go back. */
  function drive(seconds: number) {
    const distance = goal - x;
    const top = layout.narrow ? 210 : 310;
    const wanted = clamp(distance * 2.6, -top, top);
    const change = clamp(wanted - speed, -540 * seconds, 430 * seconds);
    speed += change;
    const moved = speed * seconds;
    x += moved;
    rolled += moved;
    if (seconds > 0) {
      const push = clamp(change / seconds / 430, -1, 1) * 1.2;
      slack += (push - slack) * Math.min(1, seconds * 9);
    }
    for (sincePuff += Math.abs(moved); sincePuff > 6.5; sincePuff -= 6.5)
      puff(between(0.8, 1.15), 0.42);
    if (Math.abs(distance) < 0.4 && Math.abs(speed) < 4) stop();
    moveTrain();
  }

  function stop() {
    x = goal;
    speed = 0;
    slack = 0;
  }

  function drawNorthernLights(time: number) {
    const clear = clearness(conditions);
    if (clear < 0.03) return;
    curtains ??= makeCurtains();
    far.globalCompositeOperation = "screen";
    for (const { column, alpha, top, folds, speed: drift } of curtains) {
      for (let left = 0; left < layout.width; left += 4) {
        const u = left / layout.width;
        const wave =
          Math.sin(u * 7 * folds + time * drift * 3) +
          0.6 * Math.sin(u * 17 * folds - time * drift * 5);
        const bright =
          0.5 + 0.5 * Math.sin(u * 11 * folds + time * drift * 4 + Math.sin(u * 31 + time * 0.6));
        far.globalAlpha = alpha * (0.25 + 0.75 * bright) * clear;
        far.drawImage(column, left, top + wave * 4 - 6 * bright, 4, 38 + 7 * bright);
      }
    }
    far.globalCompositeOperation = "source-over";
    far.globalAlpha = 1;
  }

  function drawCottages(time: number) {
    const shift = (0.5 - x / layout.width) * 34;
    far.fillStyle = "#ffd27a";
    for (const { across, y, phase, size } of cottages) {
      const left = across * layout.width + shift;
      far.globalAlpha = 0.55 + 0.35 * Math.sin(time * 0.9 + phase);
      far.fillRect(left, y, 1.5 * size, 1.7 * size);
      glow(far, "warm", left + 0.6, y + 0.7, 4 * size, 0.4);
    }
    far.globalAlpha = 1;
  }

  /** People wait at the stops, and wave when the train comes by. */
  function drawPeople(time: number, night: boolean) {
    far.lineCap = "round";
    for (const person of people) {
      if (layout.narrow && person.along > 7) continue;
      const left = lamps[person.stop].x + 4 + person.along;
      if (Math.abs(left - x) < (TRAIN - middle) * unit + 3) continue;
      const waving = speed !== 0 && Math.abs(left - x) < 95;
      const feet = RAILS - 1 - (waving ? Math.abs(Math.sin(time * 7 + person.phase)) * 1.3 : 0);
      const head = feet - person.height;
      far.globalAlpha = night ? 0.85 : 1;
      far.fillStyle = person.coat;
      far.beginPath();
      far.moveTo(left - 1.5, feet);
      far.lineTo(left - 1.1, head + 2.4);
      far.quadraticCurveTo(left, head + 1.5, left + 1.1, head + 2.4);
      far.lineTo(left + 1.5, feet);
      far.fill();
      far.fillStyle = "#f0c7a4";
      disc(far, left, head + 0.9, 1.15);
      far.strokeStyle = person.coat;
      far.lineWidth = 0.8;
      if (waving)
        line(
          far,
          left + 0.8,
          head + 3,
          left + 2.6,
          head + 0.6 - Math.sin(time * 13 + person.phase),
        );
      else line(far, left + 0.8, head + 3, left + 1.9, head + 5);
      if (conditions.rain < 0.05 || !person.umbrella) continue;
      const size = 3.6 * conditions.rain;
      const pole = left + 1.2;
      far.strokeStyle = "#2a2438";
      far.lineWidth = 0.5;
      line(far, pole, head + 3, pole, head - 2.7);
      far.fillStyle = person.umbrella;
      far.beginPath();
      far.moveTo(pole - size, head - 1.2);
      far.quadraticCurveTo(pole, head - 1.2 - size * 1.5, pole + size, head - 1.2);
      far.fill();
    }
    far.globalAlpha = 1;
  }

  /** The lit windows shimmer in the water below the arches. */
  function drawWindowLight(time: number) {
    far.fillStyle = "#ffcf7a";
    for (const coach of coaches.slice(layout.narrow ? 1 : 0)) {
      for (let i = 0; i < 5; i++) {
        const window = on(coach.x + 5 + i * 6.2);
        for (let row = 0; row < 6; row++) {
          const length =
            (1.6 + row * 0.55) * (0.6 + 0.4 * Math.sin(time * 3 + i * 1.7 + row * 2.1));
          far.globalAlpha =
            (0.62 - 0.085 * row) * (0.65 + 0.35 * Math.sin(time * 4.3 + i * 2.3 + row));
          const wobble = Math.sin(time * 2.2 + row * 1.3 + i) * 1.2;
          far.fillRect(window - length + wobble, HEIGHT - 23 + row * 3.4, length * 2, 1.1);
        }
      }
    }
    far.globalAlpha = 1;
  }

  function drawFar(time: number, night: boolean, moving: boolean) {
    const { width } = layout;
    far.clearRect(0, 0, width, HEIGHT);
    if (night) {
      drawNorthernLights(time);
      drawCottages(time);
    }
    drawPeople(time, night);
    const thickness = (night ? 0.16 : 0.24) * (1 + conditions.mist * 2.4 + conditions.rain * 0.6);
    for (const bank of mist) {
      const x = ((bank.across * (width + 140) + time * bank.speed) % (width + 140)) - 70;
      const diameter = 2 * bank.radius * (1 + conditions.mist * 0.35);
      cloud(
        far,
        "soft",
        x,
        bank.y,
        diameter * 2.1,
        diameter * 0.42,
        thickness,
        moving && (conditions.mist === 0 || conditions.mist === 1),
      );
    }
    if (night) return drawWindowLight(time);
    if (clearness(conditions) < 0.5) return;
    const first = ((time * 17) % (width + 260)) - 90;
    for (const bird of birds) {
      const y = 8 + bird.y + bird.behind * 0.12 + Math.sin(time * 0.8) * 2;
      const flap = Math.sin(time * 7 + bird.phase);
      drawBird(
        far,
        first - bird.behind,
        y,
        0.62,
        flap,
        conditions.light === "day" ? "#33485a" : "#4a3a35",
      );
    }
  }

  function drawNear(seconds: number, time: number, night: boolean) {
    const { width } = layout;
    near.clearRect(0, 0, width, HEIGHT);
    if (night) glow(near, "warm", on(HEADLAMP), RAILS - 11 * unit, 10, 0.5);
    for (let i = steam.length - 1; i >= 0; i--) {
      const cloud = steam[i];
      cloud.age += seconds;
      const age = cloud.age / cloud.lasts;
      if (age > 1) {
        steam.splice(i, 1);
        continue;
      }
      cloud.x += (cloud.across - 9 * age) * seconds;
      cloud.across *= 1 - seconds * 1.6;
      cloud.y += cloud.up * seconds;
      cloud.up *= 1 - seconds * 0.7;
      cloud.radius += cloud.growth * seconds;
      const alpha = cloud.alpha * (1 - age) * Math.min(1, age * 9) * (night ? 1.5 : 2.2);
      glow(near, "soft", cloud.x, cloud.y, cloud.radius * 1.6, alpha);
    }
    if (conditions.rain > 0.02) {
      // Drops bounce off the wall.
      near.fillStyle = "#eaf3ff";
      for (let i = 0; i < 20; i++) {
        const beat = time * 2.6 + i * 0.31;
        const age = beat % 1;
        const left = (Math.sin(i * 71.3 + Math.floor(beat) * 29.7) * 0.5 + 0.5) * width;
        near.globalAlpha = (1 - age) * 0.8 * conditions.rain;
        for (const side of [-3, 3])
          near.fillRect(left + side * age, RAILS - Math.sin(age * Math.PI) * 3, 0.9, 0.9);
      }
      near.globalAlpha = 1;
    }
    drawFog(near, width, HEIGHT - 16, time, conditions.mist * (night ? 0.26 : 0.5), seconds > 0);
    falling(near, [0, 0, width, HEIGHT], seconds, time);
  }

  /** The train never sticks out of the bar. */
  const reachable = (at: number) => {
    const half = (TRAIN - middle) * unit + 4;
    return clamp(at, half, layout.width - half);
  };

  return {
    place(next) {
      layout = next;
      unit = train.getBoundingClientRect().width / TRAIN;
      far = fit(farCanvas, next.width, HEIGHT);
      near = fit(nearCanvas, next.width, HEIGHT);
      middle = next.narrow ? MIDDLE.narrow : MIDDLE.wide;
      const cell = next.names.length > 1 ? next.names[1] - next.names[0] : 0;
      lamps.forEach((lamp, i) => {
        lamp.x = (next.names[i] ?? 0) - cell * 0.42;
        lamp.element.style.left = `${lamp.x}px`;
      });
      steam.length = 0;
      goal = reachable(next.at);
      stop();
      moveTrain();
    },
    travel(next) {
      layout = next;
      goal = reachable(next.at);
      if (conditions.still || goal === x) {
        rolled += goal - x;
        stop();
        moveTrain();
      } else if (Math.abs(speed) < 20 && Math.abs(goal - x) > 1) {
        hiss();
        for (let i = 0; i < 4; i++) puff(1.35, 0.5, between(-40, -24));
      }
    },
    step(seconds, time) {
      const night = conditions.light === "night";
      if (x !== goal) drive(seconds);
      else if ((nextIdlePuff -= seconds) < 0) {
        nextIdlePuff = between(0.35, 0.6);
        puff(0.7, 0.26, between(-13, -9));
      }
      drawFar(time, night, seconds > 0);
      drawNear(seconds, time, night);
      return x !== goal;
    },
  };
};
