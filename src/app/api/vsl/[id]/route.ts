// One video sales letter. GET: the whole project (icp, script and video). DELETE: removes it.
// POST {action: "rewrite"}: writes the script again. POST {action: "video", personaId}: makes the video with that AI Meeting persona as presenter (credits are held first).
// POST {action: "send", email, phone, consent}: sends the video link and the audit link by email and/or WhatsApp (the reseller confirms the person agreed).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { deleteProject, getProject, patchProject, writeScript } from "@/lib/vsl/store";
import { runVideo, startVideo } from "@/lib/vsl/video";
import { sendVsl } from "@/lib/vsl/deliver";
import { getAudit } from "@/lib/ai-audit/store";
import { currentWorkspace, runInWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const missing = () => failure({ error: "Video sales letter not found.", code: "missing", status: 404 });

export const GET = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const p = getProject((await ctx.params).id);
  if (!p) return missing();
  // What the send form starts with: the email and phone the audit already holds for the business.
  const a = getAudit(p.auditId);
  return done({ project: p, contact: { email: a?.business.email ?? "", phone: a?.business.phone ?? "" } });
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const action = str(r.body.action);
  const id = (await ctx.params).id;
  if (action === "video") {
    const ws = currentWorkspace();
    const started = startVideo(ws, id, r.body.personaId);
    if (!started.ok) return failure({ error: started.error, code: started.code, status: started.status });
    void runInWorkspace(ws, () => runVideo(ws, id, started.presenter)).catch(() => undefined);
    return done({ project: { id, status: started.project.status, video: started.project.video } }, { status: 202 });
  }
  if (action === "send") {
    const sent = await sendVsl(id, r.body);
    if (!sent.ok) return failure({ error: sent.error, code: sent.code, status: sent.status });
    return done({ project: sent.project, sentEmail: sent.sentEmail, sentWhatsapp: sent.sentWhatsapp });
  }
  if (action !== "rewrite") return failure({ error: "Unknown action.", code: "action", status: 400 });
  const p = getProject(id);
  if (!p) return missing();
  if (p.status === "drafting") return failure({ error: "The script is already being written.", code: "state", status: 409 });
  if (p.video?.status === "rendering") return failure({ error: "The video is being made. Wait for it to finish.", code: "state", status: 409 });
  patchProject(id, { status: "drafting", error: undefined });
  void runInWorkspace(currentWorkspace(), () => writeScript(id)).catch(() => undefined);
  return done({ project: { id, status: "drafting" } }, { status: 202 });
}, ["admin", "reseller"]);

export const DELETE = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  return deleteProject((await ctx.params).id) ? done({}) : missing();
}, ["admin", "reseller"]);
