import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { recordAudit } from "@/lib/admin/audit";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { clearDemoVideo, getDemoVideo, setDemoVideo } from "@/lib/platform-demo/store";

// The Platform Demo video every reseller sees on their Dashboard (Control Center → Platform Demo).
export const GET = adminRoute(async () => {
  await connection();
  return done({ video: getDemoVideo() });
});

// {action: "set", url, name?, sizeBytes?} (url is a file already uploaded through /api/upload) | {action: "remove"}
export const POST = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const action = str(r.body.action);
  const audit = (a: string, details?: Record<string, unknown>) => recordAudit({ actorId: actor.id, actorEmail: actor.email, action: a, targetType: "platform-demo", targetId: "dashboard", reason: a, details });
  if (action === "set") {
    const video = setDemoVideo({ url: r.body.url, name: r.body.name, sizeBytes: r.body.sizeBytes }, actor.email);
    if (!video) return failure({ error: "Upload a video file first (MP4, WebM or MOV).", code: "invalid", status: 400 });
    audit("platform-demo.set", { url: video.url, name: video.name });
    return done({ video });
  }
  if (action === "remove") { clearDemoVideo(); audit("platform-demo.remove"); return done({ video: null }); }
  return failure({ error: "Unknown action.", code: "invalid", status: 400 });
});
