import "./sea.css";
import { Backdrop } from "./backdrop";
import type { SceneProps } from "./scene";
import { createSea } from "./sea-engine";
import { useScene } from "./use-scene";

/** The harbour at Margate. The moon hangs over the selected name, or the sun by day. */
export default function Sea(props: SceneProps) {
  const root = useScene(createSea, props);
  const { light, weather } = props;
  return (
    <div ref={root} aria-hidden="true" className="nav-scene nav-pane sea">
      <Backdrop
        className="sea-painting"
        src={`/nav/sea/${light}${weather === "clear" ? "" : `-${weather}`}.webp`}
      />
      <canvas />
      <svg className="sea-boat" width="26" height="28" viewBox="0 0 26 28">
        <path className="hull" d="M12.3 1.5h1.1V22h-1.1z" />
        <path className="sail" d="M14.2 2.5Q22.5 11 22 19.2q-4-1.5-7.8-.4z" />
        <path className="jib" d="M11.6 5Q5 12 4.2 19.2q3.7-1.4 7.4-.5z" />
        <path className="hull" d="M2 21.5q11 2 22.5 0-1.5 5-4.5 5H6.5q-3 0-4.5-5z" />
        <circle className="lantern" cx="23" cy="19.5" r="1.3" />
      </svg>
    </div>
  );
}
