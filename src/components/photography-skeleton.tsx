import type { CSSProperties } from "react";
import { PREVIEW_COUNT } from "./photo-gallery";
import { Skeleton } from "./ui/skeleton";
import { trips as tripData } from "@/data/photography.json";
import type { Trip } from "@/lib/photography/metadata";

// Known before the photo list loads, so the placeholders can take the real trips' shape.
const trips: Trip[] = tripData;
const GALLERY_TILES = 10;

/** The name of a trip, if it is one of ours. */
export const knownTripName = (id?: string) => trips.find((trip) => trip.id === id)?.name;

/** A block exactly as large as the text it stands for. */
function TextSkeleton({ children }: { children: string }) {
  return <Skeleton className="w-fit bg-primary/20 text-transparent">{children}</Skeleton>;
}

/** Stands in for the photos index, with every block where the real page puts it. */
export function PhotoIndexSkeleton() {
  const horizons = trips.map((trip) => trip.horizon?.y ?? 0.5);
  const lowest = Math.max(...horizons);
  return (
    <div aria-hidden="true" className="trip-index pointer-events-none select-none">
      <div className="trip-horizon">
        {trips.map((trip, index) => {
          const shift: CSSProperties & { "--shift": number } = {
            "--shift": lowest - horizons[index],
          };
          return (
            <div key={trip.id} className="trip-slice" style={shift}>
              <div className="trip-slice-photo">
                <Skeleton className="size-full rounded-none" />
              </div>
              <div className="trip-slice-name">
                <div className="flex justify-center">
                  <TextSkeleton>{trip.name}</TextSkeleton>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {trips.map((trip) => (
        <section key={trip.id} className="trip-section">
          <div className="mb-3.5 flex items-baseline justify-between gap-4">
            <div className="font-heading text-3xl leading-none sm:text-[2.75rem]">
              <TextSkeleton>{trip.name}</TextSkeleton>
            </div>
            <div className="shrink-0 py-2 text-sm">
              <TextSkeleton>All 10 photos</TextSkeleton>
            </div>
          </div>
          <div className="photo-preview photo-preview-featured">
            {Array.from({ length: PREVIEW_COUNT }, (_, tile) => (
              <div key={tile} className="photo-trigger photo-tile">
                <Skeleton className="size-full rounded-none" />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/** Stands in for one collection. The title is real when already known; only trips show a count. */
export function PhotoCollectionSkeleton({ title, count }: { title?: string; count: boolean }) {
  return (
    <>
      <h1 className="page-title">{title ?? <TextSkeleton>Photographs</TextSkeleton>}</h1>
      <div aria-hidden="true" className="pointer-events-none select-none">
        {count && (
          <div className="mt-2 text-sm">
            <TextSkeleton>10 photos</TextSkeleton>
          </div>
        )}
        <div className="photography-wide mt-10 grid gap-4 sm:grid-cols-4 lg:grid-cols-5">
          {Array.from({ length: GALLERY_TILES }, (_, tile) => (
            <div key={tile} className="photo-trigger aspect-[3/4]">
              <Skeleton className="size-full rounded-none" />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
