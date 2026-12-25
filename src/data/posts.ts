import { createServerFn } from "@tanstack/react-start";
import { allPosts } from "content-collections";
import { z } from "zod";

/** Both only run on the server, so a page downloads the post it shows and not all of them. */
export const getPosts = createServerFn().handler(() =>
  published().map(({ title, publishedAt, summary, slug }) => ({
    title,
    publishedAt,
    summary,
    slug,
  })),
);

export const getPost = createServerFn()
  .validator(z.string())
  .handler(({ data: slug }) => {
    const posts = published();
    const index = posts.findIndex((item) => item.slug === slug);
    if (index === -1) return null;
    const post = posts[index];
    // The next older post, and after the oldest the newest.
    const next = posts[(index + 1) % posts.length];
    const { _meta, private: _private, published: _published, ...rest } = post;
    return {
      ...rest,
      next: next === post ? null : { title: next.title, summary: next.summary, slug: next.slug },
    };
  });

/** Newest first. */
function published() {
  return allPosts
    .filter((post) => !post.private && post.published !== false)
    .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());
}
