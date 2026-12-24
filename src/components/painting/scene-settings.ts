import { useSyncExternalStore } from "react";
import { z } from "zod";
import { LIGHTS, WEATHERS, type Light } from "./painter";

/** "now" follows the visitor's clock. */
export const LIGHT_CHOICES = ["now", ...LIGHTS] as const;

const settingsSchema = z.object({
  light: z.enum(LIGHT_CHOICES),
  weather: z.enum(WEATHERS),
});
export type SceneSettings = z.infer<typeof settingsSchema>;

const STORAGE_KEY = "painting";
const defaults: SceneSettings = { light: "now", weather: "clear" };
const listeners = new Set<() => void>();
let settings: SceneSettings | null = null;

/** What the visitor chose last time. Storage can be blocked, or hold something outdated. */
function remembered(): SceneSettings {
  try {
    return settingsSchema.parse(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"));
  } catch {
    return defaults;
  }
}

const read = () => (settings ??= remembered());

export function changeScene(change: Partial<SceneSettings>) {
  settings = { ...read(), ...change };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // The choice still holds until the page is closed.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The light and weather every painting shares. Its place is up to each page. */
export const useSceneSettings = () => useSyncExternalStore(subscribe, read, () => defaults);

export function lightAt(hour: number): Light {
  if (hour >= 8 && hour < 17) return "day";
  if ((hour >= 6 && hour < 8) || (hour >= 17 && hour < 20)) return "golden";
  return "night";
}
