import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "@/lib/page-head";
import { PhotographyPage } from "@/components/photography-page";

export const Route = createFileRoute("/photos")({
  head: () =>
    pageHead({
      title: "Photos",
      description: "Travel and everyday photographs by Ajan Raj, organized by trip.",
      path: "/photos",
    }),
  component: PhotographyPage,
});
