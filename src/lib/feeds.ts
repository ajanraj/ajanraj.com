export const SITE_URL = "https://ajanraj.com";

type FeedPost = { title: string; summary: string; slug: string; publishedAt: string };

/** What feed readers download from /rss.xml to show new posts. */
export function rssFeed(posts: FeedPost[]): string {
  const items = posts.map((post) => {
    const url = `${SITE_URL}/writing/${post.slug}`;
    return `<item>
<title>${escapeXml(post.title)}</title>
<link>${url}</link>
<guid>${url}</guid>
<pubDate>${new Date(post.publishedAt).toUTCString()}</pubDate>
<description>${escapeXml(post.summary)}</description>
</item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>Ajan Raj</title>
<link>${SITE_URL}/writing</link>
<atom:link href="${SITE_URL}/rss.xml" rel="self" type="application/rss+xml"/>
<description>Notes and thoughts on software engineering, technology, and more.</description>
<language>en</language>
${items.join("\n")}
</channel>
</rss>
`;
}

/** The pages search engines should know about, for /sitemap.xml. */
export function sitemap(pages: { path: string; lastModified?: string }[]): string {
  const urls = pages.map(({ path, lastModified }) => {
    const date = lastModified ? `<lastmod>${lastModified}</lastmod>` : "";
    return `<url><loc>${escapeXml(SITE_URL + path)}</loc>${date}</url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>
`;
}

const escapeXml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
