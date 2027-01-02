// index.html and the other pages as standalone files: the page as it renders, with its title and description. Forms, popups and page links
// need the platform, so they do not work in a downloaded copy.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import type { FunnelDoc } from "@/components/builder/model";
import { DocRenderer } from "@/components/builder/renderer";
import { resolveSeo, siteNameOf } from "@/lib/websites/seo";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

export function exportPages(doc: FunnelDoc, recordName: string, publicBase: string): Array<{ name: string; content: string }> {
  const url = new URL(publicBase || "https://example.com");
  const where = { origin: url.origin, prefix: url.pathname.replace(/\/$/, "") };
  const name = siteNameOf(doc, recordName);
  return doc.pages.map((page) => {
    const seo = resolveSeo(doc, page, name, where);
    const body = renderToStaticMarkup(createElement(DocRenderer, { tree: page.tree, global: doc.global, mode: "live", pipelineId: doc.pipelineId, onNavigate: () => undefined }));
    const head = [
      '<meta charset="utf-8">', '<meta name="viewport" content="width=device-width, initial-scale=1">', `<title>${esc(seo.title)}</title>`,
      seo.description ? `<meta name="description" content="${esc(seo.description)}">` : "", seo.noindex ? '<meta name="robots" content="noindex">' : "",
      ...(page.meta ?? []).map((t) => `<meta name="${esc(t.name)}" content="${esc(t.content)}">`),
      "<style>*{box-sizing:border-box}body{margin:0;font-family:Inter,system-ui,sans-serif}img,video{max-width:100%}</style>",
    ].filter(Boolean).join("\n");
    return { name: page.id === doc.startPageId ? "index.html" : `${page.slug}.html`, content: `<!doctype html>\n<html lang="${esc(seo.lang)}">\n<head>\n${head}\n</head>\n<body>\n${body}\n</body>\n</html>\n` };
  });
}
