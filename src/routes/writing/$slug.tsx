import { createFileRoute, notFound } from "@tanstack/react-router";
import { NextLink } from "@/components/next-link";
import { NotFound } from "@/components/not-found";
import { Badge } from "@/components/ui/badge";
import { PostBody } from "@/components/post-body";
import { PostContents } from "@/components/post-contents";
import { getPost } from "@/data/posts";
import { pageHead } from "@/lib/page-head";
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
    const { meta, links } = pageHead({
      title: loaderData.title,
      description: loaderData.summary,
      path: `/writing/${loaderData.slug}`,
      image: loaderData.coverImage,
      type: "article",
    });
    return {
      meta: [
        ...meta,
        { name: "author", content: loaderData.author || "Ajan Raj" },
        { property: "article:published_time", content: loaderData.publishedAt },
        ...(loaderData.tags ?? []).map((tag) => ({ property: "article:tag", content: tag })),
      ],
      links,
    };
  },
  component: WritingPost,
  notFoundComponent: () => <NotFound title="Post not found" />,
});

function WritingPost() {
  const metadata = Route.useLoaderData();
  const formattedDate = formatDate(metadata.publishedAt);
  const pageMotion = enterMotion({ y: 12, duration: 0.32 });
  const sectionMotion = (delay = 0) => enterMotion({ y: 10, duration: 0.28, delay });
  const itemMotion = (delay = 0) => enterMotion({ y: 8, duration: 0.22, delay });

  return (
    // The key gives the next post a fresh page, instead of this one with other text.
    <main key={metadata.slug} className="page-inset" {...pageMotion}>
      <div className="relative">
        <article>
          <header className="mb-8" {...sectionMotion(0.04)}>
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
                  <div key={tag} {...itemMotion(0.12 + index * 0.04)}>
                    <Badge>{tag}</Badge>
                  </div>
                ))}
              </div>
            )}
            {metadata.coverImage && (
              <div className="mt-6" {...sectionMotion(0.08)}>
                <img
                  alt={`Cover image for ${metadata.title}`}
                  className="rounded-lg"
                  src={metadata.coverImage}
                />
              </div>
            )}
          </header>
          <div className="relative" {...sectionMotion(0.12)}>
            {metadata.headings.length > 2 && <PostContents headings={metadata.headings} />}
            <PostBody html={metadata.html} />
          </div>
        </article>
        {metadata.next && (
          <NextLink
            label="Read next"
            title={metadata.next.title}
            summary={metadata.next.summary}
            to="/writing/$slug"
            params={{ slug: metadata.next.slug }}
          />
        )}
      </div>
    </main>
  );
}
