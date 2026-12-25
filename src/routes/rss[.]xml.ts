import { createFileRoute } from "@tanstack/react-router";
import { getPosts } from "@/data/posts";
import { rssFeed } from "@/lib/feeds";

export const Route = createFileRoute("/rss.xml")({
  server: {
    handlers: {
      GET: async () =>
        new Response(rssFeed(await getPosts()), {
          headers: { "content-type": "application/rss+xml; charset=utf-8" },
        }),
    },
  },
});
