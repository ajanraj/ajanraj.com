const WOOL = [
  [15.5, 22, 8],
  [21, 15, 8],
  [30, 12, 8.5],
  [39, 14.5, 8],
  [44, 21, 7.5],
  [42, 28, 7.5],
  [33, 31, 8],
  [23, 31, 8],
  [15, 28, 6.5],
  [30, 22, 12],
];
const CURLS = [
  [14, 20],
  [25, 14],
  [34, 20],
  [22, 25],
];

interface Look {
  darkFace?: boolean;
  /** Lambs have a larger head for their size. */
  lamb?: boolean;
  /** What it always wears, and what it puts on in the rain and snow. */
  children?: React.ReactNode;
  umbrella?: boolean;
}

/** Faces right. The scene turns it around, moves its legs and lets it graze. */
export function Sheep({ darkFace, lamb, umbrella, children }: Look) {
  const face = darkFace ? "#42365a" : "#f8dcc4";
  return (
    <div className="sheep" data-lamb={lamb}>
      <svg viewBox="0 0 64 46">
        <ellipse cx="31" cy="44.5" rx="22" ry="2.2" fill="#163c2a" opacity="0.32" />
        <g className="sheep-body">
          <g stroke={darkFace ? "#3a2f4e" : "#6b5566"} strokeWidth="3.3" strokeLinecap="round">
            {LEGS.map((x) => (
              <path key={x} className="sheep-leg" d={`M${x} 31v11.5`} />
            ))}
          </g>
          {umbrella && <Umbrella />}
          <g fill="url(#nav-wool)">
            <circle cx="8.5" cy="21" r="3.8" />
            {WOOL.map(([x, y, r]) => (
              <circle key={`${x} ${y}`} cx={x} cy={y} r={r} />
            ))}
          </g>
          <g className="sheep-curls">
            {CURLS.map(([x, y]) => (
              <path key={`${x} ${y}`} d={`M${x} ${y}q1-3.5 4-3t2 3.5-2.5 1.5`} />
            ))}
            <path d="M33 30q1-3 3.5-2.5t1.5 3M14 30q1-3 3.5-2.5t1.5 3" />
          </g>
          <path className="sheep-shine" d="M16 12.5q6-6.5 14-7.5" />
          <g className="sheep-neck">
            <g className="sheep-head">
              <g transform={lamb ? "translate(47 22) scale(1.15) translate(-47 -22)" : undefined}>
                <path
                  fill={face}
                  d="M46 10.5Q55 8.5 58.5 16q2.5 6 1 9.5-2 4-6.5 3.2Q46 27 44.5 19z"
                />
                <ellipse
                  cx="57"
                  cy="24"
                  rx="3.9"
                  ry="3.5"
                  fill={darkFace ? "#5e5078" : "#ffeede"}
                />
                <path
                  fill={darkFace ? "#2a2038" : "#e8849a"}
                  d="M57.5 22.5q1.4-.5 2.3.300-.8 1.5-2.3-.3"
                />
                <path
                  fill="none"
                  stroke={darkFace ? "#2a2038" : "#b8697a"}
                  strokeWidth="0.8"
                  strokeLinecap="round"
                  d="M58.7 23.7q-.2 1.7-2.5 1.8"
                />
                <ellipse cx="51.5" cy="22.5" rx="2.2" ry="1.4" fill="#ff8fa6" opacity="0.6" />
                <circle cx="53.3" cy="17.5" r="2" fill={darkFace ? "#fff" : "#2e2440"} />
                {darkFace ? (
                  <circle cx="53.7" cy="17.7" r="1.25" fill="#1c1428" />
                ) : (
                  <circle cx="53.9" cy="16.9" r="0.65" fill="#fff" />
                )}
                <path className="sheep-eyelid" fill={face} d="M51 17.5q2.3 1.5 4.6 0V15h-4.6z" />
                <g className="sheep-ear">
                  <path fill={face} d="M46.5 14.5q-7 .5-8.5 6 5 2.5 9.5-2.5z" />
                  <path
                    fill="#f2a3b3"
                    opacity="0.75"
                    d="M45.5 15.8q-4.5.800-5.8 4 3.3.800 6-2.3z"
                  />
                </g>
                <g fill="url(#nav-wool)">
                  <circle cx="46.5" cy="11" r="4" />
                  <circle cx="51" cy="8.8" r="4" />
                  <circle cx="54.5" cy="11.5" r="2.9" />
                </g>
                {children}
              </g>
            </g>
          </g>
        </g>
      </svg>
    </div>
  );
}

