import { describe, expect, it } from "vite-plus/test";
import { AIR_STRIDE, BRISTLE_STRIDE, LookEngine, backingRatio } from "./painter";
import { PLACES } from "./places";
import { SPAN, type Subject } from "./subject";

function makeSyntheticSubject(): Subject {
  const place = PLACES.find((p) => p.id === "snowdonia") ?? PLACES[0];
  const width = 420;
  const height = 560;
  const count = width * height;
  const pixels = new Uint8ClampedArray(count * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      pixels[o] = y < 220 ? 150 : 75;
      pixels[o + 1] = y < 220 ? 185 : 105;
      pixels[o + 2] = y < 220 ? 225 : y > 300 ? 145 : 70;
      pixels[o + 3] = 255;
    }
  }
  const map = new Uint32Array(count);
  // Mix calm and detailed regions so both base strokes and sharpen strokes exercise the map.
  for (let i = 0; i < count; i++) {
    const det = i % 3 === 0 ? 140 : 30;
    map[i] = det | (160 << 8) | (16384 << 16);
  }
  const skyline = new Float32Array(SPAN + 1).fill(220);
  return {
    place,
    width,
    height,
    scale: width / SPAN,
    pixels,
    sky: pixels,
    light: new Float32Array(0),
    map,
    skyline,
    cloudline: skyline,
    skylineAt: () => 220,
    cloudlineAt: () => 220,
  };
}

describe("LookEngine", () => {
  it("produces deterministic bristles and air geometry for the same seed", () => {
    const subject = makeSyntheticSubject();
    const framing = { horizon: 0.56, strip: false };
    const a = new LookEngine(framing, 4242);
    const b = new LookEngine(framing, 4242);
    a.resize(728, 455, 1, framing);
    b.resize(728, 455, 1, framing);
    a.show({ subject, light: "golden", weather: "rain" });
    b.show({ subject, light: "golden", weather: "rain" });

    for (let i = 0; i < 40; i++) {
      a.step(16);
      b.step(16);
      a.stepAir(0.016);
      b.stepAir(0.016);
    }

    expect(a.bristleCount).toBeGreaterThan(0);
    expect(a.bristleCount).toBe(b.bristleCount);
    expect(a.bristles.subarray(0, a.bristleCount * BRISTLE_STRIDE)).toEqual(
      b.bristles.subarray(0, b.bristleCount * BRISTLE_STRIDE),
    );
    expect(a.air.lineCount).toBe(b.air.lineCount);
    expect(a.air.lines.subarray(0, a.air.lineCount * AIR_STRIDE)).toEqual(
      b.air.lines.subarray(0, b.air.lineCount * AIR_STRIDE),
    );
  });

  it("never emits rain ahead of the swept area, and rains across all columns once settled", () => {
    const subject = makeSyntheticSubject();
    const framing = { horizon: 0.5, strip: false };
    const engine = new LookEngine(framing, 1337);
    const width = 800;
    engine.resize(width, 500, 1, framing);
    engine.show({ subject, light: "day", weather: "rain" });

    // Mid-sweep (~0.8s): covered edge is well inside the canvas.
    for (let i = 0; i < 50; i++) {
      engine.step(16);
      engine.stepAir(0.016);
    }
    const { covered } = engine.sweep;
    expect(covered).toBeGreaterThan(100);
    expect(covered).toBeLessThan(width - 100);
    expect(engine.air.lineCount).toBeGreaterThan(0);

    for (let i = 0; i < engine.air.lineCount; i++) {
      const o = i * AIR_STRIDE;
      const x = engine.air.lines[o];
      const alpha = engine.air.linesU32[o + 5] >>> 24;
      if (alpha > 0) expect(x).toBeLessThanOrEqual(covered);
    }

    // Advance past the sweep until settled: rain should appear in all 8 columns.
    for (let i = 0; i < 200; i++) {
      engine.step(20);
      engine.stepAir(0.02);
    }
    const cols = new Uint8Array(8);
    for (let i = 0; i < engine.air.lineCount; i++) {
      const o = i * AIR_STRIDE;
      const col = Math.min(7, Math.max(0, Math.floor((engine.air.lines[o] / width) * 8)));
      if (engine.air.linesU32[o + 5] >>> 24 > 0) cols[col] = 1;
    }
    expect(Array.from(cols)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
  });

  it("restarts coverage after a lost graphics context restore", () => {
    const subject = makeSyntheticSubject();
    const framing = { horizon: 0.5, strip: false };
    const engine = new LookEngine(framing, 99);
    engine.resize(640, 400, 1, framing);
    engine.show({ subject, light: "night", weather: "clear" });

    for (let i = 0; i < 400; i++) engine.step(20);
    expect(engine.finished).toBe(true);
    expect(engine.sweep.covered).toBeGreaterThan(640);

    engine.resetAfterRestore();
    expect(engine.finished).toBe(false);
    expect(engine.sweep.covered).toBeLessThan(0);
  });

  it("scales effort down on slow frames and recovers when frames are fast", () => {
    const engine = new LookEngine({ horizon: 0.5, strip: false }, 7);
    const initial = engine.effort;
    engine.updateEffort(1000 / 30);
    expect(engine.effort).toBe(1);
    engine.updateEffort(80);
    expect(engine.effort).toBeLessThan(initial);
    const lowered = engine.effort;
    engine.updateEffort(16);
    expect(engine.effort).toBeGreaterThan(lowered);
  });

  it("caps backing ratio by viewport width and device pixel ratio", () => {
    expect(backingRatio(1440, 1)).toBe(1.25);
    expect(backingRatio(1440, 3)).toBe(1.5);
    expect(backingRatio(390, 3)).toBe(2);
    expect(backingRatio(390, 1)).toBe(1.25);
  });
});
