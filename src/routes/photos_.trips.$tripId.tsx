import { createFileRoute } from "@tanstack/react-router";
import { PhotographyPage } from "@/components/photography-page";
import { knownTripName } from "@/components/photography-skeleton";
import { pageHead } from "@/lib/page-head";

export const Route = createFileRoute("/photos_/trips/$tripId")({
  head: ({ params }) => {
    const name = knownTripName(params.tripId);
    if (!name) return { meta: [{ title: "Trip photographs | Ajan Raj" }] };
    return pageHead({
      title: name,
      description: `Photographs of ${name} by Ajan Raj.`,
      path: `/photos/trips/${params.tripId}`,
    });
  },
  component: TripPage,
});
function TripPage() {
  const { tripId } = Route.useParams();
  return <PhotographyPage tripId={tripId} />;
}
