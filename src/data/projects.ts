import { createServerFn } from "@tanstack/react-start";
import { allStories } from "content-collections";
import { z } from "zod";
import RESUME from "./resume";

/** Only runs on the server, so a page downloads the story it shows and not all of them. */
export const getProject = createServerFn()
  .validator(z.string())
  .handler(({ data: slug }) => {
    const { projects } = RESUME;
    const index = projects.findIndex((project) => project.slug === slug);
    if (index === -1) return null;
    const next = projects[(index + 1) % projects.length];
    return {
      ...projects[index],
      story: allStories.find((story) => story.slug === slug)?.html,
      next: { slug: next.slug, title: next.name, summary: next.description },
    };
  });
