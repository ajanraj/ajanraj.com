import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Link, type LinkProps } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { PhotoGallery, PhotoPreview, PREVIEW_COUNT } from "./photo-gallery";
import {
  knownTripName,
  PhotoCollectionSkeleton,
  PhotoIndexSkeleton,
  TextSkeleton,
} from "./photography-skeleton";
import { Skeleton } from "./ui/skeleton";
import { enterMotion } from "@/components/motion/enter";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import type { Photo, PhotoInventory } from "@/lib/photography/types";

export function PhotographyPage({ tripId, other = false }: { tripId?: string; other?: boolean }) {
  const index = !tripId && !other;
  const reduceMotion = useReducedMotion();
  // UTC, so the server and browser agree on the year.
  const [year] = useState(() => new Date().getUTCFullYear());
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["photos"],
    queryFn: async (): Promise<PhotoInventory> => {
      const response = await fetch("/api/photos");
      if (!response.ok) throw new Error("Unable to load photographs");
      return response.json();
    },
    retry: false,
  });
  // On a direct visit the trips arrive after the router has already tried to find the linked one.
  const [loadedLate] = useState(isPending);
  const trip = data?.trips.find((item) => item.id === tripId);
  // Until the photos load, only trips from our own list have a name to show.
  const tripTitle = data
    ? (trip?.name ?? "Trip not found")
    : (knownTripName(tripId) ?? (isError ? "Photos" : <TextSkeleton>Photographs</TextSkeleton>));
  return (
    <motion.main className="page-inset" {...enterMotion({ reduceMotion, y: 0, duration: 0.32 })}>
      <motion.div {...enterMotion({ reduceMotion, y: 22, delay: 0.04 })}>
        {/* In the reading column like every other page. Only the photos below it are wider. */}
        {index && <h1 className="page-title">Photos</h1>}
        {!index && (
          <CollectionHeader
            tripId={tripId}
            title={other ? OTHER_PHOTOS : tripTitle}
            details={
              trip ? (
                <p>
                  {trip.startDate && trip.endDate && `${trip.startDate} – ${trip.endDate} · `}
                  {photoCount(trip.count)}
                </p>
              ) : (
                isPending && tripId && <TextSkeleton>10 photos</TextSkeleton>
              )
            }
          />
        )}
      </motion.div>
      {/* Only fades, because a linked trip has to be in its place when the page scrolls to it. */}
      <motion.div {...enterMotion({ reduceMotion, y: 0, delay: 0.1 })}>
        <div className={index && !isError ? "photography-wide" : undefined}>
          {isPending ? (
            <>
              <p role="status" className="sr-only">
                Loading photographs…
              </p>
              {index ? <PhotoIndexSkeleton /> : <PhotoCollectionSkeleton />}
            </>
          ) : isError ? (
            <div className="mt-8" role="alert">
              <p>Photographs could not be loaded.</p>
              <button
                className="mt-4 underline underline-offset-4"
                type="button"
                onClick={() => void refetch()}
              >
                Retry
              </button>
            </div>
          ) : (
            <PhotoCollection data={data} tripId={tripId} other={other} loadedLate={loadedLate} />
          )}
        </div>
      </motion.div>
      <Link
        to="/gear"
        className="mt-8 inline-block text-xs text-muted-foreground underline underline-offset-4"
      >
        See the gear I use
      </Link>
      <p className="mt-4 text-xs text-muted-foreground">
        © {year} Ajan Raj. All photos are my original work and may not be used, reproduced, or
        distributed without permission.
      </p>
    </motion.main>
  );
}

/** The top of a trip, or of the photos without one. It stays put while the photos load. */
function CollectionHeader({
  tripId,
  title,
  details,
}: {
  tripId?: string;
  title: ReactNode;
  details?: ReactNode;
}) {
  return (
    <>
      <h1 className="page-title">{title}</h1>
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm text-muted-foreground">
        {details}
        <Link
          to="/photos"
          hash={tripId ?? OTHER_ID}
          className="underline underline-offset-4 hover:text-foreground"
        >
          ← All photographs
        </Link>
      </div>
    </>
  );
}

function PhotoCollection({
  data,
  tripId,
  other,
  loadedLate,
}: {
  data: PhotoInventory;
  tripId?: string;
  other: boolean;
  loadedLate: boolean;
}) {
  const trip = data.trips.find((item) => item.id === tripId);
  const findPhotos = photoFinder(data);
  if (!tripId && !other) {
    return (
      <>
        {data.trips.some((item) => item.count > 0) ? (
          <TripIndex data={data} findPhotos={findPhotos} scrollToHash={loadedLate} />
        ) : (
          <div className="mt-10">
            <PhotoGallery photos={findPhotos(data.unorganized)} name="Photos" />
          </div>
        )}
      </>
    );
  }
  return (
    <>
      {trip?.introduction && (
        <p className="mt-4 whitespace-pre-line text-muted-foreground">{trip.introduction}</p>
      )}
      <div className="photography-wide mt-10">
        {tripId && !trip ? (
          <p>This trip does not exist. Choose a trip from All photographs.</p>
        ) : (
          <PhotoGallery
            key={tripId ?? "other"}
            photos={findPhotos(trip?.photoNames ?? data.unorganized)}
            name={trip?.name ?? OTHER_PHOTOS}
          />
        )}
      </div>
    </>
  );
}

