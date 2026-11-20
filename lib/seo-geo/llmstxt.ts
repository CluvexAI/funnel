// llms.txt: a plain file that tells AI systems what the site is and where its best pages are. The format checks are the skill's
// (scripts/llmstxt_generator.py `validate_llmstxt`); the score tiers are the skill's AI-visibility agent: 0 absent, 30 present but malformed,
// 50 valid but minimal, 70 valid and covering the main content areas, 90 to 100 comprehensive with llms-full.txt also available.
// The skill states the tiers in words; the numbers that decide "minimal", "covers the main areas" and "comprehensive" are ours (see NOTICE.md):
// minimal = fewer than 5 links or fewer than 2 sections; 70 needs 5+ links and 2+ sections; 90 adds llms-full.txt; 100 adds 10+ links and contact details.

export interface LlmsReport {
  present: boolean; formatValid: boolean; hasTitle: boolean; hasDescription: boolean; hasSections: boolean; hasLinks: boolean;
  sectionCount: number; linkCount: number; score: number; issues: string[]; suggestions: string[];
}

export function validateLlmsTxt(text: string | null, fullExists = false): LlmsReport {
  const empty: LlmsReport = { present: false, formatValid: false, hasTitle: false, hasDescription: false, hasSections: false, hasLinks: false, sectionCount: 0, linkCount: 0, score: 0, issues: ["There is no llms.txt file."], suggestions: [] };
  if (!text || text.trim().length < 10 || /^\s*<(!doctype|html)/i.test(text)) return empty;
  const lines = text.trim().split("\n");
  const hasTitle = lines[0].startsWith("# ");
  const hasDescription = lines.some((l) => l.startsWith("> "));
  const sectionCount = lines.filter((l) => l.startsWith("## ")).length;
  const linkCount = (text.match(/- \[.+\]\(.+\)/g) ?? []).length;
  const issues: string[] = [], suggestions: string[] = [];
  if (!hasTitle) issues.push("Missing title (should start with '# Site Name')");
  if (!hasDescription) issues.push("Missing description (use '> Brief description')");
  if (sectionCount === 0) issues.push("No sections found (use '## Section Name')");
  if (linkCount === 0) issues.push("No page links found (use '- [Page Title](url): Description')");
  const formatValid = hasTitle && hasDescription && sectionCount > 0 && linkCount > 0;
  if (linkCount < 5) suggestions.push("Consider adding more key pages (aim for 10-20)");
  if (sectionCount < 2) suggestions.push("Add more sections to organize content types");
  const lower = text.toLowerCase();
  const hasContact = lower.includes("contact");
  if (!hasContact) suggestions.push("Add a Contact section with email and location");
  const score = !formatValid ? 30 : linkCount < 5 || sectionCount < 2 ? 50 : !fullExists ? 70 : linkCount >= 10 && hasContact ? 100 : 90;
  return { present: true, formatValid, hasTitle, hasDescription, hasSections: sectionCount > 0, hasLinks: linkCount > 0, sectionCount, linkCount, score, issues: [...issues, ...(score < 90 ? suggestions : [])], suggestions };
}

/** A starting llms.txt from what the scan found. Nothing here is invented: it is the site's own title, description and pages, in two sections once there are enough pages. */
export function suggestLlmsTxt(name: string, summary: string, pages: { url: string; title: string }[]): string {
  const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", trade: "™", reg: "®", copy: "©", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘" };
  const plain = (t: string): string => t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => (e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()] ?? m)).replace(/\s+/g, " ").trim();
  const lines = [`# ${plain(name) || "Your business"}`, "", summary ? `> ${plain(summary)}` : "> Add one or two sentences saying what you do, for whom and where.", ""];
  const link = (p: { url: string; title: string }) => `- [${plain(p.title || p.url).replace(/[\[\]]/g, "")}](${p.url})`;
  // Each address once (a page can be reached with and without a trailing slash).
  const seen = new Set<string>();
  const list = pages.filter((p) => { const k = p.url.replace(/\/+$/, "").toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  const main = list.slice(0, list.length > 6 ? 6 : list.length), more = list.slice(main.length, 20);
  lines.push("## Main pages", "", ...main.map(link));
  if (more.length) lines.push("", "## More pages", "", ...more.map(link));
  return lines.join("\n") + "\n";
}
