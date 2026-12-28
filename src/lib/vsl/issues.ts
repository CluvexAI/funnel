// VSL: the real problems an AI Audit found, as one flat, ranked list. Every issue keeps an `anchor`, the id of the element on the public audit page
// that shows it, so the video can point at it. Nothing is invented here: each issue is copied from the audit's own findings, checks or rivals.

import type { Audit } from "@/lib/ai-audit/store";
import { publicDeep } from "@/lib/ai-audit/deep";
import { anchorDeepCheck, anchorLocal, anchorRival } from "./anchors";

export type IssueSeverity = "critical" | "warning" | "note";
export type IssueKind = "local" | "deep" | "gap";

export interface Issue {
  /** Stable for one audit: local-0, deep-gmb-3, gap-1. */
  id: string;
  kind: IssueKind;
  /** The id of the element on /audit/<slug> that shows it. */
  anchor: string;
  severity: IssueSeverity;
  title: string;
  detail: string;
  /** What the audit says to do about it. May be empty. */
  fix: string;
  /** Where in the audit it came from, in the owner's words ("Google Business Profile"). */
  area: string;
  /** What kind of problem it is. An offer says which of these it solves. */
  tags: string[];
}

/** The kinds of problem an offer can say it solves. */
export const ISSUE_TAGS: readonly { key: string; label: string }[] = [
  { key: "gmb", label: "Google Business Profile" },
  { key: "reviews", label: "Reviews and ratings" },
  { key: "website", label: "Website and speed" },
  { key: "seo", label: "SEO (ranking on Google)" },
  { key: "aeo", label: "AI-search readiness" },
  { key: "technical", label: "Technical health" },
  { key: "structure", label: "Website structure" },
  { key: "social", label: "Social media" },
  { key: "competitors", label: "Falling behind rivals" },
  { key: "conversion", label: "Turning visitors into enquiries" },
];
export const TAG_KEYS: ReadonlySet<string> = new Set(ISSUE_TAGS.map((t) => t.key));

const SEVERITY_RANK: Record<IssueSeverity, number> = { critical: 3, warning: 2, note: 1 };
const clip = (s: unknown, n: number): string => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, n) : "");

/** Tags for a finding that has only free text (the "local" findings). */
export function tagsFromText(text: string): string[] {
  const t = text.toLowerCase();
  const out = new Set<string>();
  if (/review|rating|star/.test(t)) out.add("reviews");
  if (/website|web site|page|speed|mobile|load/.test(t)) out.add("website");
  if (/instagram|facebook|social|follower/.test(t)) out.add("social");
  if (/google|maps|profile|listing|hours|photo|category/.test(t)) out.add("gmb");
  if (/search|rank|keyword|seo/.test(t)) out.add("seo");
  if (/chatgpt|ai search|llm|ai-search/.test(t)) out.add("aeo");
  if (/enquir|lead|whatsapp|call|contact|form|book/.test(t)) out.add("conversion");
  if (/rival|competitor|ahead|behind/.test(t)) out.add("competitors");
  return [...out];
}

const AREA: Record<string, string> = { technical: "Technical health", structure: "Website structure", seo: "SEO", aeo: "AI-search readiness", gmb: "Google Business Profile", social: "Facebook and Instagram" };

/** All the problems in an audit, worst first. Passed checks and "unknown" checks are not problems and are left out. */
export function auditIssues(a: Audit): Issue[] {
  const out: Issue[] = [];

  (a.localFindings ?? []).forEach((f, i) => {
    out.push({
      id: `local-${i}`, kind: "local", anchor: anchorLocal(i), severity: f.severity, title: clip(f.title, 160), detail: clip(f.detail, 500), fix: "", area: "Your online presence",
      tags: tagsFromText(`${f.title} ${f.detail}`),
    });
  });

  // The public report numbers a section's checks after leaving out the unknown ones, so the same list is used here.
  const deep = publicDeep(a.deep);
  for (const s of deep?.sections ?? []) {
    s.checks.forEach((c, i) => {
      if (c.status !== "warn" && c.status !== "fail") return;
      out.push({
        id: `deep-${s.key}-${i}`, kind: "deep", anchor: anchorDeepCheck(s.key, i), severity: c.status === "fail" ? "critical" : "warning",
        title: clip(c.label, 160), detail: clip(c.detail, 500), fix: clip(c.fix, 400), area: AREA[s.key] ?? s.label,
        tags: [...new Set([s.key, ...tagsFromText(`${c.label} ${c.detail}`)])],
      });
    });
  }

  const mine = a.fame ?? a.scores.overall;
  (a.competitors ?? []).forEach((c, i) => {
    if (c.fame <= mine) return;
    out.push({
      id: `gap-${i}`, kind: "gap", anchor: anchorRival(i), severity: c.fame - mine >= 15 ? "critical" : "warning",
      title: `${clip(c.name, 80)} is ahead of ${clip(a.business.name, 80)}`, detail: clip(c.insight, 400) || `${clip(c.name, 80)} scores ${c.fame}/100 against ${mine}/100.`, fix: "", area: "Nearby rivals", tags: ["competitors"],
    });
  });

  return out.sort((x, y) => SEVERITY_RANK[y.severity] - SEVERITY_RANK[x.severity] || x.id.localeCompare(y.id));
}

/** Tags an offer can match for an issue: its kind of problem, plus the exact check ("gmb:3") for the deep ones. */
export const issueTags = (i: Issue): string[] => i.tags;

/** Every number the audit shows about this business. A script may repeat these and nothing else (see script.ts). */
export function auditNumbers(a: Audit): Set<string> {
  const text: string[] = [];
  const add = (v: unknown) => { if (typeof v === "number" && Number.isFinite(v)) text.push(String(v)); else if (typeof v === "string") text.push(v); };
  add(a.scores.overall); add(a.fame); add(a.business.rating); add(a.business.reviews);
  add(a.loss?.monthly); add(a.loss?.basis);
  const g = a.signals?.gbp;
  add(g?.rating); add(g?.reviews);
  for (const r of a.signals?.ranks ?? []) { add(r.position); add(r.total); }
  const m = a.metrics;
  if (m) { add(m.search); add(m.wordOfMouth); add(m.reviewsBuzz); add(m.referral); }
  for (const c of a.competitors ?? []) { add(c.fame); add(c.rating); add(c.reviews); add(c.insight); for (const k of Object.values(c.metrics ?? {})) add(k); }
  for (const i of auditIssues(a)) { add(i.title); add(i.detail); add(i.fix); }
  for (const s of publicDeep(a.deep)?.sections ?? []) add(s.score);
  return numbersIn(text.join(" \n "));
}

/** The numbers written in a text, without thousands commas and trailing zeros ("1,200" -> "1200", "4.50" -> "4.5"). */
export function numbersIn(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const n = Number(m[0].replace(/,/g, ""));
    if (Number.isFinite(n)) out.add(String(n));
  }
  return out;
}
