import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

type Heading = { id: string; text: string };

/**
 * The sections of a long post. They stay in view in the margin where there is room for that, and
 * fold away above the text everywhere else. Its parent must be the positioned box of the text.
 */
export function PostContents({ headings }: { headings: Heading[] }) {
  const current = useCurrentHeading(headings);
  if (headings.length < 3) return null;

  return (
    <>
      <details className="group mb-8 border-y border-border/40 xl:hidden">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded-sm text-sm text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
          On this page
          <ChevronDown
            aria-hidden="true"
            className="size-4 group-open:rotate-180 motion-safe:transition-transform"
          />
        </summary>
        <nav aria-label="On this page" className="pb-3">
          <ol>
            {headings.map(({ id, text }) => (
              <li key={id}>
                <a
                  className="block rounded-sm py-3 leading-snug focus-visible:outline-2 focus-visible:outline-ring"
                  href={`#${id}`}
                >
                  {text}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      </details>
      <div className="absolute inset-y-0 left-full ml-10 hidden w-48 xl:block">
        <nav aria-label="On this page" className="sticky top-16 text-sm">
          <p className="mb-2 text-muted-foreground">On this page</p>
          <ol>
            {headings.map(({ id, text }) => (
              <li key={id}>
                <a
                  aria-current={id === current ? "location" : undefined}
                  className={cn(
                    "block rounded-sm py-1.5 leading-snug hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring motion-safe:transition-colors",
                    id === current ? "text-foreground" : "text-muted-foreground",
                  )}
                  href={`#${id}`}
                >
                  {text}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      </div>
    </>
  );
}

/** The section being read: the last one whose heading has passed the top third of the window. */
function useCurrentHeading(headings: Heading[]) {
  const [current, setCurrent] = useState<string>();
  useEffect(() => {
    const update = () => {
      const passed = headings.filter(({ id }) => {
        const top = document.getElementById(id)?.getBoundingClientRect().top;
        return top !== undefined && top < window.innerHeight / 3;
      });
      setCurrent(passed.at(-1)?.id);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [headings]);
  return current;
}
