import { useSyncExternalStore } from "react";
import { z } from "zod";
import { LIGHTS, WEATHERS, type Light, type Weather } from "./painter";

/** "now" follows the visitor's clock. */
export const LIGHT_CHOICES = ["now", ...LIGHTS] as const;

const LightChoice = z.enum(LIGHT_CHOICES);
export interface SceneSettings {
  light: z.infer<typeof LightChoice>;
  weather: Weather;
}

const STORAGE_KEY = "painting";
const defaults: SceneSettings = { light: "now", weather: "clear" };
const listeners = new Set<() => void>();
let settings: SceneSettings | null = null;

/** The light the visitor chose last time. Storage can be blocked, or hold something outdated. */
function rememberedLight() {
  try {
    const stored = z.object({ light: LightChoice });
    return stored.parse(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null")).light;
  } catch {
    return defaults.light;
  }
}

/** The weather is a surprise on every page load. The visitor can change it until the next one. */
const read = () =>
  (settings ??= {
    light: rememberedLight(),
    weather: WEATHERS[Math.floor(Math.random() * WEATHERS.length)],
  });

export function changeScene(change: Partial<SceneSettings>) {
  settings = { ...read(), ...change };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ light: settings.light }));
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

/** The light and weather every painting and the navigation bar share. Its place is up to each page. */
export const useSceneSettings = () => useSyncExternalStore(subscribe, read, () => defaults);

export function lightAt(hour: number): Light {
  if (hour >= 8 && hour < 17) return "day";
  if ((hour >= 6 && hour < 8) || (hour >= 17 && hour < 20)) return "golden";
  return "night";
}

/** The light right now, whether it was chosen or follows the clock. */
export const lightOf = (light: SceneSettings["light"]): Light =>
  light === "now" ? lightAt(new Date().getHours()) : light;
