import { defineCollection, defineConfig } from "@content-collections/core";
import { z } from "zod";
import { renderMarkdown } from "./src/utils/markdown";

const posts = defineCollection({
  name: "posts",
  directory: "./content/writing",
  include: "*.md",
  schema: z.object({
    title: z.string(),
    publishedAt: z.string(),
    summary: z.string(),
    content: z.string(),
    excerpt: z.string().optional(),
    coverImage: z.string().optional(),
    author: z.string().optional(),
    readingTime: z.number().optional(),
    tags: z.array(z.string()).optional(),
    private: z.boolean().optional(),
    published: z.boolean().optional(),
  }),
  transform: ({ content, ...post }) => ({
    ...post,
    slug: post._meta.path,
    html: renderMarkdown(content),
  }),
});

export default defineConfig({
  content: [posts],
});
