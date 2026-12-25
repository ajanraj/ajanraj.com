"use client";

import { Image as ImageIcon } from "lucide-react";
import type { CSSProperties } from "react";
import { Link } from "@tanstack/react-router";
import { motion, type Transition } from "framer-motion";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { cn } from "@/lib/utils";

type Project = {
  name: string;
  slug: string;
  description: string;
  stack: string[];
  imagePath?: string;
  cropImage?: boolean;
  githubUrl?: string;
  liveUrl?: string;
  inProgress?: boolean;
  year: number;
};

export default function ProjectCard({
  project,
  imageLoading,
  className,
  style,
}: {
  project: Project;
  /** "lazy" where the cards start out below the screen. */
  imageLoading?: "lazy";
  className?: string;
  style?: CSSProperties;
}) {
  const reduceMotion = useReducedMotion();
  const hoverTransition: Transition = {
    duration: reduceMotion ? 0 : 0.2,
    ease: [0.25, 0.1, 0.25, 1],
  };
  const imageTransition: Transition = reduceMotion
    ? { duration: 0 }
    : { duration: 0.3, ease: "easeOut" };
  return (
    <Link
      className={cn(
        "group block h-full rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring",
        className,
      )}
      to="/projects/$slug"
      params={{ slug: project.slug }}
      style={style}
    >
      <motion.div
        animate="rest"
        className="h-full rounded-xl border border-border/40 bg-card p-3.5 shadow-sm transition-colors hover:border-border"
        initial="rest"
        transition={hoverTransition}
        variants={{
          rest: { boxShadow: "0 1px 2px rgba(0,0,0,0.04)" },
          hover: { boxShadow: "0 8px 20px rgba(0,0,0,0.08)" },
        }}
        whileHover="hover"
      >
        <div className="aspect-[40/21] w-full overflow-hidden rounded-lg">
          {project.imagePath ? (
            <motion.img
              alt={`${project.name} screenshot`}
              className={cn(
                "h-full w-full",
                project.cropImage ? "object-cover object-top" : "object-contain",
              )}
              loading={imageLoading}
              src={project.imagePath}
              transition={imageTransition}
              variants={{
                rest: { scale: 1 },
                hover: { scale: reduceMotion ? 1 : 1.03 },
              }}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-muted">
              <motion.div
                transition={hoverTransition}
                variants={{ rest: { scale: 1 }, hover: { scale: reduceMotion ? 1 : 1.05 } }}
              >
                <ImageIcon className="h-10 w-10 text-muted-foreground" />
              </motion.div>
            </div>
          )}
        </div>
        <div className="px-1 pb-1">
          <div className="mt-4 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h3 className="page-heading text-[1.625rem] leading-tight">{project.name}</h3>
            <time className="font-mono text-xs text-muted-foreground">{project.year}</time>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {project.description}
          </p>
        </div>
      </motion.div>
    </Link>
  );
}
