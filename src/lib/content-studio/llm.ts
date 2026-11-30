// Content Studio — multi-LLM provider factory (plan §4, §8). One call site
// (`generateStructured`) fans out to Anthropic / OpenAI / Google Gemini based on which
// API keys are configured, with strict post-validation and a deterministic builtin
// fallback so the pipeline still runs on a bare server (same philosophy as
// lib/client-portals/ai-content.ts). API keys are only ever read server-side.

import { backupAnswer } from "@/lib/agents/provider";

export type LlmProvider = "anthropic" | "openai" | "gemini" | "omniroute" | "builtin";

export interface StructuredRequest {
  system: string;
  prompt: string;
  /** Human hint of the expected JSON shape (embedded into the prompt). */
  schemaHint: string;
  maxTokens?: number;
  temperature?: number;
  /** The Agent Configuration Center slug making this call. When set, OmniRoute (Admin > OmniRoute) answers if no provider is set up or every one fails. */
  agent?: string;
}

export interface StructuredResult<T> {
  ok: boolean;
  data: T | null;
  provider: LlmProvider;
  raw: string;
  error?: string;
  /** Set when OmniRoute answered: the model and why the usual providers were not used. */
  backup?: { model: string; reason: string };
}

const TIMEOUT_MS = 45_000;

/** Tolerant JSON extraction: fenced blocks first, then the outermost {...} / [...] blob. */
export function extractJson(text: string): unknown | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fenced?.[1], text];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const trimmed = candidate.trim();
    try {
      return JSON.parse(trimmed);
    } catch {
      /* fall through to brace scan */
    }
    for (const open of ["{", "["]) {
      const close = open === "{" ? "}" : "]";
      const start = trimmed.indexOf(open);
      const end = trimmed.lastIndexOf(close);
      if (start >= 0 && end > start) {
        try {
          return JSON.parse(trimmed.slice(start, end + 1));
        } catch {
          /* try next */
        }
      }
    }
  }
  return null;
}

async function callAnthropic(req: StructuredRequest, apiKey: string): Promise<string> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: process.env.CS_ANTHROPIC_MODEL || "claude-sonnet-4-5",
      max_tokens: req.maxTokens ?? 2048,
      temperature: req.temperature ?? 0.6,
      system: req.system,
      messages: [{ role: "user", content: `${req.prompt}\n\nRespond with JSON only, matching: ${req.schemaHint}` }],
    }),
  });
  if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}`);
  const body = (await res.json()) as { content?: { type: string; text?: string }[] };
  return (body.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n");
}

async function callOpenAi(req: StructuredRequest, apiKey: string): Promise<string> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: process.env.CS_OPENAI_MODEL || "gpt-4o",
      max_tokens: req.maxTokens ?? 2048,
      temperature: req.temperature ?? 0.6,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: `${req.system}\nRespond with JSON only, matching: ${req.schemaHint}` },
        { role: "user", content: req.prompt },
      ],
    }),
  });
  if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}`);
  const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return body.choices?.[0]?.message?.content ?? "";
}

async function callGemini(req: StructuredRequest, apiKey: string): Promise<string> {
  const model = process.env.CS_GEMINI_MODEL || "gemini-2.0-flash";
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
    method: "POST",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: `${req.system}\n${req.prompt}\n\nRespond with JSON only, matching: ${req.schemaHint}` }] }],
      generationConfig: { temperature: req.temperature ?? 0.6, maxOutputTokens: req.maxTokens ?? 2048 },
    }),
  });
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const body = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  return body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("\n") ?? "";
}

interface ProviderCall {
  name: Exclude<LlmProvider, "builtin">;
  key: string | undefined;
  call: (req: StructuredRequest, apiKey: string) => Promise<string>;
}

const PROVIDER_CHAIN: ProviderCall[] = [
  { name: "anthropic", key: process.env.ANTHROPIC_API_KEY, call: callAnthropic },
  { name: "openai", key: process.env.OPENAI_API_KEY, call: callOpenAi },
  { name: "gemini", key: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY, call: callGemini },
];

/**
 * Generate structured (JSON) output. Providers are tried in order — Claude → OpenAI →
 * Gemini — then the deterministic fallback runs. The first valid parse wins.
 */
export async function generateStructured<T>(
  req: StructuredRequest,
  fallback: () => T,
): Promise<StructuredResult<T>> {
  let tried = false;
  for (const provider of PROVIDER_CHAIN) {
    const key = provider.key?.trim();
    if (!key) continue;
    tried = true;
    try {
      const raw = await provider.call(req, key);
      const parsed = extractJson(raw);
      if (parsed && typeof parsed === "object") {
        return { ok: true, data: parsed as T, provider: provider.name, raw };
      }
      // Malformed model output: try the next provider rather than trusting it (plan §7).
    } catch {
      /* try next provider */
    }
  }
  // Every provider failed, or none is set up: the agent's OmniRoute backup answers once before the built-in fallback.
  if (req.agent) {
    const rescued = await backupAnswer(req.agent, { system: req.system, user: `${req.prompt}\n\nRespond with JSON only, matching: ${req.schemaHint}`, maxTokens: req.maxTokens, temperature: req.temperature }, tried ? "failed" : "missing-key", TIMEOUT_MS);
    const parsed = rescued ? extractJson(rescued.text) : null;
    if (rescued && parsed && typeof parsed === "object") return { ok: true, data: parsed as T, provider: "omniroute", raw: rescued.text, backup: { model: rescued.model, reason: rescued.reason } };
  }
  return { ok: true, data: fallback(), provider: "builtin", raw: "" };
}

/** Which providers are actually configured (surfaced in Settings UI + diagnostics). */
export function configuredProviders(): LlmProvider[] {
  const configured: LlmProvider[] = [];
  for (const p of PROVIDER_CHAIN) if (p.key?.trim()) configured.push(p.name);
  if (configured.length === 0) configured.push("builtin");
  return configured;
}
