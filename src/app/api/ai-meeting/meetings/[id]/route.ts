// One meeting. GET refreshes it from the meeting service (state, transcript, summary). POST { action }:
// start | stop | pause | resume | autoreply { on } | say { text } | approve / deny { approvalId }
// | share (ask to show the deck; an approval waits unless it was approved in advance) | unshare | slide { to: number | "next" | "prev", narrate } | narrate.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { attachShow, setDemoBrowser, decideApproval, extendMeeting, getMeeting, narrateSlide, pauseDemo, roomLink, startDemo, stopDemo, pauseMeeting, refreshMeeting, requestShare, sayInMeeting, setAutoReply, setSlide, startMeeting, stopMeeting, stopShare } from "@/lib/ai-meeting/store";

type Ctx = { params: Promise<{ id: string }> };
const slideTarget = (b: Record<string, unknown>): number | "next" | "prev" => (b.to === "next" || b.to === "prev" ? b.to : typeof b.to === "number" && Number.isFinite(b.to) ? b.to : 0);

export const GET = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  if (!getMeeting(id)) return failure({ error: "Meeting not found.", code: "not_found", status: 404 });
  return done({ meeting: await refreshMeeting(id) });
});

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  const j = await readJson(request);
  if ("blocked" in j) return j.blocked;
  const action = str(j.body.action);
  if (action === "roomlink") {
    // The invite address of a Cluvex meeting room (signed, valid for 12 hours). Open the page again for a fresh one.
    // `local`: a rehearsal opened in this same browser uses this page's own address, not the public tunnel (which may be gone).
    const local = j.body.local === true;
    const link = roomLink(id, new URL(request.url).origin, local ? { ...process.env, MEETING_WEBHOOK_BASE_URL: "", APP_BASE_URL: "", PUBLIC_BASE_URL: "", CS_PUBLIC_BASE_URL: "" } : process.env);
    return link ? done({ link }) : failure({ error: "This meeting is not a Cluvex room.", code: "invalid", status: 400 });
  }
  const r =
    action === "start" ? await startMeeting(id)
    : action === "stop" ? await stopMeeting(id)
    : action === "pause" ? pauseMeeting(id, true)
    : action === "resume" ? pauseMeeting(id, false)
    : action === "autoreply" ? setAutoReply(id, j.body.on === true)
    : action === "say" ? await sayInMeeting(id, str(j.body.text))
    : action === "approve" || action === "deny" ? await decideApproval(id, str(j.body.approvalId), action === "approve")
    : action === "share" ? await requestShare(id)
    : action === "unshare" ? await stopShare(id)
    : action === "slide" ? await setSlide(id, slideTarget(j.body), j.body.narrate !== false)
    : action === "narrate" ? await narrateSlide(id)
    : action === "demo-start" ? await startDemo(id)
    : action === "demo-pause" ? pauseDemo(id, true)
    : action === "demo-resume" ? pauseDemo(id, false)
    : action === "demo-stop" ? await stopDemo(id)
    : action === "attach" ? attachShow(id, j.body)
    : action === "demo-browser" ? setDemoBrowser(id, j.body.browser)
    : action === "extend" ? extendMeeting(id, Number(j.body.minutes))
    : null;
  if (!r) return failure({ error: "Unknown action.", code: "invalid", status: 400 });
  return r.ok ? done({ meeting: r.value }) : failure({ error: r.error, code: "invalid", status: r.status ?? 400 });
});
