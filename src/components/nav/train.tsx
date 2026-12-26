import "./train.css";
import { Backdrop } from "./backdrop";
import type { SceneProps } from "./scene";
import { createTrain, STOPS } from "./train-engine";
import { useScene } from "./use-scene";

/** A steam train on a Highland viaduct. It stops under the selected name. */
export default function Train(props: SceneProps) {
  const root = useScene(createTrain, props);
  const { light, weather } = props;
  return (
    <div ref={root} aria-hidden="true" className="nav-scene nav-pane train">
      <Backdrop
        className="train-hills"
        src={`/nav/train/${light}${weather === "clear" ? "" : `-${weather}`}.webp`}
      />
      <Trees />
      <canvas className="train-far" />
      <Viaduct />
      {Array.from({ length: STOPS }, (_, stop) => (
        <span key={stop} className="train-lamp" />
      ))}
      <Engine />
      <canvas className="train-near" />
    </div>
  );
}

/** Groups of pines along the line. The same ones every time. */
const PINES = (() => {
  let state = 7;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  let trees = "";
  let snow = "";
  for (let x = 6; x < 800; x += 26 + random() * 70) {
    const count = 2 + Math.floor(random() * 4);
    for (let i = 0; i < count; i++, x += 6 + random() * 7) {
      const h = 20 + random() * 20;
      const w = h * 0.36;
      const top = 42 - h;
      trees += `M${x} ${top}l${w * 0.5} ${h * 0.38}h${w * -0.22}l${w * 0.42} ${h * 0.32}h${w * -0.24}l${w * 0.5} ${h * 0.4}h${w * -1.92}l${w * 0.5} ${h * -0.4}h${w * -0.24}l${w * 0.42} ${h * -0.32}h${w * -0.22}z`;
      snow += `M${x} ${top}l${w * 0.42} ${h * 0.31}q${w * -0.2} ${h * -0.05} ${w * -0.42} ${h * 0.02}t${w * -0.42} ${h * -0.02}zM${x - w * 0.3} ${top + h * 0.43}l${w * -0.3} ${h * 0.24}q${w * 0.5} ${h * -0.1} ${w * 1.2} 0l${w * -0.3} ${h * -0.24}z`;
    }
  }
  return { trees, snow };
})();

const Trees = () => (
  <svg className="train-trees" viewBox="0 0 700 60" preserveAspectRatio="xMidYMax slice">
    <path d={PINES.trees} />
    <path className="train-snow" d={PINES.snow} />
  </svg>
);

const ARCHES = Array.from({ length: 28 }, (_, i) => `M${i * 27 - 10} 40V16a9.5 9.5 0 0 1 19 0V40`);
const SNOW_ON_WALL = Array.from(
  { length: 50 },
  (_, i) => `${735 - i * 15} ${i % 3 ? 4.2 : 5.4} ${730 - i * 15} 2`,
).join(" ");

const Viaduct = () => (
  <svg className="train-viaduct" viewBox="0 0 620 31" preserveAspectRatio="xMidYMin slice">
    <path
      className="stone"
      fillRule="evenodd"
      d={`M-20 2.5H740V60H-20z${ARCHES.map((arch) => `${arch}z`).join("")}`}
    />
    <path className="edge" d={ARCHES.join("")} />
    <path className="stone" d="M-20 .5H740V4H-20z" />
    <path className="edge" d="M-20 1H740" />
    <path className="edge" strokeDasharray="5 2.5" d="M-20 5.5H740" />
    <path className="train-snow" d={`M-20-1.3H740V2Q${SNOW_ON_WALL}H-20z`} />
  </svg>
);

/** The rails are at y=24. The engine turns the wheels, by their radius. */
function Wheel({ x, radius, spokes }: { x: number; radius: number; spokes?: boolean }) {
  const angles = spokes ? [0, 45, 90, 135] : [0];
  return (
    <g transform={`translate(${x} ${24 - radius})`}>
      <g className="wheel" data-radius={radius}>
        <circle className="tyre" r={radius} />
        {angles.map((angle) => (
          <path
            key={angle}
            className="spoke"
            d={`M${0.5 - radius} 0H${radius - 0.5}`}
            transform={`rotate(${angle})`}
          />
        ))}
        {spokes && <circle className="brass" r="0.9" />}
      </g>
    </g>
  );
}

