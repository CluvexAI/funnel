// "Draft prompt with AI": the AI Video Director writes a talking-head scene picture prompt for a character from the person's one-line idea. Without a Claude key (or when the
// employee is paused or over its cap) the built-in preset text is used, so the button always works. It only writes a suggestion; nothing is generated or charged here.

import { openAgentCall } from "@/lib/agents/use";
import { modelFetch, runTags } from "@/lib/agents/provider";
import { agentApiKey, agentCanCall } from "@/lib/agents/keys";
import { DIRECTOR } from "../quick/director";
import { SCENE_PRESETS, scenePrompt, subjectOf } from "./prompts";
import type { Gender } from "./store";

export interface Drafted { prompt: string; planner: "claude" | "builtin"; note?: string }
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

const SYSTEM =
  "You write one prompt for an AI image model that makes a talking-head picture of a character. The character is given to the image model as reference pictures, so never describe the face. " +
  "Say where the person is, how they sit or stand, the camera position, the light and the mood, in two or three plain sentences. The picture is vertical 9:16, upper body, looking at the camera. " +
  "Keep the hairstyle exactly as in the reference. Never ask for text, logos, captions or real people's names in the picture. Reply with the prompt only.";

export async function draftScenePrompt(i: { idea: string; preset?: string; gender?: Gender; hairNote?: string }, fetcher: typeof fetch | null = null): Promise<Drafted> {
  const preset = SCENE_PRESETS.find((p) => p.key === i.preset);
  const fallback = (note?: string): Drafted => ({ prompt: scenePrompt(preset, clean(i.idea, 400), i.gender, i.hairNote), planner: "builtin", ...(note ? { note } : {}) });
  if (!agentCanCall(DIRECTOR)) return fallback();
  const call = openAgentCall(DIRECTOR, { model: process.env.CS_ANTHROPIC_MODEL || "claude-sonnet-5-5", maxTokens: 600 }, { task: "character scene", action: "improve_prompt" });
  if (call.stopped) return fallback("The AI Video Director is paused or has reached its spend cap, so the preset text was used.");
  const started = Date.now();
  try {
    const res = await (fetcher ?? modelFetch(DIRECTOR, { budgetMs: 60_000 }))("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: AbortSignal.timeout(60_000),
      headers: { "Content-Type": "application/json", "x-api-key": agentApiKey(DIRECTOR), "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: call.model, max_tokens: call.maxTokens, temperature: 0.7, system: call.system(SYSTEM),
        messages: [{ role: "user", content: `Character: a ${subjectOf(i.gender)}.${i.hairNote ? ` Hair: ${clean(i.hairNote, 120)}.` : ""}\nStarting point: ${(preset ?? SCENE_PRESETS[0]).label}.\nIdea: ${clean(i.idea, 400) || "a friendly talking-head video"}` }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}`);
    const body = (await res.json()) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    const text = clean((body.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join(" "), 1400);
    const usage = { tokensIn: Number(body.usage?.input_tokens) || 0, tokensOut: Number(body.usage?.output_tokens) || 0, latencyMs: Date.now() - started };
    if (text.length >= 20) {
      call.log({ input: clean(i.idea, 80), output: "scene prompt", ok: true, ...runTags(res), fallback: false, outcome: "character scene prompt drafted", ...usage });
      // Whatever the model wrote, the framing and the hair rules are always there.
      return { prompt: `${text} ${i.hairNote ? `Keep the hair exactly as in the reference: ${clean(i.hairNote, 120)}.` : "Keep the hairstyle exactly as in the reference."} Vertical 9:16 photo, no text, no logos, no watermarks.`.slice(0, 1900), planner: "claude" };
    }
    call.log({ input: clean(i.idea, 80), output: "No usable prompt", ok: false, engine: "fallback", fallback: true, ...usage });
    return fallback("Claude's answer could not be used, so the preset text was used.");
  } catch (e) {
    call.log({ input: clean(i.idea, 80), output: e instanceof Error ? e.message : "error", ok: false, engine: "fallback", fallback: true });
    return fallback("Claude could not be reached, so the preset text was used.");
  }
}
