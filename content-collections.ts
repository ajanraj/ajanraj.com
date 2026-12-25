import { defineCollection, defineConfig } from "@content-collections/core";
import { z } from "zod";
import { renderMarkdown } from "./src/utils/markdown";

function renderPost(content: string, file: string) {
  try {
    return renderMarkdown(content);
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    throw new Error(`Could not build content/writing/${file}. ${reason}`, { cause });
  }
}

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
    html: renderPost(content, post._meta.filePath),
  }),
});

export default defineConfig({
  content: [posts],
});
