import {
  between,
  clamp,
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
import {
  drawFlower,
  loadFlowers,
  type FlowerArt,
  type RoundFlower,
  type TallFlower,
} from "./flowers";
import type { CreateEngine, Layout } from "./scene";
import { LEGS } from "./sheep";
import { clearness, drawFog, makeFalling } from "./weather";

/** From back to front, and how much each one moves along when the visitor goes to another page. */
export const LAYERS = ["far", "mid", "near"] as const;
const DEPTH = [0.22, 0.6, 1];
/** The countryside is wider than the bar, which shows a part of it. */
const WORLD = 800;
const HEIGHT = 96;
/** The flowers and butterflies have this much room above the bar. */
const ABOVE = 92;
const FLOOR = ABOVE + HEIGHT;

const HEDGE: TallFlower[] = [
  "fern",
  "lavender",
  "leaf",
  "foxglove",
  "bluebell",
  "leaf",
  "wheat",
  "allium",
  "fern",
  "lavender",
  "foxglove",
  "leaf",
];
const BLOOMS: RoundFlower[] = [
  "poppy",
  "daisy",
  "peony",
  "cornflower",
  "buttercup",
  "cosmos",
  "daisy",
  "ranunculus",
  "anemone",
  "poppy",
  "daisy",
  "rudbeckia",
  "peony",
  "cornflower",
  "buttercup",
  "cosmos",
];
const PETALS = ["#f79db9", "#ffd9e2", "#ef5138", "#fff", "#a98bf2", "#ffd34d", "#7fa8ff"];
const STEMS = { night: "#2c7a63", golden: "#6d9a3c", day: "#4fa445" };

interface Growing {
  x: number;
  phase: number;
  /** 0 is a small flower, 1 one in full bloom, and below 0 it still has to come up. */
  bloom: number;
  speed: number;
  /** How far the pointer pushes it aside. */
  pushed: number;
  /** Seconds until it comes up. */
  wait: number;
  /** Its height when small, and what it gains in bloom. */
  height: number;
  gain: number;
}
interface Tall extends Growing {
  kind: TallFlower;
  mirrored: boolean;
}
interface Round extends Growing {
  kind: RoundFlower;
  radius: number;
  bloomRadius: number;
  turn: number;
  lean: number;
  /** Where its head was last drawn. */
  tip: { x: number; y: number };
}

interface Petal {
  x: number;
  y: number;
  across: number;
  down: number;
  phase: number;
  age: number;
  lasts: number;
  color: string;
}

export const createMeadow: CreateEngine = (root, conditions, signal) => {
  const layers = LAYERS.map((layer) => find(root, `.meadow-${layer}`, HTMLElement));
  const hedgeCanvas = find(root, ".meadow-hedge", HTMLCanvasElement);
  const lifeCanvas = find(root, ".meadow-life", HTMLCanvasElement);
  const gardenCanvas = find(root, ".meadow-garden", HTMLCanvasElement);
  const fallingBehind = makeFalling(61, conditions);
  const fallingInFront = makeFalling(67, conditions);

  /** Behind the glass, in the countryside, and in front of the glass. */
  let hedge: Brush;
  let life: Brush;
  let garden: Brush;
  let layout: Layout;
  let density = 1;
  /** How far the garden reaches past the sides and the bottom of the bar. */
  let margin = 0;
  let below = 0;
  /** The outline of the bar, with the same corners as in the stylesheet. */
  let pane: Path2D;
  /** How far along the countryside is. */
  let along = 0;
  let alongGoal = 0;
  let pointer: { x: number; y: number } | null = null;
  let sinceGust = 9;
  let flowerArt: ((of: typeof conditions) => FlowerArt) | null = null;
  let art: FlowerArt | null = null;

  loadFlowers()
    .then((loaded) => {
      flowerArt = loaded;
      if (!signal.aborted && layout) step(0, 2);
    })
    // The meadow is still a meadow without its flowers.
    .catch(() => undefined);

  window.addEventListener(
    "pointermove",
    ({ clientX, clientY, pointerType }) => {
      const box = root.getBoundingClientRect();
      const x = clientX - box.left;
      const y = clientY - box.top;
      const near = x > -margin && x < box.width + margin && y > -60;
      pointer = near && pointerType === "mouse" ? { x, y } : null;
    },
    { signal, passive: true },
  );
  document.addEventListener("pointerleave", () => (pointer = null), { signal });

  // --- The garden: a hedge behind the glass, and flowers in front of it ---

  let hedgePlants: (Tall | Round)[] = [];
  let gardenPlants: (Tall | Round)[] = [];

  function plant() {
    const random = seeded(layout.narrow ? 14 : 12);
    const { width, narrow } = layout;
    const growing = () => ({ phase: random() * TAU, bloom: -0.4, speed: 0, pushed: 0, wait: 0 });
    const tall = (x: number, kind: TallFlower, height: number, gain: number): Tall => ({
      ...growing(),
      x,
      kind,
      height,
      gain,
      mirrored: random() < 0.5,
    });
    const round = (
      x: number,
      kind: RoundFlower,
      size: Pick<Round, "height" | "gain" | "radius" | "bloomRadius">,
    ): Round => ({
      ...growing(),
      ...size,
      x,
      kind,
      turn: (random() - 0.5) * 1.2,
      lean: (random() - 0.5) * 7,
      tip: { x, y: FLOOR },
    });

    // Lower towards the round corners of the bar.
    const edge = (x: number) => clamp(Math.min(x - 4, width - 4 - x) / 30, 0.2, 1);
    hedgePlants = [];
    for (let i = 0, x = 12; x < width - 10; i++, x += narrow ? 15 : 16.5) {
      const at = x + (random() - 0.5) * 7;
      const height = (24 + random() * 13) * edge(at) + 8;
      const kind = HEDGE[(i * 5 + Math.floor(i / 12)) % HEDGE.length];
      hedgePlants.push(tall(at, kind, height, (15 + random() * 17) * edge(at)));
    }
    for (let i = 0, x = 8; x < width - 7; i++, x += 6.8) {
      const at = x + (random() - 0.5) * 4;
      const height = 22 + (2 + random() * 7) * edge(at);
      hedgePlants.push(tall(at, i % 3 ? "leaf" : "fern", height, 5 + random() * 6));
    }
    for (let i = 0, x = 14; x < width - 12; i++, x += narrow ? 11 : 11.8) {
      const at = x + (random() - 0.5) * 7;
      hedgePlants.push(
        round(at, BLOOMS[(i * 7) % BLOOMS.length], {
          height: 26 + (1 + random() ** 1.5 * 15) * edge(at),
          gain: (8 + random() * 21) * edge(at),
          radius: 3.6 + random() * 2.6,
          bloomRadius: 8.6 + random() * 5.4,
        }),
      );
    }

    // Tallest at both ends of the bar, like a frame.
    const wide = width + margin * 2;
    const snug = margin < 30;
    const peak = snug ? 16 : margin - 4;
    const heightAt = (x: number) => {
      const inwards = Math.min(x, wide - x);
      const uneven = 0.5 + 0.28 * Math.sin(x / 19 + 1) + 0.22 * Math.sin(x / 7.3 + x / 61);
      const frame = (snug ? 22 : 40) * Math.exp(-(((inwards - peak) / (snug ? 16 : 25)) ** 2));
      // From the bottom of the window, however far below the bar that is.
      return (17 + 13 * uneven + frame) * clamp(inwards / 16, 0.35, 1) + (below - 14);
    };
    const start = snug ? 2 : 9;
    const behind: Tall[] = [];
    for (let i = 0, x = start; x <= wide - start; i++, x += 4.8 + random() * 4.6) {
      const height = heightAt(x);
      const kind =
        height > below + 26 && random() < 0.62
          ? HEDGE[(i * 5) % HEDGE.length]
          : random() < 0.6
            ? "leaf"
            : "fern";
      behind.push(tall(x, kind, height * (0.62 + random() * 0.62), 0));
    }
    const blooms: Round[] = [];
    for (
      let i = 0, x = start + 3;
      x <= wide - start - 3;
      i++, x += 6 + random() * (random() < 0.3 ? 26 : 11)
    ) {
      const height = heightAt(x);
      const large = clamp((height - below - 12) / 34, 0, 1);
      const radius = 2.5 + random() * 3 + large * (3 + random() * 5);
      blooms.push(
        round(x, BLOOMS[(i * 5 + 3) % BLOOMS.length], {
          height: height * (0.42 + random() * 0.52),
          gain: 0,
          radius,
          bloomRadius: radius,
        }),
      );
    }
    // The large ones stand in front.
    blooms.sort((a, b) => a.radius - b.radius);
    gardenPlants = [...behind, ...blooms];
  }

  /** A gust rolls along the bar, and one follows the visitor to another page. */
  function windAt(x: number, time: number) {
    if (conditions.still) return 0;
    const u = x / layout.width;
    const rolling = Math.max(0, Math.sin(u * 3.2 - time * 0.95)) ** 5 * 0.085;
    if (sinceGust >= 1.6) return rolling;
    const passing =
      Math.max(0, Math.sin(u * 3 - sinceGust * 3 + 1.2)) ** 2 *
      0.17 *
      Math.max(0, 1 - sinceGust / 1.6);
    return rolling + passing;
  }

  /** `x` is where the plant stands on the bar. The brush can start further left. */
  function drawPlant(brush: Brush, item: Tall | Round, x: number, ground: number, sway: number) {
    const picture = art?.get(item.kind);
    if (!picture) return;
    const { bloom } = item;
    const small = layout.narrow ? 0.86 : 1;
    const angle = sway + windAt(x, clock) + item.pushed;
    if ("mirrored" in item) {
      const height = (item.height + item.gain * bloom * small) * clamp(1 + bloom * 2.4, 0, 1);
      if (height < 3) return;
      brush.save();
      brush.translate(item.x, ground);
      brush.rotate(angle * 1.15);
      if (item.mirrored) brush.scale(-1, 1);
      drawFlower(brush, picture, height / 2, density);
      brush.restore();
      return;
    }
    const height =
      Math.max(2, item.height + item.gain * bloom * small) * clamp(1 + bloom * 1.2, 0.3, 1);
    const growth = (item.bloomRadius - item.radius) * Math.max(bloom, -0.6) * small;
    const radius = (item.radius + growth) * clamp(1 + bloom * 2.4, 0, 1);
    const tip = {
      x: item.x + item.lean / 2 + angle * height,
      y: ground - height * Math.cos(angle * 1.2),
    };
    brush.strokeStyle = STEMS[conditions.light];
    brush.lineWidth = 1.5;
    brush.beginPath();
    brush.moveTo(item.x, ground);
    brush.quadraticCurveTo(item.x - item.lean * 0.4, ground - height * 0.55, tip.x, tip.y);
    brush.stroke();
    if (radius > 0.6) {
      const size = radius * 1.1;
      brush.save();
      brush.translate(tip.x, tip.y);
      brush.rotate(item.turn + angle * 2.2);
      drawFlower(brush, picture, size * 2, density);
      brush.restore();
    }
    item.tip = tip;
  }

  /** Lets a plant grow towards `goal` and bend away from the pointer. Returns how far it sways. */
  function grow(item: Growing, goal: number, x: number, reached: boolean, seconds: number) {
    item.wait -= seconds;
    if (conditions.still) {
      item.bloom = goal;
      item.pushed = 0;
      return 0;
    }
    const aim = item.wait > 0 ? -0.4 : goal;
    item.speed += ((aim - item.bloom) * 60 - item.speed * 9.5) * seconds;
    item.bloom += item.speed * seconds;
    const away = pointer && reached ? x - pointer.x : null;
    const push = away === null ? 0 : (away < 0 ? -1 : 1) * Math.exp(-((away / 28) ** 2)) * 0.24;
    item.pushed += (push - item.pushed) * Math.min(1, seconds * 7);
    const sway = 0.024 * Math.sin(clock * 1.5 + item.phase);
    if (!conditions.rain) return sway;
    const beaten = Math.sin(clock * 6.5 + item.phase * 3) * 0.028 - 0.035;
    return sway + conditions.rain * beaten;
  }

  function drawHedge(seconds: number) {
    const { width, at, narrow } = layout;
    hedge.clearRect(0, 0, width, FLOOR);
    const reach = narrow ? 34 : 46;
    const inside = pointer && pointer.y > 0 ? pointer.x : null;
    for (const item of hedgePlants) {
      const near = Math.exp(-(((item.x - at) / reach) ** 2));
      const curious = inside === null ? 0 : 0.34 * Math.exp(-(((item.x - inside) / reach) ** 2));
      const above = pointer !== null && pointer.y <= 8;
      const sway = grow(item, Math.max(near, curious), item.x, above, seconds);
      drawPlant(hedge, item, item.x, ABOVE + ("mirrored" in item ? 20 : 26), sway);
    }
    // The stems disappear into the frosted glass.
    hedge.globalCompositeOperation = "destination-out";
    hedge.fillStyle = gradient(
      hedge,
      [0, ABOVE + 18, 0, ABOVE + 62],
      [
        [0, "rgba(0,0,0,0)"],
        [1, "#000"],
      ],
    );
    hedge.fillRect(0, ABOVE + 18, width, HEIGHT);
    hedge.globalCompositeOperation = "source-over";
  }

  function drawGarden(seconds: number) {
    garden.save();
    garden.translate(-margin, 0);
    for (const item of gardenPlants) {
      const x = item.x - margin;
      const reached = pointer !== null && pointer.y > HEIGHT - 46;
      drawPlant(garden, item, x, FLOOR + below + 1, grow(item, 0, x, reached, seconds));
    }
    garden.restore();
  }

  /** Rain and snow in front of the sheep. The garden reaches past the bar, but the weather stays inside. */
  function drawWeather(seconds: number) {
    garden.save();
    garden.clip(pane);
    fallingInFront(garden, [0, ABOVE, layout.width, HEIGHT], seconds, clock, 0.32);
    garden.restore();
  }

  // --- On the glass ---

  const random = seeded(77);
  const beads = Array.from({ length: 95 }, () => ({
    across: random(),
    down: random(),
    radius: 0.5 + random() ** 2.2 * 1.5,
  }));
  const running = Array.from({ length: 9 }, () => ({
    across: random(),
    y: random() * HEIGHT,
    speed: 0,
    wait: random() * 4,
    radius: 1.5 + random() * 0.8,
  }));

  function drawBead(x: number, y: number, radius: number, alpha: number) {
    garden.globalAlpha = alpha * 0.4;
    garden.fillStyle = "#1b3156";
    disc(garden, x, y + 0.3, radius * 1.08);
    garden.globalAlpha = alpha * 0.75;
    garden.fillStyle = "#dcecff";
    disc(garden, x, y + radius * 0.12, radius * 0.86);
    garden.globalAlpha = alpha;
    garden.fillStyle = "#fff";
    disc(garden, x - radius * 0.3, y - radius * 0.35, radius * 0.3);
  }

  /** Most drops sit still. A few gather and run down. */
  function drawDrops(seconds: number) {
    const { rain } = conditions;
    if (rain < 0.02) return;
    for (const { across, down, radius } of beads) {
      const y = 4 + down * (HEIGHT - 10);
      // Only small ones on the names.
      if (y < 38 && radius > 1.2) continue;
      drawBead(9 + across * (layout.width - 18), ABOVE + y, radius, rain * 0.85);
    }
    for (const drop of running) {
      drop.wait -= seconds;
      if (drop.wait < 0) drop.speed = 18 + 30 * Math.abs(Math.sin(clock * 2.3 + drop.across * 20));
      drop.y += drop.speed * seconds;
      if (drop.y > HEIGHT - 6)
        Object.assign(drop, { y: 3, across: Math.random(), wait: between(0.5, 4), speed: 0 });
      const x =
        16 + drop.across * (layout.width - 32) + Math.sin(drop.y * 0.16 + drop.across * 9) * 1.5;
      const y = ABOVE + drop.y;
      if (drop.speed > 0) {
        const trail = Math.min(26, drop.y);
        garden.globalAlpha = rain * 0.4;
        garden.strokeStyle = gradient(
          garden,
          [0, y - trail, 0, y],
          [
            [0, "rgba(255,255,255,0)"],
            [1, "#fff"],
          ],
        );
        garden.lineWidth = drop.radius * 1.2;
        line(garden, x, y - trail, x, y);
      }
      drawBead(x, y, drop.radius, rain);
    }
    garden.globalAlpha = 1;
  }

  /** Snow settles along the top of the bar, around its corners. */
  function drawDrift() {
    const { snow, light } = conditions;
    if (snow < 0.02) return;
    const { width } = layout;
    const corner = 26;
    const rim = (x: number) => {
      const inwards = Math.min(x, width - x, corner);
      return ABOVE + corner - Math.sqrt(corner ** 2 - (corner - inwards) ** 2);
    };
    const depth = (x: number) =>
      snow *
      clamp((Math.min(x, width - x) - 5) / 16, 0, 1) *
      (3.2 + 1.5 * Math.sin(x / 23 + 1) + 1.1 * Math.sin(x / 9.5) + 0.8 * Math.sin(x / 47));
    garden.beginPath();
    for (let x = 6; x <= width - 6; x += 3) garden.lineTo(x, rim(x) - depth(x));
    for (let x = width - 6; x >= 6; x -= 3)
      garden.lineTo(
        x,
        rim(x) + snow * (1.6 + 1.2 * Math.sin(x / 6.5) + 0.9 * Math.sin(x / 15 + 2)),
      );
    garden.fillStyle = gradient(
      garden,
      [0, ABOVE - 6, 0, ABOVE + 5],
      [
        [0, light === "night" ? "#e6eeff" : "#fff"],
        [1, light === "night" ? "#9db4e6" : light === "golden" ? "#f7d3cf" : "#c9dbf4"],
      ],
    );
    garden.fill();
  }

  // --- In the air ---

  const petals: Petal[] = [];
  const blossom = Array.from({ length: 7 }, () => ({
    across: random(),
    y: random() * FLOOR,
    phase: random() * TAU,
    speed: 7 + random() * 9,
    color: PETALS[random() < 0.5 ? 0 : 1],
  }));
  const fireflies = Array.from({ length: 18 }, () => ({
    across: random(),
    down: random(),
    phase: random() * TAU,
    speed: 0.4 + random() * 0.7,
  }));
  const butterflies = [
    { wing: "#ff9b3d", edge: "#7a3b16", spot: "#ffd9a0", offset: -22 },
    { wing: "#fff6e0", edge: "#b99d6e", spot: "#ffd84f", offset: 18 },
    { wing: "#6fa8ff", edge: "#2c4f9e", spot: "#d6e6ff", offset: 52 },
  ].map((colors, i) => ({ ...colors, x: 0, y: 30, phase: i * 2.1, speed: 0.55 + i * 0.13 }));

  function drawPetal(x: number, y: number, phase: number, size: number, color: string) {
    garden.save();
    garden.translate(x, y);
    garden.rotate(phase + clock * 2);
    garden.scale(1, 0.35 + 0.65 * Math.abs(Math.sin(clock * 2.5 + phase)));
    garden.fillStyle = color;
    garden.beginPath();
    garden.ellipse(0, 0, size, size * 0.64, 0, 0, TAU);
    garden.fill();
    garden.restore();
  }

  function drawPetals(seconds: number) {
    if (!conditions.still && conditions.light !== "night" && clearness(conditions) > 0.5) {
      for (const petal of blossom) {
        petal.y += petal.speed * 0.55 * seconds;
        petal.across += (petal.speed / layout.width) * seconds;
        if (petal.y > FLOOR || petal.across > 1.05) {
          petal.y = between(20, 60);
          petal.across = between(-0.05, 0.9);
        }
        const x = petal.across * layout.width + Math.sin(clock * 1.3 + petal.phase) * 8;
        drawPetal(x, petal.y, petal.phase, 2.3, petal.color);
      }
    }
    for (let i = petals.length - 1; i >= 0; i--) {
      const petal = petals[i];
      petal.age += seconds;
      if (petal.age > petal.lasts) {
        petals.splice(i, 1);
        continue;
      }
      petal.down += 16 * seconds;
      petal.across += (14 - petal.across) * seconds;
      petal.x += (petal.across + Math.sin(clock * 3 + petal.phase) * 12) * seconds;
      petal.y += Math.min(petal.down, 15) * seconds;
      garden.globalAlpha = Math.min(1, (petal.lasts - petal.age) * 1.6);
      drawPetal(petal.x, petal.y, petal.phase, 3, petal.color);
    }
    garden.globalAlpha = 1;
  }

  function drawFireflies() {
    const out = 1 - Math.max(conditions.rain, conditions.snow);
    garden.globalCompositeOperation = "lighter";
    for (const { across, down, phase, speed } of fireflies) {
      const x =
        across * layout.width +
        Math.sin(clock * speed * 0.7 + phase * 2) * 26 +
        Math.sin(clock * speed * 1.7 + phase) * 8;
      const y = 40 + down * 140 + Math.cos(clock * speed + phase) * 10;
      const bright = Math.max(0, Math.sin(clock * speed * 2.1 + phase)) * out;
      glow(garden, "firefly", x, y, 8, bright * 0.65);
      glow(garden, "firefly", x, y, 2.5, bright);
    }
    garden.globalCompositeOperation = "source-over";
  }

  const UPPER_WING = new Path2D("M0-.5C1-6.5 7.5-7.5 7.6-3.8 7.6-1 3 0 0 .3");
  const LOWER_WING = new Path2D("M0 .2C3.5 0 6 1.5 5.2 4 4 6.3 1 4 0 1.5");

  function drawButterflies(seconds: number) {
    const out = clearness(conditions);
    if (out < 0.02) return;
    for (const butterfly of butterflies) {
      const { phase, speed, offset } = butterfly;
      const before = butterfly.x;
      const x = layout.at + offset + Math.sin(clock * speed + phase) * 36;
      const y =
        ABOVE - 34 + Math.sin(clock * speed * 2.3 + phase) * 15 + Math.cos(clock * 1.1 + phase) * 5;
      butterfly.x += (clamp(x, 8, layout.width - 8) - butterfly.x) * Math.min(1, seconds * 1.5);
      butterfly.y += (y - butterfly.y) * Math.min(1, seconds * 2);
      const flap = Math.sin(clock * 9 + phase);
      garden.save();
      garden.globalAlpha = out;
      garden.translate(butterfly.x, butterfly.y + flap * 1.2);
      garden.rotate(clamp((butterfly.x - before) / Math.max(seconds, 0.001) / 90, -0.6, 0.6));
      garden.lineWidth = 0.8;
      garden.strokeStyle = butterfly.edge;
      for (const side of [-1, 1]) {
        garden.save();
        garden.scale(side * (0.28 + 0.84 * Math.abs(flap)), 1.12);
        garden.fillStyle = butterfly.wing;
        for (const wing of [UPPER_WING, LOWER_WING]) {
          garden.fill(wing);
          garden.stroke(wing);
        }
        garden.fillStyle = butterfly.spot;
        disc(garden, 5.4, -4, 0.95);
        disc(garden, 3.5, 2.8, 0.8);
        garden.restore();
      }
      garden.strokeStyle = "#2a2438";
      garden.lineCap = "round";
      garden.lineWidth = 1.2;
      line(garden, 0, -2.8, 0, 3.5);
      garden.lineWidth = 0.45;
      line(garden, 0, -2.8, -1.5, -5.5);
      line(garden, 0, -2.8, 1.5, -5.5);
      garden.restore();
    }
  }

  // --- In the countryside. The places are measured on the pictures of the layers. ---

  const MILL = { x: 196, y: 42 };
  const POND = { x: 398, y: 62 };
  const CHIMNEYS = [
    { x: 576.4, y: 45 },
    { x: 642, y: 43 },
  ];
  let millTurn = 0;
  const smoke: { x: number; y: number; age: number }[] = [];

  function drawLife(seconds: number) {
    const { light, mist, rain, still } = conditions;
    const night = light === "night";
    const { width } = layout;
    const left = -along * DEPTH[1];
    life.clearRect(0, 0, width, HEIGHT);

    // The sails turn faster in the rain.
    millTurn += seconds * (0.75 + rain * 1.3);
    life.save();
    life.translate(MILL.x + left, MILL.y);
    life.rotate(millTurn);
    for (let sail = 0; sail < 4; sail++) {
      life.rotate(Math.PI / 2);
      life.strokeStyle = night ? "#22335f" : "#7a5238";
      life.lineWidth = 0.9;
      line(life, 0, 0, 0, -15);
      life.fillStyle = night ? "#a9bfeee0" : light === "golden" ? "#ffe3bfe8" : "#fffdf5ee";
      life.fillRect(0.5, -14.5, 3.8, 11);
      life.lineWidth = 0.35;
      for (let bar = 0; bar < 4; bar++) line(life, 0.5, bar * 3.4 - 14.5, 4.3, bar * 3.4 - 14.5);
    }
    life.fillStyle = "#e0a94f";
    disc(life, 0, 0, 1.3);
    life.restore();

    if (!still && Math.random() < seconds * 2.6)
      smoke.push({ ...CHIMNEYS[Math.floor(Math.random() * CHIMNEYS.length)], age: 0 });
    for (let i = smoke.length - 1; i >= 0; i--) {
      const cloud = smoke[i];
      cloud.age += seconds / 3.2;
      if (cloud.age > 1) {
        smoke.splice(i, 1);
        continue;
      }
      const x = cloud.x + left + cloud.age * 9 + Math.sin(clock + cloud.age * 5) * 1.2;
      glow(life, "soft", x, cloud.y - cloud.age * 17, 2 + cloud.age * 5.5, (1 - cloud.age) * 0.62);
    }

    life.fillStyle = night ? "#cfe0ff" : "#fff";
    for (let i = 0; i < 14; i++) {
      const bright = Math.sin(clock * (1.2 + (i % 4) * 0.5) + i * 2.3);
      if (bright < 0.2) continue;
      life.globalAlpha = bright * 0.9;
      const x = POND.x + left + Math.sin(i * 12.9) * 27;
      life.fillRect(x - 1.8, POND.y + Math.cos(i * 7.1) * 4.2, 3.6, 0.7);
    }
    life.globalAlpha = 1;

    drawFog(life, width, 66, clock, mist * (night ? 0.3 : 0.55), seconds > 0);
    fallingBehind(life, [0, 0, width, HEIGHT], seconds, clock, 0.9);
    if (night || clearness(conditions) < 0.5) return;
    for (let i = 0; i < 4; i++) {
      const x = ((clock * 13 + i * 11 + (i > 2 ? 90 : 0)) % (width + 150)) - 50;
      const y = 25 + (i % 2) * 5 + Math.sin(clock * 0.8 + i) * 3;
      drawBird(life, x, y, 0.72, Math.sin(clock * 7 + i * 1.7), "#3d4a66");
    }
  }

  // --- The flock ---

  /** Where each one likes to stand around the selected name, its pace, and the way it looks. */
  const PLACES = [
    { offset: -56, pace: 150, faces: 1, from: 30, to: 158 },
    { offset: 4, pace: 132, faces: -1, from: 86, to: 100 },
    { offset: 45, pace: 190, faces: -1, from: 130, to: 56 },
    { offset: 76, pace: 205, faces: 1, from: 160, to: 26 },
  ];
  const flock = Array.from(root.querySelectorAll<HTMLElement>(".sheep"), (element, i) => ({
    ...PLACES[i],
    element,
    body: find(element, ".sheep-body", SVGElement),
    legs: Array.from(element.querySelectorAll(".sheep-leg")),
    lamb: element.hasAttribute("data-lamb"),
    /** In the countryside, not on the bar, so its feet don't slide when that moves. */
    x: 0,
    goal: 0,
    home: 0,
    speed: 0,
    walked: 0,
    facing: PLACES[i].faces,
    wait: 0,
    /** Seconds left of looking up or hopping, and until it thinks of something else. */
    looking: i === 1 ? 3 : 0,
    hopping: 0,
    bored: between(2, 6),
  }));
  const HOP = 1.3;

  function moveSheep(one: (typeof flock)[number], seconds: number) {
    const distance = one.goal - one.x;
    if (one.wait > 0) {
      one.wait -= seconds;
      return false;
    }
    if (Math.abs(distance) > 1.5) {
      const direction = Math.sign(distance);
      const wanted = direction * clamp(Math.abs(distance) * 2.2, 24, one.pace);
      one.speed += (wanted - one.speed) * Math.min(1, seconds * 6);
      one.facing = direction;
      const moved = Math.min(Math.abs(one.speed * seconds), Math.abs(distance));
      one.x += direction * moved;
      one.walked += moved;
      if (Math.abs(one.goal - one.x) > 1.5) return true;
      one.x = one.goal;
      one.speed = 0;
      one.bored = between(2, 5);
      if (one.lamb) one.hopping = HOP;
      return true;
    }
    if (conditions.still) return false;
    one.looking -= seconds;
    one.hopping = Math.max(0, one.hopping - seconds);
    one.bored -= seconds;
    if (one.bored < 0) {
      one.bored = between(3, 7);
      const idea = Math.random();
      if (one.lamb && idea < 0.5) one.hopping = HOP;
      else if (idea < 0.7) one.looking = between(1.5, 3);
      else one.goal = one.home + between(-9, 9);
    }
    return false;
  }

  // Setting even an unchanged SVG transform can invalidate the whole sheep.
  function pose(part: Element, transform: string) {
    if (part.getAttribute("transform") !== transform) part.setAttribute("transform", transform);
  }

  function drawFlock(seconds: number) {
    let onTheWay = false;
    flock.forEach((one, i) => {
      const walking = moveSheep(one, seconds);
      if (walking || one.wait > 0) onTheWay = true;
      const lift = walking
        ? Math.abs(Math.sin(one.walked * 0.14)) * 1.8
        : Math.abs(Math.sin((one.hopping / HOP) * TAU)) * 11;
      const y = (i % 2 ? 1.5 : 0) - lift;
      one.element.style.transform = `translate(${(one.x - along).toFixed(1)}px, ${y.toFixed(1)}px)`;
      pose(one.body, one.facing < 0 ? "translate(64 0) scale(-1 1)" : "");
      one.legs.forEach((leg, l) => {
        const front = l > 1;
        const stride = Math.sin(one.walked * 0.14 + (l % 2 ? Math.PI : 0) + (front ? 0.8 : 0)) * 26;
        const angle = walking ? stride : lift > 2 ? (front ? -26 : 26) : 0;
        pose(leg, `rotate(${angle.toFixed(1)} ${LEGS[l]} 31)`);
      });
      one.element.toggleAttribute("data-grazing", !walking && one.looking <= 0 && one.hopping <= 0);
    });
    return onTheWay;
  }

  // --- Moving through the pages ---

  function aim(at: number) {
    const { width, names, narrow } = layout;
    const first = names[0] ?? 0;
    const last = names.at(-1) ?? width;
    alongGoal = ((at - first) / (last - first || 1)) * Math.min(WORLD - width, 320);
    const size = narrow ? 0.72 : 1;
    for (const one of flock) {
      const spot = clamp(at + one.offset * size, one.from * size, width - one.to * size);
      one.home = spot + alongGoal;
      one.goal = one.home;
    }
  }

  function arrive() {
    along = alongGoal;
    for (const one of flock) {
      one.x = one.goal;
      one.speed = 0;
      one.wait = 0;
      one.facing = one.faces;
    }
  }

  let clock = 0;
  function step(seconds: number, time: number) {
    // Advance the paused CSS keyframes with the canvas. Let finite transitions,
    // such as putting on a hat, run on the browser's own timeline.
    if (seconds > 0) {
      for (const motion of root.getAnimations({ subtree: true })) {
        if (motion instanceof CSSAnimation && motion.timeline === document.timeline) {
          motion.currentTime = Number(motion.currentTime) + seconds * 1000;
        }
      }
    }
    clock = time;
    along += (alongGoal - along) * Math.min(1, seconds * 2.1);
    layers.forEach((layer, i) => {
      layer.style.transform = `translate3d(${(-along * DEPTH[i]).toFixed(2)}px, 0, 0)`;
    });
    sinceGust += seconds;
    art = flowerArt?.(conditions) ?? null;
    drawLife(seconds);
    drawHedge(seconds);
    garden.clearRect(-margin, 0, layout.width + margin * 2, FLOOR + below);
    drawWeather(seconds);
    drawDrops(seconds);
    drawDrift();
    drawGarden(seconds);
    drawPetals(seconds);
    if (conditions.light === "night") drawFireflies();
    else drawButterflies(seconds);
    const walking = drawFlock(seconds);
    return walking || Math.abs(alongGoal - along) > 0.5 || sinceGust < 1.6;
  }

  return {
    place(next) {
      const first = !layout;
      layout = next;
      margin = next.beside;
      below = next.below;
      hedge = fit(hedgeCanvas, next.width, FLOOR);
      density = hedge.getTransform().a;
      life = fit(lifeCanvas, next.width, HEIGHT);
      garden = fit(gardenCanvas, next.width + margin * 2, FLOOR + below);
      gardenCanvas.style.left = `${-margin}px`;
      gardenCanvas.style.bottom = `${-below}px`;
      garden.translate(margin, 0);
      pane = new Path2D(
        `M25 ${ABOVE}h${next.width - 50}a25 25 0 0 1 25 25v${HEIGHT - 50}a25 25 0 0 1-25 25H25a25 25 0 0 1-25-25v${50 - HEIGHT}a25 25 0 0 1 25-25z`,
      );
      plant();
      if (first) {
        // Everything grows, starting from the selected name.
        for (const item of hedgePlants) item.wait = Math.abs(item.x - next.at) * 0.0022;
        for (const item of gardenPlants)
          item.wait = 0.1 + Math.abs(item.x - margin - next.width / 2) * 0.0012;
      } else {
        // After a resize it is just there.
        for (const item of [...hedgePlants, ...gardenPlants]) item.bloom = 0;
      }
      for (const butterfly of butterflies) butterfly.x = next.at + butterfly.offset;
      aim(next.at);
      arrive();
    },
    travel(next) {
      const from = layout.at;
      layout = next;
      aim(next.at);
      if (conditions.still) return arrive();
      sinceGust = 0;
      flock.forEach((one, i) => {
        one.wait = (next.at < from ? i : flock.length - 1 - i) * 0.13;
      });
      // The flowers they leave behind lose some petals.
      for (const item of hedgePlants) {
        if ("mirrored" in item || Math.abs(item.x - from) > 44) continue;
        for (let i = 0; i < 2; i++) {
          petals.push({
            ...item.tip,
            across: between(-18, 34),
            down: between(-34, -10),
            phase: between(0, TAU),
            age: 0,
            lasts: between(1.3, 2.3),
            color: PETALS[Math.floor(Math.random() * PETALS.length)],
          });
        }
      }
    },
    step,
  };
};
