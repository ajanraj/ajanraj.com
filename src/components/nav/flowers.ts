import { stamp, type Brush } from "./canvas";
import type { Conditions } from "./scene";

/** In the order they stand on their sheet. */
const ROUND = [
  "poppy",
  "peony",
  "daisy",
  "cosmos",
  "cornflower",
  "rudbeckia",
  "anemone",
  "ranunculus",
  "buttercup",
] as const;
const TALL = ["lavender", "foxglove", "wheat", "allium", "fern", "leaf", "bluebell"] as const;
export type RoundFlower = (typeof ROUND)[number];
export type TallFlower = (typeof TALL)[number];
export type Flower = RoundFlower | TallFlower;

/** Pixels of one flower on its sheet, and in the copies that are drawn. */
const SHEETS = [
  { file: "flowers-round", names: ROUND, width: 160, height: 160, scale: 0.6 },
  { file: "flowers-tall", names: TALL, width: 160, height: 320, scale: 0.5 },
];

interface Cut {
  sheet: HTMLCanvasElement;
  left: number;
  width: number;
  height: number;
}

export type FlowerArt = Map<Flower, Cut[]>;

/** Use the smallest copy that covers every screen pixel as the flower grows. */
export function drawFlower(brush: Brush, cuts: Cut[], width: number, density: number) {
  let cut = cuts[0];
  for (let i = 1; i < cuts.length && cuts[i].width >= width * density; i++) cut = cuts[i];
  const tall = cut.height > cut.width;
  const height = tall ? width * 2 : width;
  brush.drawImage(
    cut.sheet,
    cut.left,
    0,
    cut.width,
    cut.height,
    -width / 2,
    tall ? -height : -height / 2,
    width,
    height,
  );
}

/** A transparent gap keeps neighbouring colours out of rotated flowers. */
const GAP = 2;

/** Cuts the flowers from their sheets, once for every kind of light and for snow. */
export async function loadFlowers(): Promise<(conditions: Conditions) => FlowerArt> {
  const sheets = await Promise.all(
    SHEETS.map(async (sheet) => {
      const image = new Image();
      image.src = `/nav/meadow/${sheet.file}.webp`;
      await image.decode();
      return { ...sheet, image };
    }),
  );
  const cut = new Map<string, FlowerArt>();
  return ({ light, snow }) => {
    const snowy = snow > 0.5;
    const key = `${light} ${snowy}`;
    const ready = cut.get(key);
    if (ready) return ready;
    const art: FlowerArt = new Map();
    for (const { image, names, width, height, scale } of sheets) {
      const w = width * scale;
      const h = height * scale;
      const stride = w + GAP;
      const sheet = stamp(stride * names.length, h, (brush) => {
        names.forEach((_, i) =>
          brush.drawImage(image, i * width, 0, width, height, i * stride, 0, w, h),
        );
        brush.globalCompositeOperation = "source-atop";
        if (light !== "day") {
          brush.globalAlpha = light === "night" ? 0.36 : 0.16;
          brush.fillStyle = light === "night" ? "#23429a" : "#ff8a3c";
          brush.fillRect(0, 0, brush.canvas.width, h);
        }
        if (snowy) {
          const white = light === "night" ? "201,216,248" : "255,255,255";
          const settled = brush.createLinearGradient(0, h * 0.1, 0, h * 0.6);
          settled.addColorStop(0, `rgba(${white},1)`);
          settled.addColorStop(0.55, `rgba(${white},0.68)`);
          settled.addColorStop(1, `rgba(${white},0)`);
          brush.globalAlpha = 1;
          brush.fillStyle = settled;
          brush.fillRect(0, 0, brush.canvas.width, h);
        }
      });

      // Halve a whole set of flowers at a time. Reading back from the sheet
      // we're painting into would force the browser to copy it for each cut.
      const levels = [{ sheet, width: w, height: h }];
      for (let size = w / 2; size >= 4; size /= 2) {
        const previous = levels[levels.length - 1];
        const half = previous.height / 2;
        const smaller = stamp((size + GAP) * names.length, half, (brush) => {
          names.forEach((_, i) => {
            brush.drawImage(
              previous.sheet,
              i * (previous.width + GAP),
              0,
              previous.width,
              previous.height,
              i * (size + GAP),
              0,
              size,
              half,
            );
          });
        });
        levels.push({ sheet: smaller, width: size, height: half });
      }
      names.forEach((name, i) =>
        art.set(
          name,
          levels.map((level) => ({ ...level, left: i * (level.width + GAP) })),
        ),
      );
    }
    cut.set(key, art);
    return art;
  };
}
