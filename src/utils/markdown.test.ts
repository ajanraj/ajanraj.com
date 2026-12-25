import { describe, expect, it } from "vite-plus/test";
import { renderMarkdown } from "./markdown";

describe("renderMarkdown", () => {
  it("links headings by their text, and tells repeated ones apart", () => {
    const { html, headings } = renderMarkdown("## API & `SDK`\n\n### Part\n\n## Notes\n\n## Notes");

    expect(html).toContain('id="api--sdk"');
    expect(html).toContain('href="#api--sdk"');
    expect(html).toContain('id="notes"');
    expect(html).toContain('id="notes-1"');
    expect(headings).toEqual([
      { id: "api--sdk", text: "API & SDK" },
      { id: "notes", text: "Notes" },
      { id: "notes-1", text: "Notes" },
    ]);
  });

  it("renders tables and Markdown inside expandable sections", () => {
    const { html } = renderMarkdown(
      "| Name |\n| --- |\n| A |\n\n<details>\n<summary>More</summary>\n\n**Bold**\n\n</details>",
    );

    expect(html).toMatch(/<td[^>]*>A<\/td>/);
    expect(html).toMatch(/<details>\s*<summary>More<\/summary>\s*<p[^>]*><strong[^>]*>Bold/);
  });

  it("colours code and gives it a copy button", () => {
    const { html } = renderMarkdown('```toml\nname = "x"\n```');

    expect(html).toMatch(/<span style="color:#[0-9a-f]+">"x"/);
    expect(html).toContain('data-code-action="copy"');
  });

  it("draws diagrams, each with ids of its own", () => {
    const diagram = (title: string) =>
      `\`\`\`mermaid\nflowchart TD\naccTitle: ${title}\nA --> B\n\`\`\``;
    const { html } = renderMarkdown(`${diagram("One")}\n\n${diagram("Two")}`);
    const ids = [...html.matchAll(/<title id="([^"]+)"/g)].map(([, id]) => id);

    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it("stops the build on a broken diagram or HTML it would otherwise leave out", () => {
    expect(() => renderMarkdown("```mermaid\nflowchart TD\nA[[[\n```")).toThrow();
    expect(() => renderMarkdown("<section>Text</section>")).toThrow("<section>");
    expect(() => renderMarkdown('<a href="/x" onclick="a()">Text</a>')).toThrow("onclick");
  });

  it("accepts an allowed tag however it is written", () => {
    expect(renderMarkdown(`<A href='/x?a=1&b=2'>Text</A>`).html).toContain('href="/x?a=1&amp;b=2"');
  });
});
