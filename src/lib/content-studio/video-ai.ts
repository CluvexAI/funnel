// Content Studio — the AI video editor. Claude (when ANTHROPIC_API_KEY is set) is shown preview frames from the
// video plus its scene cuts and the owner's instruction, and answers with an EDIT PLAN: which parts to keep, in what
// order, with what caption. The plan is then clamped by sanitizeSpec and rendered by video-edit.ts, so the model never
// touches files or ffmpeg. Without a key a built-in planner picks well-spread shots at scene cuts.

import { openAgentCall, type AgentCall } from "@/lib/agents/use";
import { modelFetch, runTags } from "@/lib/agents/provider";
import { agentApiKey, agentCanCall } from "@/lib/agents/keys";
import { extractJson } from "./llm";
import { MAX_OUTPUT_SECONDS, MIN_CLIP_SECONDS, sanitizeSpec, type EditClip } from "./video-edit";

export interface ReelPlan {
  title: string;
  hook?: string;
  reason?: string;
  clips: EditClip[];
}

export interface PlanRequest {
  instruction: string;
  mode: "edit" | "reels";
  targetSeconds: number;
  count: number;
  durationSec: number;
  scenes: number[];
  frames: { t: number; b64: string }[];
  businessName?: string;
  fileName?: string;
}

export interface PlanResult {
  plans: ReelPlan[];
  provider: "anthropic" | "builtin";
  note?: string;
}

const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

/** Spread-out shots: the video is split into `count` windows and each reel takes shots from its own window. */
export function builtinPlans(req: PlanRequest): ReelPlan[] {
  const count = req.mode === "edit" ? 1 : Math.max(1, Math.min(req.count, 5));
  const target = Math.max(5, Math.min(req.targetSeconds, MAX_OUTPUT_SECONDS));
  const cuts = [0, ...req.scenes, req.durationSec];
  const plans: ReelPlan[] = [];
  const win = req.durationSec / count;
  for (let r = 0; r < count; r++) {
    const from = req.mode === "edit" ? 0 : r * win;
    const to = req.mode === "edit" ? req.durationSec : (r + 1) * win;
    const clips: EditClip[] = [];
    let used = 0;
    for (let i = 0; i < cuts.length - 1 && used < target; i++) {
      const s = Math.max(cuts[i], from);
      const e = Math.min(cuts[i + 1], to);
      if (e - s < 1.5) continue;
      const len = Math.min(e - s, 8, target - used);
      clips.push({ start: s, end: s + len });
      used += len;
    }
    if (clips.length === 0) {
      const len = Math.min(target, Math.max(MIN_CLIP_SECONDS, to - from));
      clips.push({ start: from, end: from + len });
    }
    plans.push({ title: count > 1 ? `Reel ${r + 1}` : "Edited video", clips, reason: "Picked well-spread shots at scene changes (add ANTHROPIC_API_KEY for Claude to choose by content)." });
  }
  return plans;
}

const SYSTEM =
  "You are the video editor on a small business's social media team. You cut long videos into short, punchy reels and edits. " +
  "You are given preview frames (with timestamps), the scene-cut times and an instruction. Choose the most engaging, self-contained moments; " +
  "open on a strong hook; keep each clip at least 1.5 seconds; never exceed the target length; never invent times outside the video. " +
  "Captions are short on-screen lines (max 12 words, plain text, no emoji, no hashtags) that help a viewer watching without sound.";

const SCHEMA = '{"reels":[{"title":string,"hook":string,"reason":string,"clips":[{"start":number,"end":number,"caption":string}]}]}';

