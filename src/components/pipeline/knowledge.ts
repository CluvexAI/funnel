// Voice plan §13 — knowledge retrieval. Chunk sources into short, voice-friendly
// passages and rank them against a question with a transparent term-overlap score.
// Answers come only from retrieved passages (grounded) or are refused so the agent
// hands off instead of guessing. Pure functions — unit tested.

import type { AgentConfig, KnowledgeSource } from "./types";

export interface KnowledgeHit {
  /** "faq" for a business-profile FAQ pair, otherwise the knowledge source id. */
  sourceId: string;
  sourceLabel: string;
  sourceType: "faq" | KnowledgeSource["type"];
  passage: string;
  score: number;
}

export interface KnowledgeAnswer {
  question: string;
  answer: string;
  hits: KnowledgeHit[];
  /** false → nothing relevant was found; the agent must hand off (§13 grounding rules). */
  grounded: boolean;
}

/** Short chunks keep prompts small and retrieval precise (§13 pipeline). */
export function chunkText(text: string, maxLen = 320): string[] {
  const clean = text.trim();
  if (!clean) return [];
  const sentences = clean.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let current = "";
  for (const s of sentences) {
    if (current && `${current} ${s}`.length > maxLen) {
      chunks.push(current.trim());
      current = s;
    } else {
      current = current ? `${current} ${s}` : s;
    }
    // Hard-wrap very long sentences so one monster line never exceeds the chunk size.
    while (current.length > maxLen) {
      chunks.push(current.slice(0, maxLen).trim());
      current = current.slice(maxLen);
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks.filter(Boolean);
}

const tokenize = (s: string): string[] =>
  s
    .toLowerCase()
    .split(/[^a-z0-9₹]+/)
    .filter((w) => w.length > 2);

/** FAQ pairs + uploaded/indexed sources, scored by query-term coverage. */
export function searchKnowledge(
  config: AgentConfig,
  sources: KnowledgeSource[],
  query: string,
  topK = 4,
): KnowledgeHit[] {
  const words = tokenize(query);
  if (!words.length) return [];
  const hits: KnowledgeHit[] = [];

  for (const f of config.businessProfile.faq) {
    const passage = `${f.q} — ${f.a}`.trim();
    const hay = passage.toLowerCase();
    const matched = words.filter((w) => hay.includes(w)).length;
    if (matched > 0) {
      hits.push({
        sourceId: "faq",
        sourceLabel: "Business FAQ",
        sourceType: "faq",
        passage,
        score: matched / words.length,
      });
    }
  }

  for (const s of sources) {
    if (s.status !== "ready") continue;
    for (const chunk of chunkText(s.content || s.title)) {
      const hay = chunk.toLowerCase();
      const matched = words.filter((w) => hay.includes(w)).length;
      if (matched > 0) {
        hits.push({
          sourceId: s.id,
          sourceLabel: s.title,
          sourceType: s.type,
          passage: chunk,
          score: matched / words.length,
        });
      }
    }
  }

  return hits.sort((a, b) => b.score - a.score).slice(0, Math.max(1, topK));
}

/** Below this coverage we treat the retrieval as "nothing relevant" (§13). */
export const GROUNDING_THRESHOLD = 0.34;

/**
 * §13 — answer strictly from retrieved passages with their sources cited, or report
 * no grounded answer so the agent hands off to a human instead of guessing.
 */
export function answerWithCitations(
  config: AgentConfig,
  sources: KnowledgeSource[],
  query: string,
  topK = 4,
): KnowledgeAnswer {
  const hits = searchKnowledge(config, sources, query, topK);
  const good = hits.filter((h) => h.score >= GROUNDING_THRESHOLD);
  if (!good.length) {
    return {
      question: query,
      answer: "",
      hits,
      grounded: false,
    };
  }
  return {
    question: query,
    answer: good[0].passage,
    hits: good,
    grounded: true,
  };
}

/** §13 — compact citation list ("FAQ · Pricing doc") for the UI and call transcripts. */
export function citeLabels(hits: KnowledgeHit[]): string[] {
  return [...new Set(hits.map((h) => h.sourceLabel))];
}
