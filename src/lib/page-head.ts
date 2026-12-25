import { SITE_URL } from "./feeds";

/** The preview card of a page, made by scripts/make-cards.ts. */
export const cardPath = (path: string) =>
  `/cards/${path === "/" ? "home" : path.slice(1).replaceAll("/", "-")}.jpg`;

/** What browsers, search engines and link previews are told about a page. */
export function pageHead({
  title,
  description,
  path,
  image = cardPath(path),
  type = "website",
}: {
  title: string;
  description: string;
  path: string;
  /** Some link previews can't read WebP. */
  image?: string;
  type?: "website" | "article";
}) {
  const fullTitle = path === "/" ? title : `${title} | Ajan Raj`;
  const url = path === "/" ? SITE_URL : SITE_URL + path;
  return {
    meta: [
      { title: fullTitle },
      { name: "description", content: description },
      { property: "og:title", content: fullTitle },
      { property: "og:description", content: description },
      { property: "og:type", content: type },
      { property: "og:url", content: url },
      // Link previews ignore a picture without its full address.
      { property: "og:image", content: new URL(image, SITE_URL).href },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "canonical", href: url }],
  };
}
