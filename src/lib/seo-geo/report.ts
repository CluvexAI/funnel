// The report as Markdown (download) and as a short text (copy into WhatsApp or email). Pure: built from a finished scan.

import { CATEGORY_LABEL, PLATFORM_LABEL, ratingOf, type Category, type SeoScan } from "./types";

const n = (v: number | null): string => (v === null ? "not measured" : `${v}/100`);

export function summaryText(s: SeoScan): string {
  const lines = [`${s.host}: SEO ${n(s.scores.seo)}, AEO ${n(s.scores.aeo)}, GEO ${n(s.scores.geo)} (${ratingOf(s.scores.geo)}).`, s.summary];
  if (s.topOpportunities.length) lines.push("", "Quick wins:", ...s.topOpportunities.slice(0, 5).map((t) => `- ${t}`));
  return lines.join("\n");
}

export function reportMarkdown(s: SeoScan): string {
  const out: string[] = [];
  out.push(`# SEO, AEO & GEO report: ${s.host}`, "", `Scanned ${new Date(s.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })} (${s.depth === "full" ? "full" : "quick"} scan)`, "");
  out.push("## Scores", "", `| View | Score |`, `|---|---|`, `| SEO | ${n(s.scores.seo)} |`, `| AEO | ${n(s.scores.aeo)} |`, `| GEO | ${n(s.scores.geo)} (${ratingOf(s.scores.geo)}) |`, "");
  if (s.previous) out.push(`Earlier scan: GEO ${n(s.previous.geo)}, SEO ${n(s.previous.seo)}, AEO ${n(s.previous.aeo)}.`, "");
  out.push(s.summary, "");
  out.push("## AI search platforms", "", "| Platform | Readiness |", "|---|---|");
  for (const [k, label] of Object.entries(PLATFORM_LABEL)) out.push(`| ${label} | ${n(s.scores.platforms[k as keyof typeof PLATFORM_LABEL])} |`);
  out.push("", "## Categories", "", "| Category | Score |", "|---|---|");
  for (const k of Object.keys(CATEGORY_LABEL) as Category[]) out.push(`| ${CATEGORY_LABEL[k]} | ${n(s.scores.categories[k])} |`);
  out.push("", "## Action plan", "");
  for (const tier of ["critical", "high", "medium", "low"] as const) {
    const items = s.actions.filter((a) => a.tier === tier);
    if (!items.length) continue;
    out.push(`### ${tier[0].toUpperCase()}${tier.slice(1)}`, "");
    for (const a of items) out.push(`- **${a.title}**${a.quickWin ? " (quick win)" : ""} [${a.tags.join(", ").toUpperCase()}]: ${a.why} ${a.fix}`);
    out.push("");
  }
  out.push("## AI crawler access", "", "| Bot | Status | Purpose |", "|---|---|---|");
  for (const c of s.crawlers) out.push(`| ${c.bot} | ${c.status} | ${c.purpose} |`);
  out.push("", `## llms.txt`, "", s.llmsTxt.present ? `Present, scored ${s.llmsTxt.score}/100.` : "Not present.", ...(s.llmsTxt.issues.length ? ["", ...s.llmsTxt.issues.map((i) => `- ${i}`)] : []), "");
  out.push("## Structured data", "", `Found: ${s.schema.found.join(", ") || "none"}`, "", `Worth adding: ${s.schema.missing.join(", ") || "nothing missing"}`, "");
  if (s.pages.length) { out.push("## Pages", "", "| Page | Status | Words | Issues |", "|---|---|---|---|"); for (const p of s.pages) out.push(`| ${p.path} | ${p.status || "-"} | ${p.words} | ${p.issues.join("; ") || "none"} |`); out.push(""); }
  if (s.notMeasured.length) out.push("## Not measured", "", ...s.notMeasured.map((x) => `- ${x}`), "");
  out.push("---", "AI-search readiness is a measure of how well a site is set up. It is not a promise of rankings or citations.");
  return out.join("\n");
}
