import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "@/lib/page-head";
import { PhotographyPage } from "@/components/photography-page";

export const Route = createFileRoute("/photos_/other")({
  head: () =>
    pageHead({
      title: "Elsewhere",
      description: "Photographs by Ajan Raj from places in between the trips.",
      path: "/photos/other",
    }),
  component: () => <PhotographyPage other />,
});