async function askClaude(req: PlanRequest, apiKey: string, call: AgentCall): Promise<{ raw: unknown; tokensIn: number; tokensOut: number; tags: ReturnType<typeof runTags> }> {
  const content: unknown[] = [
    {
      type: "text",
      text:
        `Video: ${req.fileName ?? "upload"} — ${clock(req.durationSec)} long${req.businessName ? `, for ${req.businessName}` : ""}.\n` +
        `Scene cuts (seconds): ${req.scenes.length ? req.scenes.join(", ") : "none detected"}.\n` +
        `Preview frames follow, each labelled with its time.`,
    },
  ];
  for (const f of req.frames) {
    content.push({ type: "text", text: `Frame at ${f.t.toFixed(1)}s (${clock(f.t)}):` });
    content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: f.b64 } });
  }
  content.push({
    type: "text",
    text:
      `Task: ${req.mode === "reels" ? `make ${req.count} different reel${req.count > 1 ? "s" : ""} from this long video` : "make one edited version of this video"}, ` +
      `each about ${req.targetSeconds} seconds long.\nOwner's instruction: ${req.instruction || "Pick the best moments."}\n` +
      `Reply with JSON only, matching: ${SCHEMA}. Times are seconds in the ORIGINAL video.`,
  });
  const res = await modelFetch("content-studio-video-ai", { budgetMs: 90_000 })("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal: AbortSignal.timeout(90_000),
    headers: { "Content-Type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: call.model, max_tokens: call.maxTokens, temperature: 0.5, system: call.system(SYSTEM), messages: [{ role: "user", content }] }),
  });
  if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}`);
  const body = (await res.json()) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
  return {
    raw: extractJson((body.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n")),
    tokensIn: Number(body.usage?.input_tokens) || 0,
    tokensOut: Number(body.usage?.output_tokens) || 0,
    tags: runTags(res),
  };
}

/** Validates what the model returned; anything unusable is dropped. */
export function cleanPlans(raw: unknown, durationSec: number, targetSeconds: number): ReelPlan[] {
  const list = (raw as { reels?: unknown })?.reels;
  if (!Array.isArray(list)) return [];
  const plans: ReelPlan[] = [];
  for (const r of list.slice(0, 5)) {
    const o = r as { title?: unknown; hook?: unknown; reason?: unknown; clips?: unknown };
    try {
      let { clips } = sanitizeSpec({ clips: Array.isArray(o.clips) ? (o.clips as EditClip[]) : [] }, durationSec);
      // Hold the model to the requested length (with a little slack).
      let sum = 0;
      clips = clips.filter((c) => {
        const len = c.end - c.start;
        if (sum >= targetSeconds * 1.25) return false;
        sum += len;
        return true;
      });
      plans.push({
        title: typeof o.title === "string" && o.title.trim() ? o.title.trim().slice(0, 80) : `Reel ${plans.length + 1}`,
        hook: typeof o.hook === "string" ? o.hook.slice(0, 160) : undefined,
        reason: typeof o.reason === "string" ? o.reason.slice(0, 300) : undefined,
        clips,
      });
    } catch {
      /* skip an unusable reel */
    }
  }
  return plans;
}

export async function planEdits(req: PlanRequest): Promise<PlanResult> {
  const key = agentApiKey("content-studio-video-ai");
  if (agentCanCall("content-studio-video-ai")) {
    // Prompt additions, model and limit come from the agent's published config (Admin > AI agents); until then, today's values.
    const call = openAgentCall("content-studio-video-ai", { model: process.env.CS_ANTHROPIC_MODEL || "claude-sonnet-4-5", maxTokens: 3000 }, { task: req.businessName ?? "", action: "draft_video_script" });
    if (call.stopped) return { plans: builtinPlans(req), provider: "builtin", note: "The video planner is paused or has reached its spend cap, so a built-in plan was made instead." };
    const started = Date.now();
    const label = `${req.fileName ?? "upload"} · ${req.mode}`;
    try {
      const got = await askClaude(req, key, call);
      const plans = cleanPlans(got.raw, req.durationSec, req.targetSeconds);
      const usage = { tokensIn: got.tokensIn, tokensOut: got.tokensOut, latencyMs: Date.now() - started };
      if (plans.length > 0) {
        call.log({ input: label, output: plans.map((p) => p.title).join(" | "), ok: true, ...got.tags, fallback: false, outcome: "video plan drafted", ...usage });
        return { plans, provider: "anthropic" };
      }
      call.log({ input: label, output: "No usable plan", ok: false, engine: "fallback", fallback: true, ...usage });
      return { plans: builtinPlans(req), provider: "builtin", note: "Claude's plan could not be used, so a built-in plan was made instead." };
    } catch (e) {
      call.log({ input: label, output: e instanceof Error ? e.message : "error", ok: false, engine: "fallback", fallback: true });
      return { plans: builtinPlans(req), provider: "builtin", note: `Claude could not be reached (${e instanceof Error ? e.message : "error"}) — a built-in plan was made instead.` };
    }
  }
  return { plans: builtinPlans(req), provider: "builtin", note: "Set ANTHROPIC_API_KEY in .env.local so Claude can watch the video and choose the moments." };
}

/** Evenly spaced preview times, nudged toward scene cuts, capped so the request stays small. */
export function frameTimes(durationSec: number, scenes: number[], max = 12): number[] {
  const n = Math.max(3, Math.min(max, Math.ceil(durationSec / 20)));
  const times: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) / n) * durationSec;
    const near = scenes.find((s) => Math.abs(s - t) < durationSec / n / 2);
    times.push(Math.round((near ?? t) * 10) / 10);
  }
  return Array.from(new Set(times)).sort((a, b) => a - b);
}
