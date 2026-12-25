import { HeadContent, Outlet, Scripts, createRootRouteWithContext } from "@tanstack/react-router";
import { MotionConfig } from "framer-motion";
import { z } from "zod";
import { NotFound } from "@/components/not-found";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { TanStackDevtools } from "@tanstack/react-devtools";

import Nav from "@/components/nav";
import Footer from "@/components/footer";
import { Painting } from "@/components/painting/painting";
import { PagePainting, useFullViewOpen, usePagePlace } from "@/components/painting/page-painting";

import TanStackQueryDevtools from "@/integrations/tanstack-query/devtools";

import appCss from "@/styles.css?url";
import bodyFont from "@fontsource/lora/files/lora-latin-400-normal.woff2?url";
import headingFont from "@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff2?url";

import type { QueryClient } from "@tanstack/react-query";

interface MyRouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<MyRouterContext>()({
  // Every page can show its painting full screen.
  validateSearch: z.object({ view: z.literal("painting").optional().catch(undefined) }),
  notFoundComponent: () => <NotFound title="Page not found" />,
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Ajan Raj" },
      {
        name: "description",
        content: "Student and developer, building stuff that teaches me something new",
      },
      { name: "author", content: "Ajan Raj" },
      { property: "og:site_name", content: "Ajan Raj" },
      { property: "og:locale", content: "en_US" },
      { property: "og:type", content: "website" },
      { property: "og:title", content: "Ajan Raj" },
      {
        property: "og:description",
        content: "Student and developer, building stuff that teaches me something new",
      },
      { property: "og:url", content: "https://ajanraj.com" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "Ajan Raj" },
      {
        name: "twitter:description",
        content: "Student and developer, building stuff that teaches me something new",
      },
    ],
    links: [
      {
        rel: "icon",
        href: "/favicon.ico",
      },
      {
        rel: "alternate",
        type: "application/rss+xml",
        title: "Ajan Raj",
        href: "/rss.xml",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
      // The two fonts at the top of every page, so its text doesn't change shape after it shows up.
      ...[bodyFont, headingFont].map((href) => ({
        rel: "preload",
        as: "font",
        type: "font/woff2",
        href,
        crossOrigin: "anonymous" as const,
      })),
    ],
    scripts: [
      {
        src: "https://umami.ajanraj.com/script.js",
        "data-website-id": "44b7a203-2f5e-4e57-abba-1988d082ddfd",
        // Only count visits to the live site, not local development.
        "data-domains": "ajanraj.com",
        defer: true,
      },
    ],
  }),

  component: RootComponent,
});

function RootComponent() {
  const { place, setPlace } = usePagePlace();
  const fullView = useFullViewOpen();
  return (
    <html lang="en" className="dark">
      <head>
        <HeadContent />
      </head>
      <body className="antialiased font-sans flex flex-col min-h-screen">
        {/* Keeps hover and tooltip animations from moving for visitors who prefer reduced motion. */}
        <MotionConfig reducedMotion="user">
          <Painting
            place={place}
            horizon={place.stripHorizon}
            strip
            // Behind the full view, it would be painted for nobody.
            paused={fullView}
            className="h-24 mask-b-from-60% sm:h-[150px]"
          />
          {/* 100vw includes the scrollbar and 100% doesn't, so taking the difference out of the right
            padding keeps the column centered in the window whether or not a scrollbar is showing. */}
          <div
            // Out of reach behind the full view. The navigation fades out, as it is in front of it.
            inert={fullView}
            data-full-view={fullView || undefined}
            className="flex-1 pr-[calc(1rem-(100vw-100%))] pl-4 md:pr-[calc(2.5rem-(100vw-100%))] md:pl-10"
          >
            <div className="mx-auto max-w-[46rem] md:max-w-[43rem]">
              <Nav />
              <Outlet />
              <Footer />
            </div>
          </div>
          <PagePainting place={place} onPlaceChange={setPlace} />
        </MotionConfig>
        <TanStackDevtools
          config={{
            position: "bottom-right",
          }}
          plugins={[
            {
              name: "Tanstack Router",
              render: <TanStackRouterDevtoolsPanel />,
            },
            TanStackQueryDevtools,
          ]}
        />
        <Scripts />
      </body>
    </html>
  );
}