const OTHER_PHOTOS = "Elsewhere";
const OTHER_ID = "elsewhere";

const photoCount = (count: number) => `${count} ${count === 1 ? "photo" : "photos"}`;

/** Looks photos up by name, skipping any that are no longer in storage. */
function photoFinder(data: PhotoInventory) {
  const byName = new Map(data.photos.map((photo) => [photo.name, photo]));
  return (names: string[]) =>
    names.flatMap((name) => {
      const photo = byName.get(name);
      return photo ? [photo] : [];
    });
}

function TripIndex({
  data,
  findPhotos,
  scrollToHash,
}: {
  data: PhotoInventory;
  findPhotos: (names: string[]) => Photo[];
  scrollToHash: boolean;
}) {
  useEffect(() => {
    if (scrollToHash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [scrollToHash]);
  const trips = data.trips.filter((trip) => trip.count > 0);
  return (
    <div className="trip-index">
      <TripHorizon trips={trips} findPhotos={findPhotos} />
      {trips.map((trip) => {
        const names = trip.cover
          ? [trip.cover, ...trip.photoNames.filter((name) => name !== trip.cover)]
          : trip.photoNames;
        return (
          <TripSection
            key={trip.id}
            id={trip.id}
            name={trip.name}
            photos={findPhotos(names)}
            link={{ to: "/photos/trips/$tripId", params: { tripId: trip.id } }}
          />
        );
      })}
      {data.unorganized.length > 0 && (
        <TripSection
          id={OTHER_ID}
          name={OTHER_PHOTOS}
          photos={findPhotos(data.unorganized)}
          link={{ to: "/photos/other" }}
        />
      )}
    </div>
  );
}

/** One photo per trip, each shifted so every horizon falls on the same line. */
function TripHorizon({
  trips,
  findPhotos,
}: {
  trips: PhotoInventory["trips"];
  findPhotos: (names: string[]) => Photo[];
}) {
  const slices = trips.flatMap((trip) => {
    const [chosen] = trip.horizon ? findPhotos([trip.horizon.photo]) : [];
    if (trip.horizon && chosen)
      return [{ trip, photo: chosen, x: trip.horizon.x, y: trip.horizon.y }];
    const [cover] = trip.cover ? findPhotos([trip.cover]) : [];
    return cover ? [{ trip, photo: cover, x: 0.5, y: 0.5 }] : [];
  });
  const lowest = Math.max(...slices.map((slice) => slice.y));
  return (
    <nav aria-label="Trips" className="trip-horizon">
      {slices.map(({ trip, photo, x, y }) => {
        const shift: CSSProperties & { "--shift": number } = { "--shift": lowest - y };
        return (
          <Link
            key={trip.id}
            to="/photos"
            hash={trip.id}
            activeOptions={{ includeHash: true }}
            // Choosing the current trip again would restore the old scroll position, not jump to it.
            onClick={(event) => {
              if (window.location.hash !== `#${trip.id}`) return;
              event.preventDefault();
              document.getElementById(trip.id)?.scrollIntoView();
            }}
            className="trip-slice"
            style={shift}
          >
            <span className="trip-slice-photo">
              <SlicePhoto src={photo.thumbnail} x={x} />
            </span>
            <span className="trip-slice-name">{trip.name}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function SlicePhoto({ src, x }: { src: string; x: number }) {
  const [settled, setSettled] = useState(false);
  return (
    <>
      {!settled && <Skeleton className="absolute inset-0 rounded-none" />}
      <img
        alt=""
        decoding="async"
        onLoad={() => setSettled(true)}
        onError={() => setSettled(true)}
        referrerPolicy="no-referrer"
        src={src}
        style={{ objectPosition: `${x * 100}%` }}
      />
    </>
  );
}

function TripSection({
  id,
  name,
  photos,
  link,
}: {
  id: string;
  name: string;
  photos: Photo[];
  link: Pick<LinkProps, "to" | "params">;
}) {
  const label = `${photos.length > PREVIEW_COUNT ? "All " : ""}${photoCount(photos.length)}`;
  return (
    <section id={id} className="trip-section">
      <div className="mb-3.5 flex items-baseline justify-between gap-4">
        <h2 className="font-heading text-3xl leading-none sm:text-[2.75rem]">{name}</h2>
        <Link
          {...link}
          aria-label={`${label} from ${name}`}
          className="shrink-0 py-2 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          {label}
        </Link>
      </div>
      <PhotoPreview photos={photos} name={name} />
    </section>
  );
}
