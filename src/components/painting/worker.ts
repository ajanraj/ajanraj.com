import { PaintingRunner, type DrawerBackend } from "./drawer";
import type { Framing, Light, Weather } from "./painter";
import type { Place } from "./places";
import { loadSubject } from "./subject";

/**
 * Single shared Web Worker hosting all living paintings on a page.
 *
 * Keeps photo decoding/analysis, WebGL probing, stroke math, and CPU rasterization off the
 * main thread so page startup has zero long tasks and place subjects are shared across paintings.
 */

export type WorkerInMessage =
  | {
      type: "attach";
      id: number;
      canvas: OffscreenCanvas;
      width: number;
      height: number;
      dpr: number;
      framing: Framing;
      forceCpu: boolean;
    }
  | { type: "resize"; id: number; width: number; height: number; dpr: number; framing: Framing }
  | { type: "show"; id: number; place: Place; light: Light; weather: Weather; still: boolean }
  | { type: "start"; id: number; still: boolean }
  | { type: "stop"; id: number }
  | { type: "dispose"; id: number };

export type WorkerOutMessage =
  | { type: "ready"; id: number; backend: DrawerBackend }
  | { type: "fallback"; id: number }
  | { type: "finished"; id: number };

interface Slot {
  runner: PaintingRunner;
  token: number;
}

const slots = new Map<number, Slot>();
const post = (message: WorkerOutMessage) => self.postMessage(message);

self.onmessage = (event: MessageEvent<WorkerInMessage>) => {
  const msg = event.data;
  if (msg.type === "attach") {
    slots.get(msg.id)?.runner.dispose();
    const runner = new PaintingRunner(
      msg.canvas,
      msg.width,
      msg.height,
      msg.dpr,
      msg.framing,
      msg.forceCpu,
      {
        onReady: (backend) => post({ type: "ready", id: msg.id, backend }),
        onFallback: () => post({ type: "fallback", id: msg.id }),
        onFinished: () => post({ type: "finished", id: msg.id }),
      },
    );
    slots.set(msg.id, { runner, token: 0 });
    return;
  }

  const slot = slots.get(msg.id);
  if (!slot) return;

  if (msg.type === "resize") {
    slot.runner.resize(msg.width, msg.height, msg.dpr, msg.framing);
  } else if (msg.type === "show") {
    const token = ++slot.token;
    loadSubject(msg.place)
      .then((subject) => {
        if (slot.token === token && slots.has(msg.id)) {
          slot.runner.show({ subject, light: msg.light, weather: msg.weather }, msg.still);
        }
      })
      .catch(() => undefined);
  } else if (msg.type === "start") {
    slot.runner.start(msg.still);
  } else if (msg.type === "stop") {
    slot.runner.stop();
  } else if (msg.type === "dispose") {
    slot.runner.dispose();
    slots.delete(msg.id);
  }
};