/** Where the legs meet the body, from the tail. */
export const LEGS = [18, 23.5, 37, 42];

export const Wool = () => (
  <svg className="absolute size-0">
    <linearGradient id="nav-wool" gradientUnits="userSpaceOnUse" x1="0" y1="4" x2="0" y2="39">
      <stop stopColor="#fffefa" />
      <stop offset="0.5" stopColor="#fff5e6" />
      <stop offset="1" stopColor="#dcc6d2" />
    </linearGradient>
  </svg>
);

export const Bell = () => (
  <>
    <path className="ribbon" stroke="#e0443b" strokeWidth="2.6" d="M43 27q5 4 10 .5" />
    <circle cx="48.5" cy="31.5" r="2.6" fill="#ffcf4a" />
    <path stroke="#b97a18" strokeWidth="0.8" d="M46.6 32.3h3.8" />
  </>
);

export const Bow = () => (
  <>
    <path fill="#5aa7f0" d="M47.5 29l-4.5-2.5v5zM47.5 29l4.5-2.5v5z" />
    <circle cx="47.5" cy="29" r="1.3" fill="#2f78c8" />
  </>
);

const PETALS = Array.from({ length: 5 }, (_, i) => (i * Math.PI * 2) / 5);

export const FlowerCrown = () =>
  [
    { x: 45, y: 8.5, r: 2.1, petal: "#ff7fa8", heart: "#ffd84f" },
    { x: 50, y: 5.8, r: 2.3, petal: "#fffaf2", heart: "#ffb52e" },
    { x: 54.8, y: 8.6, r: 2, petal: "#7fa3ff", heart: "#ffd84f" },
  ].map(({ x, y, r, petal, heart }) => (
    <g key={x} transform={`translate(${x} ${y})`} fill={petal}>
      {PETALS.map((angle) => (
        <circle
          key={angle}
          cx={(Math.cos(angle) * r).toFixed(2)}
          cy={(Math.sin(angle) * r).toFixed(2)}
          r={r * 0.78}
        />
      ))}
      <circle r={r * 0.6} fill={heart} />
    </g>
  ));

export const WoollyHat = ({ color, rib }: { color: string; rib: string }) => (
  <g className="sheep-wear" data-in="snow">
    <path fill={color} d="M42.5 9.5Q43-1.5 50.5-1.5T58.5 9.5z" />
    <path fill="none" stroke={rib} d="M46.5 1.5q-1.5 3.5-1.5 7M50.5-1v9.5M54.5 1.5q1.5 3.5 1.5 7" />
    <rect x="41" y="7.5" width="19" height="4.3" rx="2.1" fill="#fff" />
    <circle cx="50.5" cy="-3" r="3.3" fill="#fff" />
  </g>
);

export const Scarf = ({ color, stripe }: { color: string; stripe: string }) => (
  <g className="sheep-wear" data-in="snow">
    <path className="ribbon" stroke={color} strokeWidth="4.6" d="M42.5 26.5q5.5 5 11.5.800" />
    <path fill={color} d="M44.5 28l-2.5 10.5 4.8.800 1.7-10z" />
    <path
      stroke={stripe}
      strokeWidth="1.3"
      d="M43.3 33l4.7.800M42.5 36.3l4.7.800M46 27.2v3.6M50 28v3.2"
    />
  </g>
);

export const RainHat = () => (
  <g className="sheep-wear" data-in="rain">
    <path fill="#ffd02e" d="M44 8.5q.5-9 7.5-9t7 9z" />
    <path fill="#f5b912" d="M38 12.5q6-6.5 14-5.5t10.5 4.5q-3 1.2-6.5-.3-8-2-18 1.3z" />
    <path className="ribbon" stroke="#fff3b8" strokeWidth="1.2" d="M47.5 1.5q-1.5 2.5-1.5 5.5" />
  </g>
);

const Umbrella = () => (
  <g className="sheep-wear sheep-umbrella" data-in="rain">
    <g transform="translate(2 9) scale(.92)">
      <path className="ribbon" stroke="#5b4334" strokeWidth="1.5" d="M27 9V-22.5" />
      <path
        fill="#e2443c"
        d="M5-3Q6-19 27-20 48-19 49-3q-3.7-3.3-7.3 0-3.7-3.3-7.4 0-3.6-3.3-7.3 0-3.7-3.3-7.3 0-3.7-3.3-7.4 0-3.6-3.3-7.3 0z"
      />
      <path fill="#ff7b66" d="M27-20Q19.5-14 19.7-3q3.6-3.3 7.3 0 3.7-3.3 7.3 0Q34.5-14 27-20z" />
    </g>
  </g>
);
