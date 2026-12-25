import { createFileRoute, notFound } from "@tanstack/react-router";
import { ExternalLink } from "lucide-react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { NotFound } from "@/components/not-found";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import RESUME from "@/data/resume";
import { enterMotion } from "@/components/motion/enter";
import { SITE_URL } from "@/lib/feeds";
import { GitHubIcon } from "@/components/GitHubIcon";

export const Route = createFileRoute("/projects/$slug")({
  loader: ({ params }) => {
    const project = RESUME.projects.find((p) => p.slug === params.slug);
    if (!project) {
      throw notFound();
    }
    return project;
  },
  head: ({ loaderData }) => {
    if (!loaderData) {
      return { meta: [{ title: "Project Not Found | Ajan Raj" }] };
    }
    // Link previews ignore a picture without its full address.
    const image = loaderData.imagePath && new URL(loaderData.imagePath, SITE_URL).href;
    return {
      meta: [
        { title: `${loaderData.name} | Ajan Raj` },
        { name: "description", content: loaderData.description },
        { property: "og:title", content: `${loaderData.name} | Ajan Raj` },
        { property: "og:description", content: loaderData.description },
        { property: "og:type", content: "article" },
        { property: "og:url", content: `https://ajanraj.com/projects/${loaderData.slug}` },
        ...(image ? [{ property: "og:image", content: image }] : []),
        { name: "twitter:card", content: image ? "summary_large_image" : "summary" },
        { name: "twitter:title", content: `${loaderData.name} | Ajan Raj` },
        { name: "twitter:description", content: loaderData.description },
        ...(image ? [{ name: "twitter:image", content: image }] : []),
      ],
      links: [{ rel: "canonical", href: `https://ajanraj.com/projects/${loaderData.slug}` }],
    };
  },
  component: ProjectPage,
  notFoundComponent: () => <NotFound title="Project not found" />,
});

function ProjectPage() {
  const project = Route.useLoaderData();
  const reduceMotion = useReducedMotion();
  const pageMotion = enterMotion({ reduceMotion, y: 12, duration: 0.32 });
  const sectionMotion = (delay = 0) => enterMotion({ reduceMotion, y: 10, duration: 0.28, delay });

  return (
    <motion.main className="page-inset" {...pageMotion}>
      <motion.div className="mb-8" {...sectionMotion(0.04)}>
        <h1 className="page-title">{project.name}</h1>
        <p className="page-intro">{project.description}</p>
        <time className="mt-3 block font-mono text-sm text-muted-foreground">{project.year}</time>

        <div className="mt-6 flex flex-wrap gap-2">
          {project.stack.map((tech) => (
            <Badge key={tech} variant="outline">
              {tech}
            </Badge>
          ))}
        </div>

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
      </motion.div>

      {project.imagePath && (
        <motion.div className="mt-8 overflow-hidden rounded-xl border" {...sectionMotion(0.12)}>
          <img alt={`${project.name} screenshot`} className="w-full" src={project.imagePath} />
        </motion.div>
      )}
    </motion.main>
  );
}
