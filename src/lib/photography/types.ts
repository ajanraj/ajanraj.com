import type { Trip } from "./metadata";

export interface Photo {
  name: string;
  thumbnail: string;
  fullSize: string;
  /** Loaded only when someone zooms in. */
  zoom: string;
  original: string;
  lastModified?: string;
  size: number;
  width?: number;
  height?: number;
  trip?: string;
  order?: number;
  alt: string;
  camera: string;
}
export interface PhotoInventory {
  photos: Photo[];
  trips: (Omit<Trip, "cover"> & { cover?: string; count: number; photoNames: string[] })[];
  unorganized: string[];
  warnings: string[];
}
