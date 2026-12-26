import { stamp } from "./canvas";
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

export type FlowerArt = Map<Flower, HTMLCanvasElement>;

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
      names.forEach((name, i) => {
        const w = width * scale;
        const h = height * scale;
        const picture = stamp(w, h, (brush) => {
          brush.drawImage(image, i * width, 0, width, height, 0, 0, w, h);
          brush.globalCompositeOperation = "source-atop";
          if (light !== "day") {
            brush.globalAlpha = light === "night" ? 0.36 : 0.16;
            brush.fillStyle = light === "night" ? "#23429a" : "#ff8a3c";
            brush.fillRect(0, 0, w, h);
          }
          if (snowy) {
            const white = light === "night" ? "201,216,248" : "255,255,255";
            const settled = brush.createLinearGradient(0, h * 0.1, 0, h * 0.6);
            settled.addColorStop(0, `rgba(${white},1)`);
            settled.addColorStop(0.55, `rgba(${white},0.68)`);
            settled.addColorStop(1, `rgba(${white},0)`);
            brush.globalAlpha = 1;
            brush.fillStyle = settled;
            brush.fillRect(0, 0, w, h);
          }
        });
        art.set(name, picture);
      });
    }
    cut.set(key, art);
    return art;
  };
}
