/**
 * The places the site can paint, each from one of my photos in public/paintings.
 *
 * Positions are measured on the photo scaled to 420 wide, whatever size the file is. To add a place,
 * save the photo there and trace where its sky ends, from left to right.
 */
export interface Place {
  id: string;
  name: string;
  /** Height of the photo when it is 420 wide. */
  height: number;
  horizon: number;
  /** How far down a narrow strip the horizon sits, to keep what matters above it in view. */
  stripHorizon: number;
  /** Water that shimmers and catches the sun or moon. */
  water: boolean;
  /** Where the sky ends, as [x, y] points. */
  skyline: [number, number][];
  /** The same without anything narrow standing in the sky, so clouds can pass behind it. */
  cloudline?: [number, number][];
  /** Left and right edge of that narrow thing. */
  tower?: [number, number];
  /** Where the sun and moon stand, as a fraction of the width of the painting. */
  sun: number;
}

export const PLACES: Place[] = [
  {
    id: "margate",
    name: "Margate",
    height: 560,
    horizon: 382,
    stripHorizon: 0.72,
    water: true,
    skyline: [
      [0, 382],
      [272, 382],
      [276, 313],
      [284, 312],
      [288, 320],
      [292, 382],
      [328, 382],
      [344, 371],
      [384, 372],
      [388, 378],
      [420, 382],
    ],
    cloudline: [
      [0, 382],
      [224, 382],
      [228, 362],
      [328, 362],
      [344, 351],
      [384, 352],
      [420, 362],
    ],
    tower: [262, 300],
    sun: 0.3,
  },
  {
    id: "sisters",
    name: "Seven Sisters",
    height: 560,
    horizon: 220,
    stripHorizon: 0.5,
    water: true,
    skyline: [
      [0, 206],
      [12, 205],
      [36, 210],
      [76, 212],
      [88, 216],
      [112, 216],
      [132, 212],
      [160, 220],
      [420, 220],
    ],
    sun: 0.68,
  },
  {
    id: "snowdonia",
    name: "Snowdonia",
    height: 560,
    horizon: 287,
    stripHorizon: 0.8,
    water: true,
    skyline: [
      [0, 235],
      [28, 233],
      [76, 247],
      [140, 244],
      [184, 228],
      [212, 213],
      [240, 196],
      [264, 184],
      [296, 181],
      [332, 168],
      [384, 157],
      [420, 157],
    ],
    sun: 0.42,
  },
  {
    id: "cornwall",
    name: "Cornwall",
    height: 560,
    horizon: 217,
    stripHorizon: 0.16,
    water: true,
    skyline: [
      [0, 216],
      [420, 216],
    ],
    sun: 0.62,
  },
  {
    id: "peak-district",
    name: "Peak District",
    height: 630,
    horizon: 264,
    stripHorizon: 0.42,
    water: false,
    skyline: [
      [0, 254],
      [56, 260],
      [120, 252],
      [200, 255],
      [336, 258],
      [420, 255],
    ],
    sun: 0.42,
  },
  {
    id: "highlands",
    name: "Highlands",
    height: 560,
    horizon: 316,
    stripHorizon: 0.76,
    water: false,
    skyline: [
      [0, 218],
      [36, 246],
      [40, 236],
      [80, 214],
      [116, 204],
      [152, 210],
      [196, 234],
      [256, 268],
      [288, 257],
      [344, 221],
      [376, 198],
      [412, 166],
      [420, 164],
    ],
    sun: 0.42,
  },
];

/** The place each page is painted with. */
const PAGES = new Map([
  ["/", "margate"],
  ["/writing", "cornwall"],
  ["/projects", "highlands"],
  ["/photos", "sisters"],
  ["/gear", "snowdonia"],
  ["/photos/trips/kent-coast", "margate"],
  ["/photos/trips/cornwall", "cornwall"],
  ["/photos/trips/snowdonia", "snowdonia"],
  ["/photos/trips/peak-district", "peak-district"],
  ["/photos/trips/edinburgh", "highlands"],
]);

/** Any other page, like a post or a project, gets a place of its own that never changes. */
export function placeForPage(pathname: string): Place {
  const path = pathname.replace(/(.)\/$/, "$1");
  const chosen = PLACES.find((place) => place.id === PAGES.get(path));
  if (chosen) return chosen;
  // Not the place of the page it was opened from, so that moving there changes the picture.
  const parent = PAGES.get(path.slice(0, path.lastIndexOf("/")));
  const others = PLACES.filter((place) => place.id !== parent);
  let sum = 0;
  for (const letter of path) sum = (sum * 31 + (letter.codePointAt(0) ?? 0)) % 9973;
  return others[sum % others.length];
}
