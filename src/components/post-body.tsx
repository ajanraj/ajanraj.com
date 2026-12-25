import type { MouseEvent } from "react";
import { useRouter } from "@tanstack/react-router";

const COPIED_MS = 2000;

/** The text of a post or project, which was turned into HTML when the site was built. */
export function PostBody({ html }: { html: string }) {
  const router = useRouter();
  // Links to other pages of the site switch to them without loading everything again.
  const followLink = (event: MouseEvent<HTMLElement>) => {
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest("a");
    const href = link?.getAttribute("href");
    const newTab = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    // A dot means a file, like /rss.xml, and two slashes another site.
    if (!href || !/^\/(?!\/)[^.]*$/.test(href) || link?.target || newTab) return;
    event.preventDefault();
    void router.navigate({ href });
  };
  return (
    <div
      className="prose prose-invert max-w-none [overflow-wrap:anywhere]"
      onClick={(event) => {
        followLink(event);
        void copyCode(event);
      }}
      // Only ever my own files, from content.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/** The copy buttons are part of the HTML, so their clicks are handled here. */
async function copyCode(event: MouseEvent<HTMLElement>) {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest<HTMLButtonElement>("[data-code-action=copy]");
  const code = button?.closest("[data-markdown=code-block]")?.querySelector("pre code");
  if (!button || !code || button.dataset.busy !== undefined) return;
  const { textContent: label, ariaLabel } = button;
  const say = (text: string, name: string | null) => {
    button.textContent = text;
    button.ariaLabel = name;
  };
  button.dataset.busy = "";
  try {
    await navigator.clipboard.writeText(code.textContent);
    say("Copied", "Copied");
  } catch {
    say("Could not copy", "Could not copy");
  }
  setTimeout(() => {
    say(label, ariaLabel);
    delete button.dataset.busy;
  }, COPIED_MS);
}
