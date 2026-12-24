import { useEffect, useState, type CSSProperties } from "react";
import { Maximize2 } from "lucide-react";
import { Link, useNavigate, useSearch, type LinkProps } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { PhotoGallery, PhotoPreview, PREVIEW_COUNT } from "./photo-gallery";
import { knownTripName, PhotoCollectionSkeleton, PhotoIndexSkeleton } from "./photography-skeleton";
import { FullView } from "./painting/full-view";
import { placeForPage } from "./painting/places";
import { Skeleton } from "./ui/skeleton";
import type { Photo, PhotoInventory } from "@/lib/photography/types";

export function PhotographyPage({ tripId, other = false }: { tripId?: string; other?: boolean }) {
  const index = !tripId && !other;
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
  return (
    <main className="page-inset border-t border-dashed pt-8">
      {(tripId || other) && (
        <Link
          to="/photos"
          hash={tripId ?? OTHER_ID}
          className="mb-6 inline-block text-sm underline underline-offset-4"
        >
          ← All photographs
        </Link>
      )}
      {/* In the reading column like every other page. Only the photos below it are wider. */}
      {(index || isError) && (
        <div className="flex items-end justify-between gap-4">
          <h1 className="page-title">Photos</h1>
          {index && <PaintingToggle />}
        </div>
      )}
      <div className={index ? "photography-wide" : undefined}>
        {isPending ? (
          <>
            <p role="status" className="sr-only">
              Loading photographs…
            </p>
            {index ? (
              <PhotoIndexSkeleton />
            ) : (
              <PhotoCollectionSkeleton
                title={other ? OTHER_PHOTOS : knownTripName(tripId)}
                count={!other}
              />
            )}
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
    </main>
  );
}

/** Turns the whole page into the painting and back. */
function PaintingToggle() {
  const navigate = useNavigate();
  const open = useSearch({ strict: false, select: ({ view }) => view === "painting" });
  return (
    <>
      <Link
        to="/photos"
        search={{ view: "painting" }}
        resetScroll={false}
        className="mb-1 flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <Maximize2 aria-hidden="true" size={16} />
        Full painting
      </Link>
      {open && (
        <FullView
          start={placeForPage("/photos")}
          onClose={() => void navigate({ to: "/photos", replace: true, resetScroll: false })}
        />
      )}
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
  const title = other ? OTHER_PHOTOS : (trip?.name ?? "Trip not found");
  return (
    <>
      <h1 className="page-title">{title}</h1>
      {trip && (
        <p className="mt-2 text-sm text-muted-foreground">
          {trip.startDate && trip.endDate && `${trip.startDate} – ${trip.endDate} · `}
          {photoCount(trip.count)}
        </p>
      )}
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
            name={title}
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
