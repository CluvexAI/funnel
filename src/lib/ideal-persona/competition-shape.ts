// Ideal Customer Persona: the shape of the competition found by competition.ts, its report text, and the check for a stored copy. Used by screens too.

/** `rank`: Google organic position, null when only the AI Overview cites it. */
export interface CompetitionRow { domain: string; url: string; title: string; rank: number | null; aiCited: boolean; offer: string; gap: string }
export interface CompetitionGroup { label: string; query: string; takeaway: string; rows: CompetitionRow[]; platforms: string[] }
export type CompetitionHead = CompetitionGroup[];
export interface Competition { country: string; checkedAt: number; audience: CompetitionHead; product: CompetitionHead }

export const HEADS = [["audience", "Audience-wise competition"], ["product", "Product/Service-wise competition"]] as const;

const day = (at: number) => new Date(at).toISOString().slice(0, 10);
export const sourceLine = (c: Competition) => `From live Google searches in ${c.country} on ${day(c.checkedAt)}: organic results (SEO) and the sites Google's AI Overview cites (AEO/GEO).`;

export function competitionMarkdown(c: Competition): string {
  const group = (g: CompetitionGroup) => [
    `#### ${g.label}`,
    `Searched: "${g.query}"`,
    g.rows.length ? ["| Competitor | Google rank | In AI Overview | What they offer | Gap to use |", "| --- | --- | --- | --- | --- |", ...g.rows.map((r) => `| [${r.domain}](${r.url}) | ${r.rank ?? "Not in top 10"} | ${r.aiCited ? "Yes" : "No"} | ${r.offer || "Not clear"} | ${r.gap || "Not assessed"} |`)].join("\n") : "No competing business was found for this search.",
    g.takeaway,
    g.platforms.length ? `Also ranking: ${g.platforms.join(", ")}.` : "",
  ].filter(Boolean).join("\n\n");
  return [sourceLine(c), ...HEADS.map(([key, title]) => `### ${title}\n\n${c[key].map(group).join("\n\n") || "No search was made."}`)].join("\n\n");
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max) : "");
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** A stored copy, or undefined when it holds nothing usable. Links keep only web addresses. */
export function checkCompetition(raw: unknown): Competition | undefined {
  const r = obj(raw);
  const head = (v: unknown): CompetitionHead => arr(v).slice(0, 5).map((x) => {
    const g = obj(x);
    const rows = arr(g.rows).slice(0, 10).map((y) => {
      const o = obj(y);
      return { domain: text(o.domain, 100), url: text(o.url, 300), title: text(o.title, 120), rank: typeof o.rank === "number" && o.rank > 0 ? o.rank : null, aiCited: o.aiCited === true, offer: text(o.offer, 160), gap: text(o.gap, 160) };
    }).filter((y) => y.domain && /^https?:\/\/[^\s]+$/i.test(y.url));
    return { label: text(g.label, 80), query: text(g.query, 120), takeaway: text(g.takeaway, 300), rows, platforms: arr(g.platforms).map((p) => text(p, 100)).filter(Boolean).slice(0, 6) };
  }).filter((g) => g.label);
  const audience = head(r.audience), product = head(r.product);
  return audience.length || product.length ? { country: text(r.country, 60), checkedAt: Number(r.checkedAt) || 0, audience, product } : undefined;
}
