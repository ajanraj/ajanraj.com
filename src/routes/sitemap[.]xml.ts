import { createFileRoute } from "@tanstack/react-router";
import photography from "@/data/photography.json";
import { getPosts } from "@/data/posts";
import RESUME from "@/data/resume";
import { sitemap } from "@/lib/feeds";

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        const posts = await getPosts();
        // Listed by hand: the legal pages under /p/ must stay out.
        const pages = [
          ...["/", "/writing", "/projects", "/photos", "/photos/other", "/gear"].map((path) => ({
            path,
          })),
          ...posts.map((post) => ({
            path: `/writing/${post.slug}`,
            lastModified: post.publishedAt,
          })),
          ...RESUME.projects.map((project) => ({ path: `/projects/${project.slug}` })),
          ...photography.trips.map((trip) => ({ path: `/photos/trips/${trip.id}` })),
        ];
        return new Response(sitemap(pages), {
          headers: { "content-type": "application/xml; charset=utf-8" },
        });
      },
    },
  },
});
