import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  useLocation,
} from "@tanstack/react-router";
import { motion, MotionConfig } from "framer-motion";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { enterMotion } from "@/components/motion/enter";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { TanStackDevtools } from "@tanstack/react-devtools";

import Nav from "@/components/nav";
import Footer from "@/components/footer";
import { Painting } from "@/components/painting/painting";
import { placeForPage } from "@/components/painting/places";

import TanStackQueryDevtools from "@/integrations/tanstack-query/devtools";

import appCss from "@/styles.css?url";

import type { QueryClient } from "@tanstack/react-query";

interface MyRouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<MyRouterContext>()({
  notFoundComponent: () => {
    const reduceMotion = useReducedMotion();
    const pageMotion = enterMotion({ reduceMotion, y: 12, duration: 0.32 });
    return (
      <motion.main
        className="flex min-h-[60vh] flex-col items-center justify-center px-8"
        {...pageMotion}
      >
        <h1 className="text-4xl font-bold">404</h1>
        <p className="mt-2 text-muted-foreground">Page not found</p>
      </motion.main>
    );
  },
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
        rel: "stylesheet",
        href: appCss,
      },
      {
        rel: "preconnect",
        href: "https://fonts.googleapis.com",
      },
      {
        rel: "preconnect",
        href: "https://fonts.gstatic.com",
        crossOrigin: "anonymous",
      },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Geist+Mono:wght@400;700&family=Instrument+Serif:ital@0;1&family=Lora:wght@400;700&display=swap",
      },
      {
        rel: "stylesheet",
        href: "https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.css",
      },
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
  const pathname = useLocation({ select: (location) => location.pathname });
  // Behind the full view, these would be painted for nobody.
  const covered = useLocation({ select: ({ search }) => search.view === "painting" });
  const place = placeForPage(pathname);
  return (
    <html lang="en" className="dark">
      <head>
        <HeadContent />
      </head>
      <body className="antialiased font-sans flex flex-col min-h-screen">
        {/* Keeps first-load entrances from moving for visitors who prefer reduced motion. */}
        <MotionConfig reducedMotion="user">
          <Painting
            place={place}
            horizon={place.stripHorizon}
            strip
            paused={covered}
            className="h-24 mask-b-from-60% sm:h-[150px]"
          />
          {/* 100vw includes the scrollbar and 100% doesn't, so taking the difference out of the right
            padding keeps the column centered in the window whether or not a scrollbar is showing. */}
          <div className="flex-1 pr-[calc(1rem-(100vw-100%))] pl-4 md:pr-[calc(2.5rem-(100vw-100%))] md:pl-10">
            <div className="mx-auto max-w-[46rem] md:max-w-[43rem]">
              <Nav />
              <Outlet />
              <Footer />
            </div>
          </div>
          <Painting
            place={place}
            horizon={0.4}
            strip={false}
            paused={covered}
            className="h-[300px] mask-t-from-50% md:h-[450px]"
          />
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
