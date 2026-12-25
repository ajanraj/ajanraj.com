"use client";

import { Link } from "@tanstack/react-router";
import { Backpack, Camera, FolderGit2, House, Mail, NotebookPen } from "lucide-react";
import GlassSurface from "./GlassSurface";
import { GitHubIcon } from "./GitHubIcon";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

const tabs = [
  { name: "Home", icon: House, href: "/" },
  { name: "Writing", icon: NotebookPen, href: "/writing" },
  { name: "Projects", icon: FolderGit2, href: "/projects" },
  { name: "Photos", icon: Camera, href: "/photos" },
  { name: "Gear", icon: Backpack, href: "/gear" },
] as const;

const shortcutClass =
  "grid size-11 place-items-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring";

export default function Nav() {
  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 h-24 bg-linear-to-t from-background via-background/65 to-transparent transition-opacity delay-100 duration-200 ease-out in-data-full-view:opacity-0 in-data-full-view:delay-0" />
      {/* w-screen includes the scrollbar, so the bar stays centered when one appears. */}
      <nav
        aria-label="Main"
        className="pointer-events-none fixed left-0 w-screen bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-3 transition-opacity delay-100 duration-200 ease-out in-data-full-view:opacity-0 in-data-full-view:delay-0"
      >
        <GlassSurface
          borderRadius={24}
          displace={0.5}
          className="pointer-events-auto max-w-sm sm:max-w-fit"
          style={{ backgroundColor: "color-mix(in srgb, var(--background) 92%, transparent)" }}
          height="auto"
          width="100%"
        >
          <ul className="grid w-full grid-cols-5 sm:flex sm:w-auto sm:gap-1">
            {tabs.map(({ name, icon: Icon, href }) => (
              <li key={href}>
                <Link
                  to={href}
                  activeOptions={{ exact: href === "/", includeSearch: false }}
                  className="flex min-h-12 flex-col items-center justify-center gap-1 rounded-2xl text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring aria-[current=page]:bg-primary/20 aria-[current=page]:text-foreground motion-safe:transition-colors max-[18rem]:min-h-[48px] sm:min-h-11 sm:flex-row sm:gap-2 sm:px-2 sm:text-sm md:px-3"
                >
                  <Icon aria-hidden="true" className="size-[18px] max-[18rem]:size-[22px]" />
                  <span className="max-[18rem]:sr-only">{name}</span>
                </Link>
              </li>
            ))}
          </ul>
          {/* Keep these shortcuts in the footer on narrow screens. */}
          <div className="ml-2 hidden items-center border-l border-border/40 pl-2 sm:flex">
            <Tooltip>
              <TooltipTrigger asChild>
                <a aria-label="Email" className={shortcutClass} href="mailto:hey@ajanraj.com">
                  <Mail aria-hidden="true" className="size-[18px]" />
                </a>
              </TooltipTrigger>
              <TooltipContent>Email</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <a
                  aria-label="GitHub"
                  className={shortcutClass}
                  href="https://github.com/ajanraj"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <GitHubIcon className="size-[18px]" />
                </a>
              </TooltipTrigger>
              <TooltipContent>GitHub</TooltipContent>
            </Tooltip>
          </div>
        </GlassSurface>
      </nav>
    </>
  );
}
