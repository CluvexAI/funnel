// What the Files tab shows besides uploads: the crawl files of the site, as they are (or will be once published).

import { siteNameOf, llmsTxt, robotsTxt, sitemapXml } from "./seo";
import { filesOf } from "./files";
import { whereFor, type HostInfo } from "./serve";
import { settingsOf, type WebsiteRecord } from "./store";

export function filesPayload(rec: WebsiteRecord, host: HostInfo) {
  const doc = rec.published?.doc ?? rec.doc;
  const { where } = whereFor(rec, host);
  const { sitemap } = settingsOf(rec);
  return {
    ...filesOf(rec),
    published: !!rec.published,
    publicBase: `${where.origin}${where.prefix}`,
    llms: rec.llms ?? null,
    crawl: {
      robots: robotsTxt(doc.site, where, sitemap),
      sitemap: sitemap ? sitemapXml(doc, where, rec.published?.at ?? rec.updatedAt) : null,
      llmsSuggested: llmsTxt(rec.doc, siteNameOf(rec.doc, rec.name), where),
    },
  };
}
export type FilesPayload = ReturnType<typeof filesPayload>;
