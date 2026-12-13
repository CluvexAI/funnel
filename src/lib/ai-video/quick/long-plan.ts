// Quick Studio > Long video: turns an idea into scenes. Claude (when its key is set) writes a shared visual style and one short shot description per scene, so the
// clips make a story; without a key a built-in planner spreads the idea over varied shots. Either way the result is cleaned here: the number of scenes, the
// length of each and the size of every text are fixed by the server, so a model's answer can never ask for more than the limits allow.

import { openAgentCall } from "@/lib/agents/use";
import { modelFetch, runTags } from "@/lib/agents/provider";
import { agentApiKey, agentCanCall } from "@/lib/agents/keys";
import { extractJson } from "@/lib/content-studio/llm";
import { kieModelOptions } from "@/lib/ai-images/kie-models";
import { MAX_SCENES, MAX_TOTAL_SECONDS, MIN_TOTAL_SECONDS } from "./long-store";

export interface PlannedScene { prompt: string }
export interface Plan { style: string; scenes: PlannedScene[]; planner: "claude" | "builtin"; note?: string }

const AGENT = "content-studio-video-ai";
const clean = (s: unknown, n: number): string => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, n) : "");

/** The scene length for a model: the length it allows that is nearest to 10 seconds (6 when the model has no choice). */
export function sceneSeconds(model: string, wanted = 10): number {
  const d = kieModelOptions("video", model)?.durations ?? [];
  if (!d.length) return 6;
  return d.reduce((b, x) => (Math.abs(x - wanted) < Math.abs(b - wanted) ? x : b), d[0]);
}

export type Sizing = { ok: true; total: number; perScene: number; count: number } | { ok: false; error: string };

/** How many scenes a video of `total` seconds needs, with the model's scene length. */
export function sizeLong(totalIn: unknown, model: string): Sizing {
  const n = Math.round(Number(totalIn));
  if (!Number.isFinite(n) || n < MIN_TOTAL_SECONDS || n > MAX_TOTAL_SECONDS) return { ok: false, error: `Choose a length from ${MIN_TOTAL_SECONDS} seconds to ${MAX_TOTAL_SECONDS / 60} minutes.` };
  const perScene = sceneSeconds(model);
  const count = Math.max(1, Math.ceil(n / perScene));
  if (count > MAX_SCENES) return { ok: false, error: `That needs ${count} scenes; the most is ${MAX_SCENES}. Choose a shorter video or a model with longer clips.` };
  return { ok: true, total: count * perScene, perScene, count };
}

const SHOTS = [
  "wide establishing shot", "close-up on the main subject", "slow tracking shot", "overhead view", "over-the-shoulder view", "low-angle shot", "detail shot of hands at work",
  "slow push-in", "side view, shallow depth of field", "pull-back reveal",
];

/** Without Claude: the idea's own lines or sentences first, then the same idea seen from different shots. */
export function builtinPlan(idea: string, count: number): Plan {
  const parts = idea.split(/\n+|(?<=[.!?])\s+/).map((s) => clean(s, 300)).filter((s) => s.length > 2);
  const scenes: PlannedScene[] = [];
  for (let i = 0; i < count; i++) {
    const base = parts.length >= count ? parts[Math.floor((i * parts.length) / count)] : parts[i % Math.max(1, parts.length)] ?? clean(idea, 300);
    const shot = SHOTS[i % SHOTS.length];
    scenes.push({ prompt: clean(parts.length >= count ? base : `${base}. ${shot}, part ${i + 1} of ${count}`, 600) });
  }
  return { style: "Cinematic, consistent look, natural light, smooth camera movement", scenes, planner: "builtin", note: "Add ANTHROPIC_API_KEY for Claude to write a different shot for each scene." };
}

const SYSTEM =
  "You are the director of a short film for a small business's social media. You split an idea into scenes for an AI video generator. " +
  "Each scene is ONE continuous shot of a few seconds: say what is seen and how the camera moves, in one or two plain sentences. " +
  "Keep the same subject, place and look across scenes so the clips cut together. Never ask for text, logos, captions or real people's names in the picture.";

/** What Claude answered, cleaned: a style and exactly `count` scenes (dropped extras; too few makes it unusable so the built-in plan is used). */
export function cleanPlan(raw: unknown, count: number): Plan | null {
  const o = raw as { style?: unknown; scenes?: unknown } | null;
  if (!o || !Array.isArray(o.scenes)) return null;
  const scenes = o.scenes.map((s) => clean(typeof s === "string" ? s : (s as { prompt?: unknown })?.prompt, 600)).filter(Boolean).slice(0, count);
  if (scenes.length < count) return null;
  return { style: clean(o.style, 300) || "Cinematic, consistent look", scenes: scenes.map((prompt) => ({ prompt })), planner: "claude" };
}

export async function planScenes(idea: string, count: number, perScene: number, businessName?: string): Promise<Plan> {
  if (!agentCanCall(AGENT)) return builtinPlan(idea, count);
  const call = openAgentCall(AGENT, { model: process.env.CS_ANTHROPIC_MODEL || "claude-sonnet-5-5", maxTokens: 8000 }, { task: businessName ?? "", action: "draft_video_script" });
  if (call.stopped) return { ...builtinPlan(idea, count), note: "The video planner is paused or has reached its spend cap, so a built-in plan was made instead." };
  const started = Date.now();
  try {
    const res = await modelFetch(AGENT, { budgetMs: 120_000 })("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: AbortSignal.timeout(120_000),
      headers: { "Content-Type": "application/json", "x-api-key": agentApiKey(AGENT), "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: call.model, max_tokens: call.maxTokens, temperature: 0.7, system: call.system(SYSTEM),
        messages: [{ role: "user", content: `Idea${businessName ? ` for ${businessName}` : ""}: ${idea}\n\nMake exactly ${count} scenes of about ${perScene} seconds each, in story order.\nReply with JSON only: {"style": string (one sentence of look and mood shared by every scene), "scenes": [string, ...]}` }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}`);
    const body = (await res.json()) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    const plan = cleanPlan(extractJson((body.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n")), count);
    const usage = { tokensIn: Number(body.usage?.input_tokens) || 0, tokensOut: Number(body.usage?.output_tokens) || 0, latencyMs: Date.now() - started };
    if (plan) { call.log({ input: idea.slice(0, 80), output: `${count} scenes`, ok: true, ...runTags(res), fallback: false, outcome: "video plan drafted", ...usage }); return plan; }
    call.log({ input: idea.slice(0, 80), output: "No usable plan", ok: false, engine: "fallback", fallback: true, ...usage });
    return { ...builtinPlan(idea, count), note: "Claude's plan could not be used, so a built-in plan was made instead." };
  } catch (e) {
    call.log({ input: idea.slice(0, 80), output: e instanceof Error ? e.message : "error", ok: false, engine: "fallback", fallback: true });
    return { ...builtinPlan(idea, count), note: "Claude could not be reached, so a built-in plan was made instead." };
  }
}
