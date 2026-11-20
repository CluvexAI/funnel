// Server-side rendering check, the skill's rule (scripts/fetch_page.py): a page is "client-rendered" only when it has a JavaScript app root (an element whose
// id contains app, root, __next or __nuxt) holding fewer than 50 characters of text AND the whole page has fewer than 200 words. A site that is
// server-rendered or pre-rendered has plenty of text even when it also has a framework root, so it passes. Pure.
// Source: CluvexAI/geo-seo-claude, commit d553534 (see NOTICE.md).

const decode = (s: string): string => s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");

/** The text pieces of a fragment, each trimmed and joined with nothing between (BeautifulSoup's get_text(strip=True), which the skill measures with). */
const strippedLength = (inner: string): number => inner.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "").split(/<[^>]*>/).map((x) => decode(x).trim()).join("").length;

/** The inner HTML of the element that opens at `start` (right after its opening tag), found by counting nested tags of the same name. */
function innerOf(html: string, tag: string, start: number): string {
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
  re.lastIndex = start;
  let depth = 1, m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(start, m.index);
  }
  return html.slice(start);
}

/** The words the skill counts on a page: all text outside script, style, nav, footer and header. */
export function pageWordCount(html: string): number {
  const body = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|nav|footer|header)\b[\s\S]*?<\/\1\s*>/gi, " ");
  return decode(body.replace(/<[^>]*>/g, " ")).split(/\s+/).filter(Boolean).length;
}

export interface SsrResult { clientOnly: boolean; roots: { id: string; textLength: number }[]; words: number }

export function detectSsr(html: string): SsrResult {
  const roots: { id: string; textLength: number }[] = [];
  for (const m of html.matchAll(/<([a-z][a-z0-9]*)\b[^>]*\bid\s*=\s*["']([^"']*)["'][^>]*>/gi)) {
    if (!/(app|root|__next|__nuxt)/i.test(m[2])) continue;
    const start = (m.index ?? 0) + m[0].length;
    roots.push({ id: m[2], textLength: strippedLength(innerOf(html, m[1], start)) });
  }
  const words = pageWordCount(html);
  return { clientOnly: roots.some((r) => r.textLength < 50 && words < 200), roots, words };
}
