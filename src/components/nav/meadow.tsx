import "./meadow.css";
import { Backdrop } from "./backdrop";
import { createMeadow, LAYERS } from "./meadow-engine";
import type { SceneProps } from "./scene";
import { Bell, Bow, FlowerCrown, RainHat, Scarf, Sheep, Wool, WoollyHat } from "./sheep";
import { useScene } from "./use-scene";

/** Sheep in the countryside, behind a pane of frosted glass that stands in a garden. */
export default function Meadow(props: SceneProps) {
  const root = useScene(createMeadow, props);
  const { light, weather } = props;
  const season = weather === "snow" ? `${light}-snow` : light;
  return (
    <div ref={root} aria-hidden="true" className="nav-scene meadow">
      <Wool />
      <div className="nav-pane meadow-land">
        {LAYERS.map((layer) => (
          <div key={layer} className={`meadow-layer meadow-${layer}`}>
            <Backdrop src={`/nav/meadow/${layer}-${season}.webp`} />
            {layer === "far" && (
              <div
                className="meadow-clouds"
                style={{ backgroundImage: `url(/nav/meadow/cloud-${light}.webp)` }}
              />
            )}
          </div>
        ))}
        <canvas className="meadow-life" />
        <div className="meadow-weather" />
      </div>
      <canvas className="meadow-hedge" />
      <div className="nav-pane meadow-flock">
        <Sheep darkFace>
          <Bell />
          <WoollyHat color="#d9413a" rib="#a92a2c" />
        </Sheep>
        <Sheep umbrella>
          <FlowerCrown />
          <Scarf color="#2f9e6d" stripe="#ffe08a" />
        </Sheep>
        <Sheep lamb>
          <Bow />
          <WoollyHat color="#3f86dd" rib="#2a62ad" />
          <RainHat />
        </Sheep>
        <Sheep lamb darkFace>
          <Scarf color="#8b5fd0" stripe="#ffd0e4" />
        </Sheep>
        <div className="meadow-fog" />
      </div>
      <div className="meadow-frost" />
      <div className="meadow-glass" />
      <canvas className="meadow-garden" />
    </div>
  );
}
