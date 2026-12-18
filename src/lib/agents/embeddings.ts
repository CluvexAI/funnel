// Embeddings for agent memory: a line of text becomes a list of numbers that stands for its MEANING, so "how do I get my money back" finds
// "refunds are given within 14 days" although they share no word. The numbers come from the same OmniRoute / OpenRouter route the agents already
// use as their backup (Admin > OmniRoute: its address and key), with the model in AGENT_EMBEDDING_MODEL (default OpenAI text-embedding-3-small).
//
// Only the text of a saved memory line, or of a search, is sent (memory lines are already stripped of emails, phone numbers and keys when they
// are saved). Vectors are cut to 512 numbers (this model family is built so its first numbers carry the meaning), made unit length, and stored
// as one byte each, so a line costs about 700 characters in the index.

import { getOmniRoute } from "./store";
import { omniSettings } from "./keys";

export const EMBED_DIMS = 512;
export const EMBED_BATCH = 64;
export const EMBED_MAX_CHARS = 500;
export const embedModel = (env: NodeJS.ProcessEnv = process.env): string => (env.AGENT_EMBEDDING_MODEL ?? "").trim() || "openai/text-embedding-3-small";

export interface EmbedConfig { baseUrl: string; key: string; model: string }
/** Why embeddings cannot be used right now, or "" when they can. */
export function embedWhyNot(env: NodeJS.ProcessEnv = process.env): string {
  try {
    if (!getOmniRoute().enabled) return "OmniRoute is switched off (Admin → OmniRoute), and it is what embeds the memory.";
    const s = omniSettings(env);
    if (!s.baseUrl) return "OmniRoute's server address is not set.";
    if (!s.key) return "OmniRoute's API key is not set.";
    return "";
  } catch { return "OmniRoute settings could not be read."; }
}
export function embedConfig(env: NodeJS.ProcessEnv = process.env): EmbedConfig | null {
  if (embedWhyNot(env)) return null;
  const s = omniSettings(env);
  return { baseUrl: s.baseUrl.replace(/\/+$/, ""), key: s.key, model: embedModel(env) };
}

/** Embeds the texts. Aligned with the input; an entry is null when that batch failed. The whole result is null when embeddings are not set up. Never throws. */
export type EmbedFn = (texts: string[]) => Promise<(Float32Array | null)[] | null>;
export interface EmbedDeps { fetchImpl?: typeof fetch; config?: EmbedConfig | null; timeoutMs?: number }

export function unit(v: ArrayLike<number>, dims = EMBED_DIMS): Float32Array {
  const out = new Float32Array(Math.min(dims, v.length));
  let n = 0;
  for (let i = 0; i < out.length; i++) { out[i] = Number(v[i]) || 0; n += out[i] * out[i]; }
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < out.length; i++) out[i] /= n;
  return out;
}

export const embedViaRoute = (deps: EmbedDeps = {}): EmbedFn => async (texts) => {
  const c = deps.config === undefined ? embedConfig() : deps.config;
  if (!c) return null;
  const f = deps.fetchImpl ?? fetch;
  const base = c.baseUrl.replace(/\/+$/, "");
  const out: (Float32Array | null)[] = texts.map(() => null);
  for (let at = 0; at < texts.length; at += EMBED_BATCH) {
    const batch = texts.slice(at, at + EMBED_BATCH).map((t) => t.slice(0, EMBED_MAX_CHARS));
    try {
      const res = await f(`${base}/embeddings`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${c.key}` },
        body: JSON.stringify({ model: c.model, input: batch }),
        signal: AbortSignal.timeout(deps.timeoutMs ?? 30_000),
      });
      if (!res.ok) continue;
      const j = (await res.json()) as { data?: { index?: number; embedding?: number[] }[] };
      for (const d of j.data ?? []) {
        const i = typeof d.index === "number" ? d.index : -1;
        if (i >= 0 && i < batch.length && Array.isArray(d.embedding) && d.embedding.length >= 8) out[at + i] = unit(d.embedding);
      }
    } catch { /* this batch stays null; the caller tries again next time */ }
  }
  return out;
};

/** One byte per number, as base64: components of a unit vector are within -1..1. */
export function pack(v: Float32Array): string {
  const b = Buffer.alloc(v.length);
  for (let i = 0; i < v.length; i++) b.writeInt8(Math.max(-127, Math.min(127, Math.round(v[i] * 127))), i);
  return b.toString("base64");
}
export function unpack(s: string): Float32Array {
  const b = Buffer.from(s, "base64");
  const v = new Float32Array(b.length);
  for (let i = 0; i < b.length; i++) v[i] = b.readInt8(i) / 127;
  return v;
}
/** Cosine closeness of two unit-length vectors (1 = same meaning, 0 = unrelated). */
export function cosine(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length);
  let s = 0;
  for (let i = 0; i < n; i++) s += a[i] * b[i];
  return s;
}
