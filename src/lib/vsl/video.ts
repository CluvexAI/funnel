// VSL, Agent 2 (video producer): makes the long video from a finished script, in the background.
//   1. Checks the presenter, the public audit report and the credits, and holds the credits (given back if the video fails).
//   2. Takes pictures of the real report at each problem, and draws the service cards.
//   3. Says every scene in the presenter's voice.
//   4. Puts the scenes together with ffmpeg, adds the end card, saves the MP4 and its captions file.
// Everything outside the project (voice, browser, ffmpeg, storage) is passed in as `deps`, so the flow is tested without any of them.

import { getAudit } from "@/lib/ai-audit/store";
import { gateAction, recordAgentRun } from "@/lib/agents/runtime";
import { creditsFor } from "@/lib/credits/meter";
import { charge, priceOf, refund } from "@/lib/credits/store";
import { startingCreditsOf } from "@/lib/credits/meter";
import { recordUploadOwner } from "@/lib/uploads/owners";
import { newStoredName } from "@/lib/uploads/rules";
import { saveUploadBytes } from "@/lib/uploads/storage";
import type { WorkspaceId } from "@/lib/workspace";
import { presenterPng, serviceCardPng } from "./cards";
import { reportUrl, renderOrigin, shooterFor, type Shooter } from "./capture";
import { composeVideo, type Composed, type ComposeJob, type Progress } from "./compose";
import { getOffer, listOffers } from "./offers";
import { anchorsNeeded, chargedMinutes, pickShot, planScenes } from "./scenes";
import { getProject, patchProject, videoKey, type VslProject, type VslVideo } from "./store";
import { isStudioVoice } from "@/lib/ai-meeting/voice-clone";
import { loadPresenter, speakWithEleven, splitForSpeech, type Presenter, type Speak } from "./voice";

export const BRAND_COLOR = "#6366F1";
export const VIDEO_ACTION = "vsl-video-minute";
export const AGENT = "vsl-video";

export interface Deps {
  speak: Speak;
  shooter: (url: string) => Shooter;
  compose: (job: ComposeJob, onProgress?: Progress) => Promise<Composed>;
  /** Saves bytes and returns the address people use to get them. */
  save: (bytes: Buffer, ext: "mp4" | "srt", mime: string, ws: WorkspaceId) => Promise<string>;
  presenter: (personaId: unknown) => ReturnType<typeof loadPresenter>;
  origin: () => string;
}

export const realDeps: Deps = {
  speak: speakWithEleven,
  shooter: shooterFor,
  compose: composeVideo,
  async save(bytes, ext, mime, ws) {
    const name = newStoredName(ext);
    await saveUploadBytes(name, bytes, mime);
    recordUploadOwner(name, ws);
    return `/api/uploads/${name}`;
  },
  presenter: loadPresenter,
  origin: renderOrigin,
};

export type Started = { ok: true; project: VslProject; presenter: Presenter } | { ok: false; status: 400 | 402 | 404 | 409 | 503; code: string; error: string };

/** Checks everything and holds the credits. The caller then runs `runVideo` in the background. Nothing is charged when this refuses. */
export function startVideo(ws: WorkspaceId, id: string, personaId: unknown, deps: Pick<Deps, "presenter"> = realDeps): Started {
  const p = getProject(id);
  if (!p) return { ok: false, status: 404, code: "missing", error: "Video sales letter not found." };
  if (!p.script || p.status !== "scripted") return { ok: false, status: 409, code: "state", error: "Write the script first." };
  if (!p.script.segments.length) return { ok: false, status: 409, code: "state", error: "The audit has no problems to show, so there is nothing to make a video of." };
  if (p.video?.status === "rendering") return { ok: false, status: 409, code: "state", error: "The video is already being made." };
  const audit = getAudit(p.auditId);
  if (!audit || !audit.slug) return { ok: false, status: 409, code: "state", error: "The audit has no public link, so the video cannot show it. Open the audit and share it first." };
  // The admin can pause this agent or put its action behind approval (Configuration Center); nothing is charged or started when it is held.
  const gate = gateAction(AGENT, "make_video", { detail: `Video for ${p.businessName}` });
  if (!gate.allowed) return { ok: false, status: 409, code: "gated", error: gate.outcome === "queued" ? "Making videos needs your admin's approval. It has been queued for them." : `Making videos is switched off by your admin. ${gate.reason}` };
  const who = deps.presenter(personaId);
  if (!who.ok) return { ok: false, status: 400, code: "invalid", error: who.error };

  const minutes = chargedMinutes(p.script.totalSeconds);
  const credits = minutes * priceOf(VIDEO_ACTION);
  const runNo = (p.video?.runNo ?? 0) + 1;
  if (ws) {
    const paid = charge(ws, VIDEO_ACTION, videoKey(id, runNo), { credits, startingCredits: startingCreditsOf(ws), reason: `Video Sales Letter, ${minutes} min` });
    if (!paid.ok) {
      const have = creditsFor(ws, VIDEO_ACTION).credits;
      return { ok: false, status: 402, code: "credits", error: `Not enough Build Credits (${have ?? 0} left, ${credits} needed for about ${minutes} minute${minutes === 1 ? "" : "s"} of video). Ask your admin to top up.` };
    }
  }
  const video: VslVideo = { status: "rendering", runNo, personaId: who.presenter.personaId, presenterName: who.presenter.name, percent: 2, stage: "Starting", credits: ws ? credits : 0, startedAt: Date.now() };
  const saved = patchProject(id, { video });
  return saved ? { ok: true, project: saved, presenter: who.presenter } : { ok: false, status: 404, code: "missing", error: "Video sales letter not found." };
}

