import { createFileRoute, Link } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { ArrowRight } from "lucide-react";
import { enterMotion } from "@/components/motion/enter";
import { allPosts } from "content-collections";

type PostMetadata = {
  title: string;
  publishedAt: string;
  summary: string;
  slug: string;
};

const sortedPosts: PostMetadata[] = allPosts
  .filter((post) => !post.private && post.published !== false)
  .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
  .map((post) => ({
    title: post.title,
    publishedAt: post.publishedAt,
    summary: post.summary,
    slug: post.slug,
  }));

function formatDate(dateString: string) {
  const date = new Date(dateString);
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export const Route = createFileRoute("/writing/")({
  loader: () => sortedPosts,
  head: () => ({
    meta: [
      { title: "Writing | Ajan Raj" },
      {
        name: "description",
        content: "Notes and thoughts on software engineering, technology, and more.",
      },
      { property: "og:title", content: "Writing | Ajan Raj" },
      {
        property: "og:description",
        content: "Notes and thoughts on software engineering, technology, and more.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://ajanraj.com/writing" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "Writing | Ajan Raj" },
      {
        name: "twitter:description",
        content: "Notes and thoughts on software engineering, technology, and more.",
      },
    ],
    links: [{ rel: "canonical", href: "https://ajanraj.com/writing" }],
  }),
  component: WritingPage,
});

function WritingPage() {
  const posts = Route.useLoaderData();
  const reduceMotion = useReducedMotion();
  const pageMotion = enterMotion({ reduceMotion, y: 12, duration: 0.32 });
  const sectionMotion = (delay = 0) => enterMotion({ reduceMotion, y: 10, duration: 0.28, delay });
  const itemMotion = (delay = 0) => enterMotion({ reduceMotion, y: 8, duration: 0.22, delay });

  return (
    <motion.main className="page-inset border-t border-dashed pt-8" {...pageMotion}>
      <motion.div {...sectionMotion(0.04)}>
        <h1 className="page-title">Writing</h1>
        <p className="mt-2 text-muted-foreground">Some of my notes and thoughts.</p>
      </motion.div>
      <ul className="mt-8 divide-y divide-border/40 border-y border-border/40">
        {posts.map((post, index) => (
          <motion.li key={post.slug} {...itemMotion(0.12 + index * 0.03)}>
            <Link
              aria-labelledby={post.slug}
              className="group grid grid-cols-[1fr_auto] items-start gap-x-3 gap-y-2 rounded-sm py-5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring sm:grid-cols-[7rem_1fr_auto] sm:gap-x-5 sm:py-6"
              params={{ slug: post.slug }}
              to="/writing/$slug"
            >
              <time
                className="font-mono text-xs text-muted-foreground sm:mt-2"
                dateTime={post.publishedAt}
              >
                {formatDate(post.publishedAt)}
              </time>
              <div className="col-span-2 sm:col-span-1">
                <h2
                  className="page-heading text-balance text-[1.625rem] leading-tight group-hover:text-primary group-focus-visible:text-primary motion-safe:transition-colors"
                  id={post.slug}
                >
                  {post.title}
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  {post.summary}
                </p>
              </div>
              <ArrowRight
                aria-hidden="true"
                className="col-start-2 row-start-1 size-4 text-muted-foreground group-hover:text-primary motion-safe:transition-transform motion-safe:group-hover:translate-x-1 sm:col-start-3 sm:mt-2"
              />
            </Link>
          </motion.li>
        ))}
      </ul>
    </motion.main>
  );
}