const WINDOWS = [3, 9.2, 15.4, 21.6, 27.8];

function Coach({ x, passengers }: { x: number; passengers: number[] }) {
  return (
    <g className="coach" data-x={x} transform={`translate(${x} 0)`}>
      <path className="frame" d="M-3 18.5H1" />
      <rect className="maroon" y="6.5" width="35" height="13.5" rx="1.8" />
      <circle className="tail-lamp" cx="-0.6" cy="16" r="1.1" />
      <path className="cream" d="M0 14V8.3a1.8 1.8 0 0 1 1.8-1.8h31.4a1.8 1.8 0 0 1 1.8 1.8V14z" />
      <path className="roof" d="M.8 6.8Q17.5 3.6 34.2 6.8" />
      <path
        className="train-snow"
        d="M-.2 6.2Q17.5 1.3 35.2 6.2 34 7.3 32 6.3 17.5 3.4 3 6.3 1 7.3-.2 6.2z"
      />
      {WINDOWS.map((left) => (
        <rect key={left} className="window" x={left} y="8.6" width="4.2" height="4" rx="0.7" />
      ))}
      {passengers.map((left) => (
        <g key={left} className="passenger">
          <path d={`M${left} 12.6q0-1.5 1.2-1.5t1.2 1.5z`} />
          <circle cx={left + 1.2} cy="10.3" r="0.8" />
        </g>
      ))}
      <path className="frame" d="M3 20.3h9M23 20.3h9" />
      {[5, 10.5, 24.5, 30].map((wheel) => (
        <Wheel key={wheel} x={wheel} radius={2.1} />
      ))}
    </g>
  );
}

const Engine = () => (
  <svg className="train-engine" viewBox="0 0 126 25">
    <defs>
      <linearGradient id="nav-train-ray">
        <stop stopColor="#ffe9ad" stopOpacity="0.5" />
        <stop offset="1" stopColor="#ffe9ad" stopOpacity="0" />
      </linearGradient>
    </defs>
    <path className="ray" d="M124 13L170 3V26z" />
    <Coach x={0} passengers={[10.8, 17, 29.6]} />
    <Coach x={38} passengers={[4.6, 23.2, 29.3]} />
    <path className="frame" d="M74 18.5h4" />
    <path d="M76 11.5h10.5v8.5H76z" />
    <path className="coal" d="M77 11.5q4.5-3 8.5 0z" />
    <Wheel x={78.8} radius={2.1} />
    <Wheel x={84} radius={2.1} />
    <path d="M88 6h9v14h-9z" />
    <path className="black" d="M87 5.4q5.5-2 11 0v1.4H87z" />
    <path className="train-snow" d="M87 5.2q5.5-3.7 11 0v.9q-5.5-2.2-11 0z" />
    <rect className="window" x="90" y="8.2" width="4.6" height="4" rx="0.6" />
    <rect x="96" y="9" width="20" height="8.2" rx="1.2" />
    <path className="band" d="M101 9v8.2M106 9v8.2M111 9v8.2" />
    <rect className="black" x="113.5" y="8.5" width="7" height="9.2" rx="1.6" />
    <path className="black" d="M114.6 2.6h5l-.8 6.2h-3.4z" />
    <path className="brass" d="M114 2h6.2v1.5H114zM103.5 9q0-3.4 2.5-3.4t2.5 3.4z" />
    <path className="black" d="M95 17.2h27v2.6H95z" />
    <path className="buffer" d="M121 16.5h1.8v4.6H121zM122.8 17.6h1.4v2.2h-1.4z" />
    <circle className="head-lamp" cx="121" cy="11.8" r="1.5" />
    <Wheel x={93} radius={3.7} spokes />
    <Wheel x={101.5} radius={3.7} spokes />
    <Wheel x={110} radius={3.7} spokes />
    <Wheel x={117.5} radius={2.1} />
    <path className="rod" d="M93 20.3h24" />
  </svg>
);
