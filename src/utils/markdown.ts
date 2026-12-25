import { createHighlightsPlugin } from "@pierre/words/highlights";
import { createHtmlRenderer } from "@pierre/words/html";
import { renderToHtml } from "@pierre/words";
import tokyoNight from "@pierre/highlights/themes/tokyo-night";
import GithubSlugger from "github-slugger";
import { render as renderDiagram } from "pele";

/** The raw HTML a post may use, with the attributes it may have. */
const allowedHtml = {
  a: ["href", "target", "rel"],
  code: [],
  details: ["open"],
  summary: [],
};

const highlighter = createHighlightsPlugin({ theme: tokyoNight });

/**
 * Turns a post into finished HTML, and lists its sections (`##` headings). This runs when the site is built, so a mistake in a post stops the
 * build and visitors download neither the Markdown nor the tools that read it.
 */
export function renderMarkdown(markdown: string) {
  // The renderer leaves out any other HTML without saying so.
  const kept = toLines(renderToHtml(markdown, { allowedHtml }));
  const leftOut = toLines(renderToHtml(markdown)).find((line, index) => line !== kept[index]);
  if (leftOut !== undefined) {
    throw new Error(`This HTML is not in the allowed list of src/utils/markdown.ts: ${leftOut}`);
  }

  const slugger = new GithubSlugger();
  const headings: { id: string; text: string }[] = [];
  let diagrams = 0;
  const linkHeading = (html: string) =>
    html.replace(
      /^<(h\d)([^>]*)>(.*)<\/\1>$/s,
      (_, tag: string, attributes: string, inner: string) => {
        const text = toText(inner);
        const id = slugger.slug(text);
        if (tag === "h2") headings.push({ id, text });
        return `<${tag} id="${id}"${attributes}><a class="anchor" href="#${id}">${inner}</a></${tag}>`;
      },
    );

  const renderer = createHtmlRenderer({
    allowedHtml,
    lineNumbers: false,
    controls: { code: { copy: true, download: false } },
    components: {
      h1: linkHeading,
      h2: linkHeading,
      h3: linkHeading,
      h4: linkHeading,
      h5: linkHeading,
      h6: linkHeading,
    },
    plugins: {
      code: highlighter,
      renderers: [
        {
          language: "mermaid",
          render: ({ code }) =>
            `<figure class="diagram">${renderDiagram(code, { idPrefix: `diagram-${++diagrams}-` }).svg}</figure>`,
        },
      ],
    },
  });
  const { html } = renderer.render(markdown, false);
  renderer.dispose();
  return { html, headings };
}

/** The lines of an output, without the differences in how the same tag can be written. */
const toLines = (output: Uint8Array) =>
  new TextDecoder()
    .decode(output)
    .toLowerCase()
    .replaceAll("'", '"')
    .replaceAll("&amp;", "&")
    .split("\n");

const ENTITIES = new Map([
  ["&amp;", "&"],
  ["&lt;", "<"],
  ["&gt;", ">"],
  ["&quot;", '"'],
  ["&#39;", "'"],
]);

const toText = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES.get(entity) ?? entity);
