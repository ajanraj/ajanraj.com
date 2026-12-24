import { useSyncExternalStore } from "react";
import { z } from "zod";
import { LIGHTS, WEATHERS, type Light } from "./painter";
import { PLACES } from "./places";

/** "now" follows the visitor's clock. */
export const LIGHT_CHOICES = ["now", ...LIGHTS] as const;

const settingsSchema = z.object({
  place: z.string().refine((id) => PLACES.some((place) => place.id === id)),
  light: z.enum(LIGHT_CHOICES),
  weather: z.enum(WEATHERS),
});
export type SceneSettings = z.infer<typeof settingsSchema>;

const STORAGE_KEY = "painting";
const defaults: SceneSettings = { place: PLACES[0].id, light: "now", weather: "clear" };
const listeners = new Set<() => void>();
let settings: SceneSettings | null = null;

/** What the visitor chose last time. Storage can be blocked, or hold a place that is gone. */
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

/** The scene every painting on the page shares. */
export const useSceneSettings = () => useSyncExternalStore(subscribe, read, () => defaults);

export function lightAt(hour: number): Light {
  if (hour >= 8 && hour < 17) return "day";
  if ((hour >= 6 && hour < 8) || (hour >= 17 && hour < 20)) return "golden";
  return "night";
}
