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
    </div>
  );
}
