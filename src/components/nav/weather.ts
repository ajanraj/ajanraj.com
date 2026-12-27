import { cloud, seeded, TAU, type Brush } from "./canvas";
import type { Conditions } from "./scene";

/** 1 under a clear sky, 0 in any other weather. */
export const clearness = ({ mist, rain, snow }: Conditions) => 1 - Math.max(mist, rain, snow);

/** How much of the sun and the moon the weather hides. */
export const cover = ({ mist, rain, snow }: Conditions) => mist * 0.5 + rain * 0.84 + snow * 0.66;

/** Rain and snow over a part of a canvas. */
export function makeFalling(seed: number, conditions: Conditions) {
  const random = seeded(seed);
  const makeDrops = () =>
    Array.from({ length: 170 }, () => ({
      across: random(),
      down: random(),
      size: random(),
      phase: random() * TAU,
    }));
  let drops: ReturnType<typeof makeDrops> | undefined;
  const wrap = (value: number, width: number) => ((value % width) + width) % width;

  return (
    brush: Brush,
    [left, top, width, height]: [number, number, number, number],
    seconds: number,
    time: number,
    density = 1,
  ) => {
    const night = conditions.light === "night";
    const { rain, snow } = conditions;
    if (rain <= 0.01 && snow <= 0.01) return;
    drops ??= makeDrops();
    if (rain > 0.01) {
      brush.strokeStyle = night ? "#a9c4f5" : "#fff";
      brush.lineWidth = 0.9;
      brush.lineCap = "round";
      brush.globalAlpha = (night ? 0.42 : 0.62) * rain;
      brush.beginPath();
      for (const drop of drops.slice(0, ((width * height) / 620) * density)) {
        drop.down += ((250 + drop.size * 150) * seconds) / height;
        if (drop.down > 1.05) {
          drop.down = -0.1;
          drop.across = Math.random();
        }
        const length = 6 + drop.size * 7;
        const x = left + wrap(drop.across * width - drop.down * height * 0.16, width);
        const y = top + drop.down * height;
        brush.moveTo(x, y);
        brush.lineTo(x + length * 0.16, y - length);
      }
      brush.stroke();
    }
    if (snow > 0.01) {
      brush.fillStyle = night ? "#eaf1ff" : "#fff";
      for (const drop of drops.slice(0, ((width * height) / 560) * density)) {
        drop.down += ((9 + drop.size * 17) * seconds) / height;
        if (drop.down > 1.04) {
          drop.down = -0.04;
          drop.across = Math.random();
        }
        const drift = Math.sin(time * 0.8 + drop.phase) * 7 - time * 5;
        brush.globalAlpha = (0.5 + drop.size * 0.45) * snow;
        brush.beginPath();
        brush.arc(
          left + wrap(drop.across * width + drift, width),
          top + drop.down * height,
          0.65 + drop.size * 1.05,
          0,
          TAU,
        );
        brush.fill();
      }
    }
    brush.globalAlpha = 1;
  };
}

/** Low fog that drifts along. */
export function drawFog(
  brush: Brush,
  width: number,
  y: number,
  time: number,
  alpha: number,
  moving: boolean,
) {
  if (alpha < 0.01) return;
  const banks = 6;
  const span = width + 260;
  for (let i = 0; i < banks; i++) {
    const x = (((i / banks) * span + time * (5 + (i % 3) * 2.5)) % span) - 130;
    const height = 30 + (i % 3) * 8;
    cloud(brush, "soft", x, y + Math.sin(i * 2.3) * 9, height * 6, height, alpha, moving);
  }
}
