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
  TAU,
  type Brush,
} from "./canvas";
import { moonPhase } from "./moon";
import type { CreateEngine, Layout } from "./scene";
import { clearness, cover, drawFog, makeFalling } from "./weather";

const HEIGHT = 76;
/** Where the water begins. */
const SEA = 56;
/** The painting is this wide. The lamp of its lighthouse is here. */
const PAINTING = 620;
const LAMP = { x: 555.5, y: 6 };
const BULBS = ["#ffd98a", "#ff7d6b", "#ffd98a", "#8fd0ff", "#ffd98a", "#a6e08a"];
/** The posts of the bulbs along the harbour arm, on both sides of the lighthouse. */
const STRINGS = [
  [516, 544],
  [566, 589],
  [589, 614],
];

interface Spring {
  x: number;
  speed: number;
  goal: number;
}

function pull(spring: Spring, stiffness: number, damping: number, seconds: number) {
  const force = stiffness ** 2 * (spring.goal - spring.x) - 2 * stiffness * damping * spring.speed;
  spring.speed += force * seconds;
  spring.x += spring.speed * seconds;
}

export const createSea: CreateEngine = (root, conditions, signal) => {
  const canvas = find(root, "canvas", HTMLCanvasElement);
  const painting = find(root, ".sea-painting", HTMLElement);
  const hull = new Path2D("M12.3 1.5h1.1V22h-1.1zM2 21.5q11 2 22.5 0-1.5 5-4.5 5H6.5q-3 0-4.5-5z");
  const mainsail = new Path2D("M14.2 2.5Q22.5 11 22 19.2q-4-1.5-7.8-.4z");
  const jib = new Path2D("M11.6 5Q5 12 4.2 19.2q3.7-1.4 7.4-.5z");
  const falling = makeFalling(31, conditions);
  const phase = moonPhase(new Date());

  let brush: Brush;
  let layout: Layout;
  /** Where the painting starts, as narrow bars only show a part of it. */
  let shift = 0;
  const moon: Spring = { x: 0, speed: 0, goal: 0 };
  const sail: Spring = { x: 0, speed: 0, goal: 0 };

  const random = seeded(5);
  /** Every row of the reflection follows the moon a little later than the one above it. */
  const rows = Array.from({ length: 8 }, (_, i) => ({
    x: 0,
    y: SEA + 1.5 + i * 2.4,
    speed: 9 - i * 0.85,
  }));
  const reflection = Array.from({ length: 62 }, (_, i) => ({
    row: i % 8,
    offset: (random() + random() + random() - 1.5) / 1.5,
    length: 3 + random() * 8,
    speed: 1 + random() * 2.6,
    phase: random() * TAU,
  }));
  const glints = Array.from({ length: 40 }, () => ({
    across: random(),
    y: SEA + 2 + random() * 17,
    length: 4 + random() * 12,
    speed: 0.5 + random() * 1.4,
    phase: random() * TAU,
  }));
  const stars = Array.from({ length: 34 }, () => ({
    across: random(),
    y: 3 + random() * 30,
    size: 0.45 + random() * 0.7,
    speed: 0.8 + random() * 2.4,
    phase: random() * TAU,
  }));
  const gulls = Array.from({ length: 3 }, (_, i) => ({
    across: random(),
    y: 9 + i * 6,
    speed: 9 + random() * 8,
    size: 0.7 + random() * 0.35,
    phase: random() * TAU,
  }));

  let shootingStar: { x: number; y: number; age: number } | null = null;
  let nextShootingStar = 3;
  let dolphin: { x: number; direction: number; age: number; out: boolean; in: boolean } | null =
    null;
  const splashes: { x: number; y: number; across: number; down: number }[] = [];
  let pointed: number | null = null;

  root.parentElement?.addEventListener(
    "pointerover",
    ({ target, pointerType }) => {
      const link = target instanceof Element ? target.closest("a") : null;
      if (!link || pointerType !== "mouse") return void (pointed = null);
      const { left, width } = link.getBoundingClientRect();
      pointed = left + width / 2 - root.getBoundingClientRect().left;
    },
    { signal },
  );
  root.parentElement?.addEventListener("pointerleave", () => (pointed = null), { signal });

  function drawStars(seconds: number, time: number) {
    const clear = clearness(conditions);
    if (clear < 0.02) return;
    brush.fillStyle = "#fff";
    for (const star of stars) {
      const x = star.across * layout.width;
      const awayFromMoon = clamp(Math.abs(x - moon.x) / 46, 0, 1);
      const twinkle = 0.35 + 0.65 * Math.max(0, Math.sin(time * star.speed + star.phase));
      brush.globalAlpha = twinkle * awayFromMoon * clear;
      disc(brush, x, star.y, star.size);
    }
    brush.globalAlpha = 1;
    nextShootingStar -= seconds;
    if (nextShootingStar < 0) {
      shootingStar = { x: between(0.25, 0.85) * layout.width, y: between(2, 9), age: 0 };
      nextShootingStar = between(6, 12);
    }
    if (!shootingStar || clear < 0.8) return;
    shootingStar.age += seconds * 1.5;
    const { age } = shootingStar;
    const x = shootingStar.x - age * 95;
    const y = shootingStar.y + age * 22;
    brush.strokeStyle = gradient(
      brush,
      [x, y, x + 34, y - 8],
      [
        [0, `rgba(255,255,255,${Math.sin(Math.min(1, age) * Math.PI)})`],
        [1, "rgba(255,255,255,0)"],
      ],
    );
    brush.lineWidth = 1.3;
    line(brush, x, y, x + 34, y - 8);
    if (age > 1) shootingStar = null;
  }

  function drawClouds(time: number, night: boolean, moving: boolean) {
    const span = layout.width + 200;
    for (let i = 0; i < 4; i++) {
      const x = ((i * 0.27 * layout.width + time * (3.5 + i * 0.9)) % span) - 100;
      const height = 20 + i * 3;
      cloud(
        brush,
        night ? "cool" : "soft",
        x,
        9 + i * 5.5,
        height * 6.8,
        height,
        night ? 0.13 : 0.3,
        moving,
      );
    }
  }

  /** Seaside bulbs along the harbour arm, with their light on the water. */
  function drawBulbs(time: number, night: boolean) {
    brush.strokeStyle = night ? "#0b1530" : "#3b2a26";
    STRINGS.forEach(([from, to], string) => {
      const start = from + shift;
      const end = to + shift;
      brush.lineWidth = 1;
      line(brush, start, 55, start, 44);
      line(brush, end, 55, end, 44);
      brush.lineWidth = 0.6;
      brush.beginPath();
      brush.moveTo(start, 44.5);
      brush.quadraticCurveTo((start + end) / 2, 51, end, 44.5);
      brush.stroke();
      for (let bulb = 1; bulb < 5; bulb++) {
        const along = bulb / 5;
        const x = start + (end - start) * along;
        const y = 44.5 + 13 * along * (1 - along);
        const bright = night ? 0.7 + 0.3 * Math.sin(time * 2.2 + string * 3 + bulb * 1.7) : 0.9;
        brush.fillStyle = BULBS[(string * 4 + bulb) % BULBS.length];
        if (night) {
          brush.globalAlpha = bright * 0.3;
          disc(brush, x, y, 3.6);
          brush.globalAlpha = bright * 0.35;
          const length = 2 + Math.sin(time * 3 + bulb + string);
          for (const row of [71, 73.6]) brush.fillRect(x - length, row, length * 2, 0.9);
        }
        brush.globalAlpha = bright;
        disc(brush, x, y, 1.15);
      }
    });
    brush.globalAlpha = 1;
  }

  /** It turns once every nine seconds, and flares when it points at you. By day it is on in bad weather. */
  function drawBeam(time: number, night: boolean) {
    const strength = night
      ? 1 + conditions.mist * 0.7 + conditions.rain * 0.35
      : (1 - clearness(conditions)) * 1.2;
    if (strength < 0.03) return;
    const x = LAMP.x + shift;
    const turn = (time * TAU) / 9;
    const sideways = Math.cos(turn);
    const end = x + 430 * sideways;
    const spread = 430 * Math.abs(sideways);
    const color = night ? "255,226,160" : "255,240,196";
    brush.fillStyle = gradient(
      brush,
      [x, 0, end, 0],
      [
        [0, `rgba(${color},${Math.min(0.92, 0.5 * strength) * Math.sqrt(Math.abs(sideways))})`],
        [1, `rgba(${color},0)`],
      ],
    );
    brush.beginPath();
    brush.moveTo(x, LAMP.y - 1);
    brush.lineTo(end, LAMP.y - 3 - spread * 0.03);
    brush.lineTo(end, LAMP.y + 7 + spread * 0.055);
    brush.lineTo(x, LAMP.y + 1);
    brush.fill();
    const flare = Math.max(0, Math.sin(turn)) ** 8;
    glow(brush, "warm", x, LAMP.y, 9 + flare * 22, 0.85 * strength);
    glow(brush, "soft", x, LAMP.y, 3 + flare * 4, strength);
  }

  function drawWater(time: number, night: boolean) {
    const { width } = layout;
    brush.lineCap = "round";
    brush.strokeStyle = night ? "#9dbcf0" : "#fff6dd";
    brush.lineWidth = 0.9;
    for (const glint of glints) {
      const bright = Math.sin(time * glint.speed + glint.phase);
      if (bright < 0.1) continue;
      brush.globalAlpha = bright * (night ? 0.2 : 0.34);
      const x = ((glint.across * width + time * 3) % (width + 20)) - 10;
      line(brush, x - glint.length / 2, glint.y, x + glint.length / 2, glint.y);
    }

    brush.strokeStyle = night ? "#fff3d2" : conditions.light === "day" ? "#fffef2" : "#fff0bd";
    brush.lineWidth = 1.25;
    const visible = (conditions.light === "day" ? 0.75 : 1) * (1 - cover(conditions) * 0.8);
    for (const shard of reflection) {
      const row = rows[shard.row];
      const bright = 0.5 + 0.5 * Math.sin(time * shard.speed + shard.phase);
      const wobble = Math.sin(time * 1.4 + shard.row * 0.9) * (0.5 + shard.row * 0.22);
      const x = row.x + shard.offset * (4 + shard.row * 2.6) + wobble;
      const length = shard.length * (0.5 + 0.5 * bright);
      brush.globalAlpha = (0.25 + 0.75 * bright) * (1 - Math.abs(shard.offset) * 0.55) * visible;
      line(brush, x - length / 2, row.y, x + length / 2, row.y);
    }

    // A little light under the name being pointed at.
    if (pointed !== null) {
      brush.strokeStyle = "#fff3d2";
      for (let i = 0; i < 9; i++) {
        brush.globalAlpha = 0.6 * (0.5 + 0.5 * Math.sin(time * 2.4 + i * 1.9));
        const length = 3 + (i % 3) * 3;
        const x = pointed + Math.sin(i * 4.1) * 13;
        const y = SEA + 2 + i * 1.9;
        line(brush, x - length / 2, y, x + length / 2, y);
      }
    }

    if (conditions.rain > 0.02) {
      brush.strokeStyle = "#eaf3ff";
      brush.lineWidth = 0.7;
      for (let i = 0; i < 16; i++) {
        const beat = time * 1.3 + i * 0.37;
        const age = beat % 1;
        const turn = Math.floor(beat);
        brush.globalAlpha = (1 - age) * 0.75 * conditions.rain;
        brush.beginPath();
        brush.ellipse(
          (Math.sin(i * 91.7 + turn * 37.3) * 0.5 + 0.5) * width,
          SEA + 4 + (Math.sin(i * 17.1 + turn * 53.9) * 0.5 + 0.5) * 14,
          1 + age * 6,
          0.4 + age * 1.7,
          0,
          0,
          TAU,
        );
        brush.stroke();
      }
    }
    brush.globalAlpha = 1;
  }

  function drawMoon(y: number) {
    const bright = 1 - cover(conditions);
    const { x } = moon;
    glow(brush, "cool", x, y, 44 + 12 * conditions.mist, 0.55);
    glow(brush, "soft", x, y, 17 + 7 * (1 - bright), 0.75 * (0.35 + 0.65 * bright));
    brush.globalAlpha = bright;
    brush.fillStyle = "#5a719e";
    disc(brush, x, y, 8);
    // From the lit edge to the line between light and dark, and back.
    const growing = phase < 0.5 ? 1 : -1;
    const shade = growing * Math.cos(TAU * phase);
    brush.fillStyle = "#fff7e0";
    brush.beginPath();
    for (const side of [growing, shade]) {
      for (let i = 0; i <= 40; i++) {
        const angle = ((side === growing ? i : 40 - i) / 40 - 0.5) * Math.PI;
        brush.lineTo(x + side * Math.cos(angle) * 8, y + Math.sin(angle) * 8);
      }
    }
    brush.fill();
    brush.fillStyle = "#d9cfb466";
    disc(brush, x - 2.4, y - 1.8, 1.7);
    disc(brush, x + 1.8, y + 1.6, 2);
    disc(brush, x + 2.6, y - 2.9, 1.1);
    disc(brush, x - 1.4, y + 3.4, 1.2);
    brush.globalAlpha = 1;
  }

  function drawSun(y: number, time: number) {
    const bright = 1 - cover(conditions);
    const day = conditions.light === "day";
    glow(brush, "sun", moon.x, y, day ? 34 : 46, 0.9 * (0.4 + 0.6 * bright));
    brush.globalAlpha = bright;
    brush.fillStyle = day ? "#fffdf0" : "#fffbe2";
    disc(brush, moon.x, y, 8);
    brush.globalAlpha = 1;
    if (clearness(conditions) < 0.5) return;
    for (const gull of gulls) {
      const x = ((gull.across * layout.width + time * gull.speed) % (layout.width + 60)) - 30;
      const gliding = Math.sin(time * 0.6 + gull.phase) < -0.2;
      const flap = Math.sin(time * (5 + gull.size) + gull.phase) * (gliding ? 0.15 : 1);
      const height = gull.y + Math.sin(time * 0.7 + gull.phase) * 3;
      drawBird(brush, x, height, gull.size, flap, "#3a3b52");
    }
  }

  function splash(x: number) {
    for (let i = 0; i < 14; i++) {
      splashes.push({
        x: x + between(-4, 4),
        y: SEA + 7,
        across: between(-22, 22),
        down: between(-46, -14),
      });
    }
  }

  function drawDolphin(seconds: number, night: boolean) {
    if (dolphin) {
      dolphin.age += seconds;
      const age = Math.min(1, Math.max(0, dolphin.age));
      const { direction } = dolphin;
      const x = dolphin.x + direction * (age - 0.5) * 46;
      const y = SEA + 9 - Math.sin(age * Math.PI) * 25;
      if (!dolphin.out && dolphin.age > 0.06) {
        dolphin.out = true;
        splash(x);
      }
      if (!dolphin.in && dolphin.age > 0.9) {
        dolphin.in = true;
        splash(x);
      }
      const back = night ? "#2c4a86" : "#46627f";
      brush.save();
      brush.beginPath();
      brush.rect(0, 0, layout.width, SEA + 8);
      brush.clip();
      brush.translate(x, y);
      brush.rotate(Math.atan2(-Math.cos(age * Math.PI) * 25 * Math.PI, 46 * direction));
      if (direction < 0) brush.scale(1, -1);
      brush.fillStyle = gradient(
        brush,
        [0, -4, 0, 4],
        [
          [0, night ? "#8fb0ea" : "#6f8fb0"],
          [0.5, back],
          [1, night ? "#b9cdf2" : "#e8eef2"],
        ],
      );
      brush.fill(
        new Path2D(
          "M13 1.2Q10.5-.8 8.5-1.8 4-4.8-1-3.6-7-2.2-10-.4L-14.5-3.6Q-13 0-14 3.6L-9.5 1Q-2 4.2 5 3 9 2.2 13 1.2Z",
        ),
      );
      brush.fillStyle = back;
      brush.fill(new Path2D("M1.5-3.8Q-1.5-8-4.5-7.2-3-5-3-3ZM4 2Q2 6-1 6.2 0 3.5 1 2.2Z"));
      brush.fillStyle = "#0d1730";
      disc(brush, 8.2, -0.4, 0.6);
      brush.restore();
      if (dolphin.age > 1.1) dolphin = null;
    }
    brush.fillStyle = "#eaf4ff";
    brush.globalAlpha = 0.85;
    for (let i = splashes.length - 1; i >= 0; i--) {
      const drop = splashes[i];
      drop.down += 120 * seconds;
      drop.x += drop.across * seconds;
      drop.y += drop.down * seconds;
      if (drop.y > SEA + 9) splashes.splice(i, 1);
      else disc(brush, drop.x, drop.y, 0.8);
    }
    brush.globalAlpha = 1;
  }

  function drawBoat(time: number, night: boolean) {
    const rough = 1 + conditions.rain * 1.5 + conditions.snow * 0.3;
    const y = SEA + 10 + Math.sin(time * (1.7 + conditions.rain * 0.5)) * 1.1 * rough;
    const roll =
      Math.sin(time * (1.25 + conditions.rain * 0.6)) * 3 * rough - clamp(sail.speed / 14, -7, 7);
    if (night) drawLantern(y, time);

    // Keep the boat and the water in one layer. It rolls about the middle of its hull.
    const size = layout.narrow ? 0.66 : 0.86;
    brush.save();
    brush.translate(sail.x, y);
    brush.rotate((roll * Math.PI) / 180);
    brush.scale(size, size);
    brush.translate(-13, -24);
    brush.fillStyle = night ? "#0c1731" : "#51302b";
    brush.fill(hull);
    brush.fillStyle = night ? "#e9eefb" : "#fffdf4";
    brush.fill(mainsail);
    brush.fillStyle = night ? "#b9c8e6" : conditions.light === "day" ? "#e8573f" : "#f1c9a0";
    brush.fill(jib);
    if (night) {
      brush.fillStyle = "#ffd27a";
      disc(brush, 23, 19.5, 1.3);
    }
    brush.restore();
  }

  function drawLantern(y: number, time: number) {
    // The lantern and its light on the water.
    glow(brush, "warm", sail.x + 9, y - 5, 9, 0.55);
    brush.strokeStyle = "#ffd27a";
    brush.lineWidth = 1.25;
    for (let i = 0; i < 3; i++) {
      brush.globalAlpha = 0.55 - 0.1 * i;
      const length = 5 - i + Math.sin(time * 3 + i) * 1.4;
      const row = y + 4 + i * 2.2;
      line(brush, sail.x + 9 - length / 2, row, sail.x + 9 + length / 2, row);
    }
    brush.globalAlpha = 1;
  }

  function aim() {
    moon.goal = layout.at;
    const cell = layout.names.length > 1 ? layout.names[1] - layout.names[0] : 100;
    const room = layout.width - (layout.narrow ? 10 : 80);
    // Between two names, on the near side of the harbour.
    sail.goal = layout.at + cell * (layout.at + cell > room ? -0.57 : 0.57);
  }

  function arrive() {
    for (const spring of [moon, sail]) {
      spring.x = spring.goal;
      spring.speed = 0;
    }
    for (const row of rows) row.x = moon.goal;
  }

  return {
    place(next) {
      layout = next;
      brush = fit(canvas, next.width, HEIGHT);
      // On narrow bars the lighthouse stays just outside, where it would cover the last name.
      shift = next.narrow ? Math.min(0, Math.max(next.width - 540, -116)) : next.width - PAINTING;
      painting.style.transform = `translateX(${shift}px)`;
      aim();
      arrive();
    },
    travel(next) {
      const from = moon.x;
      layout = next;
      aim();
      if (conditions.still) return arrive();
      const direction = Math.sign(moon.goal - from) || 1;
      dolphin = {
        x: clamp(
          (from + moon.goal) / 2 + direction * 14,
          34,
          next.width - (next.narrow ? 40 : 190),
        ),
        direction,
        age: -0.25,
        out: false,
        in: false,
      };
    },
    step(seconds, time) {
      const night = conditions.light === "night";
      pull(moon, 5.2, 1, seconds);
      pull(sail, 1.5, 1.1, seconds);
      for (const row of rows) row.x += (moon.x - row.x) * Math.min(1, seconds * row.speed);

      brush.clearRect(0, 0, layout.width, HEIGHT);
      if (night) drawStars(seconds, time);
      drawClouds(time, night, seconds > 0);
      drawBulbs(time, night);
      drawBeam(time, night);
      drawWater(time, night);
      // Lower towards the ends of the bar, and a little higher on its way.
      const middle = layout.width / 2;
      const y =
        14 + 3.5 * ((moon.x - middle) / middle) ** 2 - clamp(Math.abs(moon.speed) / 500, 0, 1) * 4;
      if (night) drawMoon(y);
      else drawSun(y, time);
      drawDolphin(seconds, night);
      drawFog(
        brush,
        layout.width,
        SEA + 2,
        time,
        conditions.mist * (night ? 0.3 : 0.62),
        seconds > 0,
      );
      falling(brush, [0, 0, layout.width, HEIGHT], seconds, time);
      drawBoat(time, night);
      return Math.abs(moon.speed) > 2 || Math.abs(sail.speed) > 4 || dolphin !== null;
    },
  };
};
