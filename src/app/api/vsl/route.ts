// Video Sales Letter API.
// GET: the signed-in owner's video sales letters (summaries) and the ready audits one can be made from.
// POST {auditId}: starts a project for that audit; its script is written in the background (poll GET /api/vsl/<id>).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { listAudits } from "@/lib/ai-audit/store";
import { createProject, listProjects, writeScript } from "@/lib/vsl/store";
import { listPersonas } from "@/lib/ai-meeting/store";
import { voiceIdOf } from "@/lib/vsl/voice";
import { creditsFor } from "@/lib/credits/meter";
import { VIDEO_ACTION } from "@/lib/vsl/video";
import { getSettings } from "@/lib/vsl/auto";
import { currentWorkspace, runInWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

// Writing a script may call a paid model, so cap how fast it can be started.
const recent: number[] = [];
const MAX_PER_MINUTE = 6;

export const GET = ownerRoute(async () => {
  await connection();
  const projects = listProjects().map((p) => ({
    id: p.id, auditId: p.auditId, businessName: p.businessName, status: p.status, error: p.error ?? null, createdAt: p.createdAt, updatedAt: p.updatedAt,
    segments: p.script?.segments.length ?? 0, seconds: p.script?.totalSeconds ?? 0, videoStatus: p.video?.status ?? null,
  }));
  // The AI Meeting personas that can present a video: active, with a voice a video can use.
  const presenters = listPersonas().map((x) => ({ id: x.id, name: x.name, ready: x.status === "active" && !!voiceIdOf(x), why: x.status !== "active" ? "Finish its set-up in AI Meeting" : !voiceIdOf(x) ? "Needs a cloned or library voice" : "" }));
  const credit = creditsFor(currentWorkspace(), VIDEO_ACTION);
  const audits = listAudits().filter((a) => a.status !== "analysing" && a.status !== "failed").map((a) => ({ id: a.id, name: a.business.name, city: a.business.city ?? "", score: a.scores.overall, createdAt: a.createdAt }));
  return done({ projects, audits, presenters, credits: credit.credits, perMinute: credit.price, settings: getSettings() });
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) return failure({ error: "Too many at once. Wait a minute and try again.", code: "throttled", status: 429 });
  // "Open the video sales letter of this audit": from the audit page, an existing one is reused instead of starting another.
  if (r.body.reuse === true) {
    const have = listProjects().filter((p) => p.auditId === r.body.auditId).sort((a, b) => b.createdAt - a.createdAt)[0];
    if (have) return done({ project: { id: have.id, status: have.status } });
  }
  const made = createProject(r.body.auditId);
  if (!made.ok) return failure({ error: made.error, code: made.status === 404 ? "missing" : made.status === 409 ? "state" : "invalid", status: made.status });
  recent.push(now);
  const ws = currentWorkspace();
  void runInWorkspace(ws, () => writeScript(made.project.id)).catch(() => undefined);
  return done({ project: { id: made.project.id, status: made.project.status } }, { status: 202 });
}, ["admin", "reseller"]);
