// The AI Video Director: the AI employee that helps with AI video creation, editing and quality.
//  - improve: turns a rough idea into a strong prompt for the image or video model (subject, action, camera, light, look).
//  - review: checks the scenes of a Long video before any credit is spent: too vague, too much action for one clip, text or brand marks the model cannot draw,
//    repeated scenes. It suggests a better prompt for each scene it flags. The scenes are read from the store here, never trusted from the browser.
// With the employee's Claude key it asks Claude; without one (or when it is paused or over its spend cap) built-in rules do the same job, so the buttons always work.
// It only writes suggestions. A person decides whether to use them, and nothing is generated or charged here.

import { openAgentCall } from "@/lib/agents/use";
import { modelFetch, runTags } from "@/lib/agents/provider";
import { agentApiKey, agentCanCall } from "@/lib/agents/keys";
import { extractJson } from "@/lib/content-studio/llm";

export const DIRECTOR = "ai-video-director";
export const MAX_REVIEW_SCENES = 80;

export interface Improved { prompt: string; notes: string[]; planner: "claude" | "builtin"; note?: string }
export interface Issue { sceneId: string; severity: "fix" | "tip"; problem: string; better: string }
export interface Review { score: number; issues: Issue[]; planner: "claude" | "builtin"; note?: string }

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const words = (t: string) => t.toLowerCase().match(/[a-z0-9']+/g) ?? [];
const CAMERA = /\b(push-?in|pull-?back|dolly|pan|tilt|tracking|handheld|close-?up|wide shot|aerial|drone|overhead|zoom|crane|orbit|static shot|slow motion|time-?lapse|medium shot)\b/i;
const LIGHT = /\b(light|lighting|sunlight|golden hour|daylight|neon|backlit|soft glow|shadows?|candlelight|studio lit|overcast|dusk|dawn)\b/i;
const MOTION = /\b(walks?|runs?|pours?|pouring|turns?|opens?|closes?|steam|rises?|moves?|moving|flows?|spins?|drifts?|waves?|smiles?|kneading|slices?|lifts?|swirls?|falls?|glides?|rolls?|stirs?|sways?)\b/i;
// What video models cannot draw well, and what puts a business at risk: legible text, logos, real people, and other people's brands.
const TEXT = /\b(with the (words|text|logo)|logo|caption saying|sign (that )?(says|reading)|written on|subtitle|watermark|headline reading)\b/i;
const BRANDS = /\b(disney|marvel|pixar|nike|adidas|apple logo|coca-?cola|pepsi|starbucks|mcdonald'?s|netflix|nintendo|pokemon|taylor swift|elon musk|trump|biden|messi|ronaldo)\b/i;
const STYLE_OF = /\bin the style of\b/i;

/** Rewrites a rough prompt without a model: adds the parts a video or image model needs and leaves the person's own words in front. */
export function builtinImprove(prompt: string, kind: "image" | "video"): Improved {
  const base = clean(prompt, 1400).replace(/[.\s]+$/, "");
  const add: string[] = [];
  const notes: string[] = [];
  if (kind === "video" && !CAMERA.test(base)) { add.push("slow steady push-in"); notes.push("Added a camera move."); }
  if (kind === "video" && !MOTION.test(base)) { add.push("gentle natural movement in the scene"); notes.push("Added movement, so the clip is not a still picture."); }
  if (!LIGHT.test(base)) { add.push("soft natural lighting"); notes.push("Added lighting."); }
  add.push("realistic, sharp focus, high detail");
  add.push("no text, no logos, no watermark");
  notes.push("Asked for no text or logos, which models draw badly.");
  return { prompt: clean(`${base}. ${add.join(", ")}.`, 2000), notes, planner: "builtin" };
}

function overlap(a: string, b: string): number {
  const x = new Set(words(a)), y = new Set(words(b));
  if (!x.size || !y.size) return 0;
  let n = 0; for (const w of x) if (y.has(w)) n++;
  return n / Math.min(x.size, y.size);
}

/** The built-in quality check. Scores start at 100 and lose points for each problem found. */
export function builtinReview(scenes: { id: string; prompt: string }[]): Review {
  const issues: Issue[] = [];
  const fixed = (s: { id: string; prompt: string }) => builtinImprove(s.prompt, "video").prompt;
  scenes.forEach((s, i) => {
    const p = s.prompt;
    const n = words(p).length;
    if (n < 8) issues.push({ sceneId: s.id, severity: "fix", problem: "Too short. The model has to guess the subject, the action and the look.", better: fixed(s) });
    else if (!CAMERA.test(p) && !MOTION.test(p)) issues.push({ sceneId: s.id, severity: "fix", problem: "Nothing moves and no camera move is named, so the clip may look like a still picture.", better: fixed(s) });
    else if (!CAMERA.test(p)) issues.push({ sceneId: s.id, severity: "tip", problem: "No camera move is named. A slow push-in or pan usually looks best.", better: fixed(s) });
    if (TEXT.test(p)) issues.push({ sceneId: s.id, severity: "fix", problem: "Asks for words or a logo on screen. Video models cannot spell, so the text will come out garbled. Add real text when you edit.", better: clean(p.replace(TEXT, "a plain, blank surface"), 600) });
    if (BRANDS.test(p) || STYLE_OF.test(p)) issues.push({ sceneId: s.id, severity: "fix", problem: "Names a real person, a trademark or an artist's style. Models may refuse it, and publishing it can be a legal risk.", better: clean(p.replace(BRANDS, "a generic").replace(STYLE_OF, "with a"), 600) });
    if ((p.match(/\b(then|after that|next|and then)\b/gi) ?? []).length >= 2) issues.push({ sceneId: s.id, severity: "fix", problem: "Too many steps for one short clip. Keep to one action per scene.", better: clean(p.split(/\b(?:then|after that|next|and then)\b/i)[0], 600) });
    for (let j = 0; j < i; j++) if (overlap(p, scenes[j].prompt) > 0.85 && n >= 6) { issues.push({ sceneId: s.id, severity: "tip", problem: `Almost the same as scene ${j + 1}. Show a different shot so the video does not repeat.`, better: p }); break; }
  });
  const penalty = issues.reduce((a, x) => a + (x.severity === "fix" ? 12 : 4), 0);
  return { score: Math.max(0, Math.min(100, 100 - Math.round(penalty / Math.max(1, scenes.length) * 4))), issues: issues.slice(0, 200), planner: "builtin" };
}

const SYSTEM =
  "You are the AI Video Director on a small business's team. You help people get a good result from AI image and video models and you protect quality. " +
  "A good video prompt names one subject, one action, a camera move, the light and the look, in one or two plain sentences. " +
  "Models cannot draw readable text, logos or real people, and a clip is only a few seconds long, so keep to one action. " +
  "Never invent claims, prices, awards or results the business did not give you. Keep the person's own subject and meaning. Reply with JSON only.";

async function ask(user: string, input: string, action: string, maxTokens: number): Promise<{ raw: unknown } | { note: string }> {
  if (!agentCanCall(DIRECTOR)) return { note: "" };
  const call = openAgentCall(DIRECTOR, { model: process.env.CS_ANTHROPIC_MODEL || "claude-sonnet-5-5", maxTokens }, { task: input.slice(0, 80), action });
  if (call.stopped) return { note: "The AI Video Director is paused or has reached its spend cap, so the built-in checks were used instead." };
  const started = Date.now();
  try {
    const res = await modelFetch(DIRECTOR, { budgetMs: 90_000 })("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: AbortSignal.timeout(90_000),
      headers: { "Content-Type": "application/json", "x-api-key": agentApiKey(DIRECTOR), "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: call.model, max_tokens: call.maxTokens, temperature: 0.5, system: call.system(SYSTEM), messages: [{ role: "user", content: user }] }),
    });
    if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}`);
    const body = (await res.json()) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    const raw = extractJson((body.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n"));
    const usage = { tokensIn: Number(body.usage?.input_tokens) || 0, tokensOut: Number(body.usage?.output_tokens) || 0, latencyMs: Date.now() - started };
    if (raw) { call.log({ input: input.slice(0, 80), output: action, ok: true, ...runTags(res), fallback: false, outcome: action, ...usage }); return { raw }; }
    call.log({ input: input.slice(0, 80), output: "No usable answer", ok: false, engine: "fallback", fallback: true, ...usage });
    return { note: "Claude's answer could not be used, so the built-in checks were used instead." };
  } catch (e) {
    call.log({ input: input.slice(0, 80), output: e instanceof Error ? e.message : "error", ok: false, engine: "fallback", fallback: true });
    return { note: "Claude could not be reached, so the built-in checks were used instead." };
  }
}

export async function improvePrompt(promptIn: unknown, kindIn: unknown, businessName?: string): Promise<{ ok: true; result: Improved } | { ok: false; error: string }> {
  const prompt = clean(promptIn, 2000);
  const kind = kindIn === "video" ? "video" : kindIn === "image" ? "image" : null;
  if (!kind) return { ok: false, error: "Choose image or video." };
  if (prompt.length < 3) return { ok: false, error: "Write a few words about what you want first." };
  const a = await ask(
    `Improve this ${kind} prompt${businessName ? ` for ${businessName}` : ""}: ${prompt}\n\nReply with JSON only: {"prompt": string (the improved prompt, at most 600 characters), "notes": [string, ...] (up to 4 short notes on what you changed and why)}`,
    prompt, "improve_prompt", 1200,
  );
  const fallback = builtinImprove(prompt, kind);
  if ("raw" in a) {
    const o = a.raw as { prompt?: unknown; notes?: unknown };
    const better = clean(o?.prompt, 2000);
    if (better.length >= 10) return { ok: true, result: { prompt: better, notes: (Array.isArray(o.notes) ? o.notes : []).map((n) => clean(n, 160)).filter(Boolean).slice(0, 4), planner: "claude" } };
    return { ok: true, result: { ...fallback, note: "Claude's answer could not be used, so the built-in checks were used instead." } };
  }
  return { ok: true, result: a.note ? { ...fallback, note: a.note } : fallback };
}

/** Checks the scenes of one Long video. `scenes` come from the store. The built-in findings are always included; Claude's are added when it is available. */
export async function reviewScenes(scenes: { id: string; prompt: string }[], style: string, businessName?: string): Promise<Review> {
  const list = scenes.slice(0, MAX_REVIEW_SCENES);
  const base = builtinReview(list);
  const a = await ask(
    `Review the scenes of one video${businessName ? ` for ${businessName}` : ""}. Shared style: ${clean(style, 300) || "none given"}.\n${list.map((s, i) => `${i + 1}. [${s.id}] ${s.prompt}`).join("\n")}\n\nFlag only real problems: vague scenes, more than one action in a clip, scenes that clash with the shared style or break continuity, text or brand marks, repeated shots.\nReply with JSON only: {"issues": [{"sceneId": string, "severity": "fix" | "tip", "problem": string (one sentence), "better": string (the improved prompt)}]}`,
    list.map((s) => s.prompt).join(" | "), "review_scenes", 3000,
  );
  if (!("raw" in a)) return a.note ? { ...base, note: a.note } : base;
  const ids = new Set(list.map((s) => s.id));
  const extra = ((a.raw as { issues?: unknown })?.issues ?? []) as unknown[];
  const seen = new Set(base.issues.map((x) => `${x.sceneId}|${x.problem}`));
  const more: Issue[] = [];
  for (const raw of Array.isArray(extra) ? extra : []) {
    const o = raw as { sceneId?: unknown; severity?: unknown; problem?: unknown; better?: unknown };
    const sceneId = clean(o?.sceneId, 80);
    const problem = clean(o?.problem, 240);
    const better = clean(o?.better, 600);
    if (!ids.has(sceneId) || !problem || better.length < 10 || seen.has(`${sceneId}|${problem}`)) continue;
    more.push({ sceneId, severity: o.severity === "tip" ? "tip" : "fix", problem, better });
  }
  const issues = [...base.issues, ...more].slice(0, 200);
  const penalty = issues.reduce((x, i) => x + (i.severity === "fix" ? 12 : 4), 0);
  return { score: Math.max(0, Math.min(100, 100 - Math.round(penalty / Math.max(1, list.length) * 4))), issues, planner: "claude" };
}
