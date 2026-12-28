// What an AI engine answers to a question, from DataForSEO's live endpoints (server only), so the business can see whether it is named or linked. Three engines are
// offered, each through the service that exposes it: ChatGPT and Gemini (their answer pages) and Google's AI Overview (inside Google's results). Request and answer
// shapes follow open-seo (MIT, see ../NOTICE.md). An engine that shows no answer for a question (Google often shows no AI Overview) is reported as "no answer", never
// as a miss, so a missing answer cannot lower a visibility rate.

import { dfsPost, hostKey, type CallOptions } from "./dataforseo";

export type AiEngine = "chatgpt" | "gemini" | "google";
export const AI_ENGINES: readonly AiEngine[] = ["chatgpt", "gemini", "google"];
export const AI_ENGINE_NAME: Record<AiEngine, string> = { chatgpt: "ChatGPT", gemini: "Gemini", google: "Google AI" };

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export interface ParsedAnswer { answered: boolean; text: string; domains: string[]; urls: string[] }

/** Answer prose for brand matching: images and citation pills ([1], [example.com]) are removed, links keep their label, formatting marks go. Exported for tests. */
export function markdownToText(markdown: string): string {
  return markdown
    .replace(/!\[[^\]]*\]\([^)\s]*\)/g, "")
    .replace(/\[((?:[^[\]]|\[[^\]]*\])*)\]\((https?:\/\/[^)\s]+)\)/g, (_m, label: string, url: string) => (citationPill(label, url) ? "" : label))
    .replace(/\*\*|__|`/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^(\s*)[*+-]\s+/gm, "$1")
    .replace(/\0/g, "");
}
function citationPill(label: string, url: string): boolean {
  const t = label.replace(/^\[|\]$/g, "").trim().toLowerCase();
  if (/^\d+$/.test(t)) return true;
  try { return hostKey(t) === hostKey(new URL(url).hostname); } catch { return false; }
}

/** http(s) addresses only, in order, without repeats and without Google's own redirect wrappers. */
function cited(list: unknown[]): { urls: string[]; domains: string[] } {
  const urls: string[] = [], domains: string[] = [];
  for (const raw of list) {
    const u = str(obj(raw).url);
    let parsed: URL;
    try { parsed = new URL(u); } catch { continue; }
    const googleRedirect = /(^|\.)google\.[a-z.]+$/.test(parsed.hostname) && parsed.pathname.startsWith("/goto");
    if (!/^https?:$/.test(parsed.protocol) || googleRedirect) continue;
    parsed.hash = "";
    const clean = parsed.toString().slice(0, 300);
    if (!urls.includes(clean)) urls.push(clean);
    const d = hostKey(parsed.hostname);
    if (!domains.includes(d)) domains.push(d);
  }
  return { urls: urls.slice(0, 40), domains: domains.slice(0, 40) };
}

/** Reads one live answer. ChatGPT and Gemini give `markdown` and `sources`; Google gives an `ai_overview` item among its results. Exported for tests. */
export function parseAiAnswer(result: unknown, engine: AiEngine): ParsedAnswer {
  const r = obj(result);
  let markdown = "";
  let sources: unknown[] = [];
  if (engine === "google") {
    const overview = obj(arr(r.items).find((i) => obj(i).type === "ai_overview"));
    markdown = str(overview.markdown);
    sources = [...arr(overview.references), ...arr(overview.items).flatMap((i) => arr(obj(i).references))];
    // A site the text links to counts as cited even when Google lists no source for it.
    for (const m of markdown.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)) sources.push({ url: m[1] });
  } else {
    markdown = str(r.markdown);
    sources = arr(r.sources);
  }
  const text = markdownToText(markdown).trim();
  const c = cited(sources);
  return { answered: text.length > 0, text: text.slice(0, 20_000), domains: c.domains, urls: c.urls };
}

export interface AnswerQuery { engine: AiEngine; prompt: string; location: number; language?: string }

const ENDPOINT: Record<AiEngine, string> = {
  chatgpt: "/v3/ai_optimization/chat_gpt/llm_scraper/live/advanced",
  gemini: "/v3/ai_optimization/gemini/llm_scraper/live/advanced",
  google: "/v3/serp/google/organic/live/advanced",
};

/** Asks one engine one question and returns its answer. Throws a readable error when the service refuses or fails. */
export async function fetchAiAnswer(q: AnswerQuery, opts: CallOptions = {}): Promise<ParsedAnswer & { costUsd: number }> {
  // DataForSEO reads %-escapes in the keyword, so a literal % or + is escaped.
  const keyword = q.prompt.replace(/%/g, "%25").replace(/\+/g, "%2B");
  const body: Json = { keyword, location_code: q.location, language_code: q.language ?? "en" };
  if (q.engine === "google") Object.assign(body, { depth: 10, load_async_ai_overview: true, resolve_goto_urls: true });
  const { result, costUsd } = await dfsPost(ENDPOINT[q.engine], [body], { ...opts, emptyOk: true, timeoutMs: opts.timeoutMs ?? 190_000 });
  return { ...parseAiAnswer(result[0], q.engine), costUsd };
}
