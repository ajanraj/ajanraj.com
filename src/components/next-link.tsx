import { ArrowRight } from "lucide-react";
import { Link, type LinkProps } from "@tanstack/react-router";

/** Leads on to the next post or project, at the end of one. */
export function NextLink({
  label,
  title,
  summary,
  ...link
}: { label: string; title: string; summary: string } & Pick<LinkProps, "to" | "params">) {
  return (
    <Link
      className="group mt-14 flex items-end justify-between gap-5 border-t border-border/40 pt-6 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
      {...link}
    >
      <span>
        <span className="text-sm text-muted-foreground">{label}</span>
        <span className="page-heading mt-1 block text-balance text-[1.625rem] leading-tight group-hover:text-primary group-focus-visible:text-primary motion-safe:transition-colors">
          {title}
        </span>
        <span className="mt-1.5 block text-sm leading-relaxed text-muted-foreground">
          {summary}
        </span>
      </span>
      <ArrowRight
        aria-hidden="true"
        className="mb-1 size-4 shrink-0 text-muted-foreground group-hover:text-primary motion-safe:transition-transform motion-safe:group-hover:translate-x-1"
      />
    </Link>
  );
}
