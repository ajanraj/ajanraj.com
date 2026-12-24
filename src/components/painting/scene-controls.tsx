import { WEATHERS } from "./painter";
import { PLACES } from "./places";
import { changeScene, LIGHT_CHOICES, useSceneSettings } from "./scene-settings";

const LIGHT_NAMES = {
  now: "right now",
  day: "by day",
  golden: "at golden hour",
  night: "at night",
};
const WEATHER_NAMES = { clear: "clear", mist: "in mist", rain: "in the rain", snow: "in snow" };

/** A caption for the painting whose words can be changed. */
export function SceneControls({
  place,
  onPlaceChange,
}: {
  place: string;
  onPlaceChange: (id: string) => void;
}) {
  const { light, weather } = useSceneSettings();
  return (
    <div
      role="group"
      aria-label="Change the painting"
      className="flex flex-wrap items-center gap-x-3 text-sm"
    >
      <Choice
        label="Place"
        value={place}
        options={PLACES.map(({ id, name }) => [id, name])}
        onChange={onPlaceChange}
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
    </div>
  );
}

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
    <select
      aria-label={label}
      value={value}
      onChange={(event) => {
        const chosen = options.find(([id]) => id === event.target.value);
        if (chosen) onChange(chosen[0]);
      }}
      className="field-sizing-content min-h-9 cursor-pointer border-b border-dashed border-border bg-transparent pr-1 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
    >
      {options.map(([id, name]) => (
        <option key={id} value={id} className="bg-card text-card-foreground">
          {name}
        </option>
      ))}
    </select>
  );
}
