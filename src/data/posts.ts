import { createServerFn } from "@tanstack/react-start";
import { allPosts } from "content-collections";
import { z } from "zod";

/** Both only run on the server, so a page downloads the post it shows and not all of them. */
export const getPosts = createServerFn().handler(() =>
  published()
    .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
    .map(({ title, publishedAt, summary, slug }) => ({ title, publishedAt, summary, slug })),
);

export const getPost = createServerFn()
  .validator(z.string())
  .handler(({ data: slug }) => {
    const post = published().find((item) => item.slug === slug);
    if (!post) return null;
    const { _meta, private: _private, published: _published, ...rest } = post;
    return rest;
  });

function published() {
  return allPosts.filter((post) => !post.private && post.published !== false);
}