const setStage = (id: string, percent: number, stage: string): void => {
  const p = getProject(id);
  if (p?.video?.status === "rendering") patchProject(id, { video: { ...p.video, percent: Math.round(percent), stage } });
};

/** Makes the video. Never throws: a failure is kept on the project and the credits are given back. */
export async function runVideo(ws: WorkspaceId, id: string, presenter: Presenter, deps: Deps = realDeps): Promise<VslProject | undefined> {
  const p0 = getProject(id);
  const runNo = p0?.video?.runNo ?? 0;
  const startedAt = Date.now();
  try {
    if (!p0?.script) throw new Error("The script is gone.");
    const audit = getAudit(p0.auditId);
    if (!audit?.slug) throw new Error("The audit has no public link.");
    const offers = listOffers();
    const scenes = planScenes(p0.script, offers);
    if (!scenes.length) throw new Error("There is nothing to say.");

    setStage(id, 5, "Taking pictures of the audit report");
    const shots = await deps.shooter(reportUrl(deps.origin(), audit.slug))(anchorsNeeded(scenes));
    if (!shots.size) throw new Error("No picture of the report could be taken.");

    const pictures: Buffer[] = [];
    for (const s of scenes) {
      if (s.visual.kind === "service") {
        const o = getOffer(s.visual.offerId);
        const shot = pickShot(shots, s.visual.fallback);
        if (o) { pictures.push(await serviceCardPng({ name: o.name, promise: o.promise, howItWorks: o.howItWorks, benefits: o.benefits.map((b) => b.text), price: o.price })); continue; }
        if (!shot) throw new Error("A picture of the report is missing.");
        pictures.push(shot);
      } else {
        const shot = pickShot(shots, s.visual.anchor);
        if (!shot) throw new Error("A picture of the report is missing.");
        pictures.push(shot);
      }
    }

    const audio: Buffer[][] = [];
    for (let i = 0; i < scenes.length; i++) {
      setStage(id, 10 + (i / scenes.length) * 40, `The presenter is speaking (${i + 1} of ${scenes.length})`);
      const pieces: Buffer[] = [];
      for (const piece of splitForSpeech(scenes[i].text, isStudioVoice(presenter.voiceId) ? 400 : 900)) pieces.push(await deps.speak(presenter.voiceId, piece));
      audio.push(pieces);
    }

    const bubble = await presenterPng(presenter.name, presenter.photo);
    const out = await deps.compose(
      { scenes: scenes.map((s, i) => ({ id: s.id, text: s.text, picture: pictures[i], audio: audio[i] })), presenterPng: bubble, ctaText: p0.script.cta.text || "Get started", brandColor: BRAND_COLOR },
      (done, total) => setStage(id, 50 + (done / total) * 45, `Putting the video together (${Math.min(done, total)} of ${total})`),
    );

    setStage(id, 96, "Saving");
    const url = await deps.save(out.bytes, "mp4", "video/mp4", ws);
    const srtUrl = out.srt.trim() ? await deps.save(Buffer.from(out.srt, "utf8"), "srt", "application/x-subrip", ws) : undefined;
    const cur = getProject(id)?.video;
    recordAgentRun(AGENT, { input: `Video for ${p0.businessName}`, output: `${scenes.length} scenes, ${out.durationSec}s`, ok: true, engine: "rules", latencyMs: Date.now() - startedAt, outcome: "video made", tierOutcome: "automated" });
    return patchProject(id, { video: { ...(cur ?? p0.video!), status: "done", percent: 100, stage: "Ready", url, ...(srtUrl ? { srtUrl } : {}), durationSec: out.durationSec, error: undefined, finishedAt: Date.now() } });
  } catch (e) {
    if (ws) refund(ws, videoKey(id, runNo));
    recordAgentRun(AGENT, { input: `Video for ${p0?.businessName ?? id}`, output: (e instanceof Error ? e.message : "failed").slice(0, 300), ok: false, engine: "rules", latencyMs: Date.now() - startedAt, outcome: "video failed" });
    const cur = getProject(id)?.video ?? p0?.video;
    const error = (e instanceof Error ? e.message : "The video could not be made.").slice(0, 300);
    return cur ? patchProject(id, { video: { ...cur, status: "failed", stage: "Failed", error: `${error} Your credits were given back.`.slice(0, 340), finishedAt: Date.now() } }) : undefined;
  }
}
