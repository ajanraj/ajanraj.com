import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { WEATHERS } from "./painter";
import { PLACES, type Place } from "./places";
import { changeScene, LIGHT_CHOICES, useSceneSettings } from "./scene-settings";

// Short, so the whole bar fits on one line of a narrow phone. Very large text makes it wrap.
const LIGHT_NAMES = { now: "Now", day: "Day", golden: "Golden", night: "Night" };
const WEATHER_NAMES = { clear: "Clear", mist: "Mist", rain: "Rain", snow: "Snow" };

/** The small bar that changes a painting. Its children are buttons for the end of the bar. */
export function SceneControls({
  place,
  onPlaceChange,
  children,
}: {
  place: Place;
  onPlaceChange: (place: Place) => void;
  children: ReactNode;
}) {
  const { light, weather } = useSceneSettings();
  return (
    <div
      role="group"
      aria-label="Change the painting"
      className="pointer-events-auto flex max-w-[calc(100vw-1rem)] flex-wrap items-center justify-center rounded-3xl border border-border/40 bg-background/80 px-1 text-foreground shadow-lg"
    >
      <Choice
        label="Place"
        value={place.id}
        options={PLACES.map(({ id, name }) => [id, name])}
        onChange={(id) => onPlaceChange(PLACES.find((item) => item.id === id) ?? place)}
      />
      <Choice
        label="Light"
        value={light}
        options={LIGHT_CHOICES.map((id) => [id, LIGHT_NAMES[id]])}
        onChange={(id) => changeScene({ light: id })}
      />
      <Choice
        label="Weather"
        value={weather}
        options={WEATHERS.map((id) => [id, WEATHER_NAMES[id]])}
        onChange={(id) => changeScene({ weather: id })}
      />
      {children}
    </div>
  );
}

export const barButtonClass =
  "grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:size-11";

function Choice<Value extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: Value;
  options: [Value, string][];
  onChange: (value: Value) => void;
}) {
  return (
    <span className="relative flex items-center">
      <select
        aria-label={label}
        value={value}
        onChange={(event) => {
          const chosen = options.find(([id]) => id === event.target.value);
          if (chosen) onChange(chosen[0]);
        }}
        // On touch screens the text is 16px, because iOS zooms the page in on anything smaller.
        className="field-sizing-content h-9 cursor-pointer appearance-none rounded-full bg-transparent pr-6 pl-2.5 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:h-11 pointer-coarse:pr-5 pointer-coarse:pl-2 pointer-coarse:text-base pointer-coarse:max-[22rem]:pr-2"
      >
        {options.map(([id, name]) => (
          <option key={id} value={id} className="bg-card text-card-foreground">
            {name}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-2 size-3 text-muted-foreground pointer-coarse:right-1 pointer-coarse:max-[22rem]:hidden"
      />
    </span>
  );
}
