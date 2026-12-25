import { describe, expect, it } from "vite-plus/test";
import { rssFeed } from "./feeds";

describe("rssFeed", () => {
  it("lists a post with its full address and date, and escapes its text", () => {
    const feed = rssFeed([
      { title: "Q&A <live>", summary: "R&D", slug: "q-and-a", publishedAt: "2026-07-12" },
    ]);

    expect(feed).toContain("<title>Q&amp;A &lt;live&gt;</title>");
    expect(feed).toContain("<description>R&amp;D</description>");
    expect(feed).toContain("<link>https://ajanraj.com/writing/q-and-a</link>");
    expect(feed).toContain("<pubDate>Sun, 12 Jul 2026 00:00:00 GMT</pubDate>");
  });
});
