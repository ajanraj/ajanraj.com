import { defineCollection, defineConfig } from "@content-collections/core";
import { z } from "zod";
import { renderMarkdown } from "./src/utils/markdown";

function render(content: string, file: string) {
  try {
    return renderMarkdown(content);
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    throw new Error(`Could not build content/${file}. ${reason}`, { cause });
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
    ...render(content, `writing/${post._meta.filePath}`),
  }),
});

/** What each project page tells below its picture. The file has the slug of the project. */
const stories = defineCollection({
  name: "stories",
  directory: "./content/projects",
  include: "*.md",
  schema: z.object({ content: z.string() }),
  transform: ({ content, _meta }) => ({
    slug: _meta.path,
    html: render(content, `projects/${_meta.filePath}`).html,
  }),
});

export default defineConfig({
  content: [posts, stories],
});
