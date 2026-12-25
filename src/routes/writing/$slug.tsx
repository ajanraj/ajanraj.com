import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { NotFound } from "@/components/not-found";
import { Badge } from "@/components/ui/badge";
import { PostBody } from "@/components/post-body";
import { PostContents } from "@/components/post-contents";
import { getPost } from "@/data/posts";
import { SITE_URL } from "@/lib/feeds";
import { enterMotion } from "@/components/motion/enter";

function formatDate(dateString: string) {
  const date = new Date(dateString);
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

export const Route = createFileRoute("/writing/$slug")({
  loader: async ({ params }) => {
    const post = await getPost({ data: params.slug });
    if (!post) {
      throw notFound();
    }
    return post;
  },
  head: ({ loaderData }) => {
    if (!loaderData) {
      return { meta: [{ title: "Post Not Found | Ajan Raj" }] };
    }
    const description = loaderData.summary || loaderData.excerpt || "";
    // Link previews ignore a picture without its full address.
    const image = loaderData.coverImage && new URL(loaderData.coverImage, SITE_URL).href;
    return {
      meta: [
        { title: `${loaderData.title} | Ajan Raj` },
        { name: "description", content: description },
        { name: "author", content: loaderData.author || "Ajan Raj" },
        { property: "og:title", content: loaderData.title },
        { property: "og:description", content: description },
        { property: "og:type", content: "article" },
        { property: "og:url", content: `https://ajanraj.com/writing/${loaderData.slug}` },
        ...(image ? [{ property: "og:image", content: image }] : []),
        { property: "article:published_time", content: loaderData.publishedAt },
        ...(loaderData.tags
          ? loaderData.tags.map((tag: string) => ({ property: "article:tag", content: tag }))
          : []),
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: loaderData.title },
        { name: "twitter:description", content: description },
        ...(image ? [{ name: "twitter:image", content: image }] : []),
      ],
      links: [{ rel: "canonical", href: `https://ajanraj.com/writing/${loaderData.slug}` }],
    };
  },
  component: WritingPost,
  notFoundComponent: () => <NotFound title="Post not found" />,
});

function WritingPost() {
  const metadata = Route.useLoaderData();
  const formattedDate = formatDate(metadata.publishedAt);
  const reduceMotion = useReducedMotion();
  const pageMotion = enterMotion({ reduceMotion, y: 12, duration: 0.32 });
  const sectionMotion = (delay = 0) => enterMotion({ reduceMotion, y: 10, duration: 0.28, delay });
  const itemMotion = (delay = 0) => enterMotion({ reduceMotion, y: 8, duration: 0.22, delay });

  return (
    // The key gives the next post a fresh page, instead of this one with other text.
    <motion.main key={metadata.slug} className="page-inset" {...pageMotion}>
      <div className="relative">
        <article>
          <motion.header className="mb-8" {...sectionMotion(0.04)}>
            {/* Smaller than other page titles, because a post's is a whole sentence. */}
            <h1 className="page-title text-[min(2.625rem,13vw)] leading-[1.05] sm:text-[3.25rem]">
              {metadata.title}
            </h1>
            {metadata.excerpt && <p className="page-intro">{metadata.excerpt}</p>}
            <div className="mt-4 flex flex-wrap items-center gap-y-1 text-muted-foreground text-sm">
              {metadata.author && <span className="mr-4">By {metadata.author}</span>}
              <time dateTime={metadata.publishedAt}>{formattedDate}</time>
              {metadata.readingTime && (
                <span className="ml-4">{metadata.readingTime} min read</span>
              )}
            </div>
            {metadata.tags && metadata.tags.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {metadata.tags.map((tag: string, index: number) => (
                  <motion.div key={tag} {...itemMotion(0.12 + index * 0.04)}>
                    <Badge>{tag}</Badge>
                  </motion.div>
                ))}
              </div>
            )}
            {metadata.coverImage && (
              <motion.div className="mt-6" {...sectionMotion(0.08)}>
                <img
                  alt={`Cover image for ${metadata.title}`}
                  className="rounded-lg"
                  src={metadata.coverImage}
                />
              </motion.div>
            )}
          </motion.header>
          <motion.div className="relative" {...sectionMotion(0.12)}>
            {metadata.headings.length > 2 && <PostContents headings={metadata.headings} />}
            <PostBody html={metadata.html} />
          </motion.div>
        </article>
        {metadata.next && (
          <Link
            className="group mt-14 flex items-end justify-between gap-5 border-t border-border/40 pt-6 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            params={{ slug: metadata.next.slug }}
            to="/writing/$slug"
          >
            <span>
              <span className="text-sm text-muted-foreground">Read next</span>
              <span className="page-heading mt-1 block text-balance text-[1.625rem] leading-tight group-hover:text-primary group-focus-visible:text-primary motion-safe:transition-colors">
                {metadata.next.title}
              </span>
              <span className="mt-1.5 block text-sm leading-relaxed text-muted-foreground">
                {metadata.next.summary}
              </span>
            </span>
            <ArrowRight
              aria-hidden="true"
              className="mb-1 size-4 shrink-0 text-muted-foreground group-hover:text-primary motion-safe:transition-transform motion-safe:group-hover:translate-x-1"
            />
          </Link>
        )}
      </div>
    </motion.main>
  );
}
