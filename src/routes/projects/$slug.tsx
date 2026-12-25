import { createFileRoute, notFound } from "@tanstack/react-router";
import { ExternalLink } from "lucide-react";
import { NextLink } from "@/components/next-link";
import { NotFound } from "@/components/not-found";
import { PostBody } from "@/components/post-body";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { getProject } from "@/data/projects";
import { enterMotion } from "@/components/motion/enter";
import { pageHead } from "@/lib/page-head";
import { GitHubIcon } from "@/components/GitHubIcon";

export const Route = createFileRoute("/projects/$slug")({
  loader: async ({ params }) => {
    const project = await getProject({ data: params.slug });
    if (!project) {
      throw notFound();
    }
    return project;
  },
  head: ({ loaderData }) => {
    if (!loaderData) {
      return { meta: [{ title: "Project Not Found | Ajan Raj" }] };
    }
    return pageHead({
      title: loaderData.name,
      description: loaderData.description,
      path: `/projects/${loaderData.slug}`,
      image: loaderData.socialImagePath,
      type: "article",
    });
  },
  component: ProjectPage,
  notFoundComponent: () => <NotFound title="Project not found" />,
});

function ProjectPage() {
  const project = Route.useLoaderData();
  const pageMotion = enterMotion({ y: 12, duration: 0.32 });
  const sectionMotion = (delay = 0) => enterMotion({ y: 10, duration: 0.28, delay });

  return (
    // The key gives the next project a fresh page, instead of this one with other text.
    <main key={project.slug} className="page-inset" {...pageMotion}>
      <div {...sectionMotion(0.04)}>
        <h1 className="page-title">{project.name}</h1>
        <p className="page-intro">{project.description}</p>
        <time className="mt-3 block font-mono text-sm text-muted-foreground">{project.year}</time>

        <div className="mt-6 flex flex-wrap gap-3">
          {project.githubUrl && (
            <Button asChild className="h-11 grow px-3 sm:grow-0 sm:px-4" variant="outline">
              <a href={project.githubUrl} target="_blank" rel="noopener noreferrer">
                <GitHubIcon className="size-4" />
                View Source
              </a>
            </Button>
          )}
          {project.liveUrl && (
            <Button asChild className="h-11 grow px-3 sm:grow-0 sm:px-4">
              <a href={project.liveUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="size-4" />
                Live Demo
              </a>
            </Button>
          )}
        </div>
      </div>

      {project.imagePath && (
        <div className="mt-8 overflow-hidden rounded-xl border" {...sectionMotion(0.12)}>
          <img alt={`${project.name} screenshot`} className="w-full" src={project.imagePath} />
        </div>
      )}

      <div className="mt-8" {...sectionMotion(0.16)}>
        {project.story && <PostBody html={project.story} />}

        <h2 className="mt-12 text-sm text-muted-foreground">Built with</h2>
        <ul className="mt-3 flex flex-wrap gap-2">
          {project.stack.map((tech) => (
            <li key={tech}>
              <Badge variant="outline">{tech}</Badge>
            </li>
          ))}
        </ul>
        {project.collaborators && (
          <p className="mt-5 text-sm text-muted-foreground">
            Made together with{" "}
            {project.collaborators.map(({ name, twitter }) => (
              <a
                key={name}
                className="text-foreground underline underline-offset-4"
                href={twitter}
                target="_blank"
                rel="noopener noreferrer"
              >
                {name}
              </a>
            ))}
          </p>
        )}
      </div>

      <NextLink
        label="Next project"
        title={project.next.title}
        summary={project.next.summary}
        to="/projects/$slug"
        params={{ slug: project.next.slug }}
      />
    </main>
  );
}
