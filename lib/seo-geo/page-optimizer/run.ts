// One Page Optimizer run: fetch the page (public sites only, through safeFetchText), read it, check it against the target search, and build the fix kit.

import { isIP } from "node:net";
import { UnsafeUrlError, isPrivateAddress, normalizePublicUrl, safeFetchText } from "@/lib/net/safe-fetch";
import { analyzeHtml, factCandidates } from "./analyze";
import { INTENTS, checkPage, type Intent, type PageCheck, type PageInput, type PageResult } from "./check";
import { improveKit, rewritePassages } from "./ai";
import { buildKit, type FixKit } from "./kit";

export interface PageRunInput extends PageInput { url: string; facts: string[] }

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "");
const lines = (v: unknown, n: number, max: number): string[] => (Array.isArray(v) ? v : typeof v === "string" ? v.split("\n") : []).map((x) => text(x, max)).filter(Boolean).slice(0, n);

export function cleanRunInput(raw: unknown): { ok: true; input: PageRunInput } | { ok: false; error: string } {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const url = text(o.url, 2000);
  const keyword = text(o.keyword, 80);
  if (!url) return { ok: false, error: "Enter the address of the page." };
  if (keyword.length < 3) return { ok: false, error: "Enter the search this page should answer (for example: root canal treatment)." };
  try {
    const u = normalizePublicUrl(url);
    const host = u.hostname.replace(/^\[|\]$/g, "");
    if (isIP(host) && isPrivateAddress(host)) return { ok: false, error: "That address isn't a public website." };
  } catch (e) { return { ok: false, error: e instanceof Error && e.message ? e.message : "That isn't a page address we can check." }; }
  return { ok: true, input: { url, keyword, intent: INTENTS.includes(o.intent as Intent) ? (o.intent as Intent) : "informational", longtail: lines(o.longtail, 15, 140), business: text(o.business, 80), city: text(o.city, 60), facts: lines(o.facts, 40, 260) } };
}

export interface PageRun { engine: "built-in" | "claude"; note: string; finalUrl: string; status: number; result: PageResult; kit: FixKit; candidates: string[]; summary: { title: string; description: string; h1: string; words: number; headings: number; passages: number } }

export async function runPageOptimizer(input: PageRunInput, html?: { body: string; finalUrl: string; status: number }, opts: { useAi?: boolean } = {}): Promise<{ ok: true; run: PageRun } | { ok: false; error: string }> {
  let page = html;
  if (!page) {
    try {
      const r = await safeFetchText(input.url, { timeoutMs: 15_000, maxBytes: 2_000_000 });
      if (r.status >= 400) return { ok: false, error: `The page answered with status ${r.status}, so it could not be read.` };
      if (!/html/i.test(r.contentType) && !/^\s*<(!doctype|html)/i.test(r.body)) return { ok: false, error: "That address is not a web page (it did not return HTML)." };
      page = { body: r.body, finalUrl: r.finalUrl, status: r.status };
    } catch (e) { return { ok: false, error: e instanceof UnsafeUrlError && e.message ? e.message : "The page could not be fetched. Check the address and that the site is public." }; }
  }
  const facts = analyzeHtml(page.body, page.finalUrl);
  const result = checkPage(facts, input);
  let kit = buildKit(facts, input, result, input.facts);
  let engine: PageRun["engine"] = "built-in", note = "";
  if (opts.useAi) {
    const better = await improveKit(facts, input, input.facts, kit);
    const rw = await rewritePassages(facts, input, input.facts, kit.weak ?? []);
    const over = { ...(better.over ?? {}), ...(rw.rewrites.length ? { rewrites: rw.rewrites } : {}) };
    if (Object.keys(over).length) { kit = buildKit(facts, input, result, input.facts, over); engine = "claude"; } else note = better.why || rw.why;
  }
  return { ok: true, run: { engine, note, finalUrl: page.finalUrl, status: page.status, result, kit, candidates: factCandidates(facts), summary: { title: facts.title, description: facts.description, h1: facts.h1[0] ?? "", words: facts.wordCount, headings: facts.headings.length, passages: facts.passages.length } } };
}

export type { PageCheck };
