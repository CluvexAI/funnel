// AI Meeting: is the meeting service (Meeting BaaS, or Recall) set up? Never returns the key.
import { connection } from "next/server";
import { done } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { creditStatus } from "@/lib/ai-meeting/billing";
import { cloneConfigured } from "@/lib/ai-meeting/voice-clone";
import { ombStatus } from "@/lib/ai-meeting/demo-runner-omb";
import { botConfigured, checkBot, liveReplyStatus, providerName } from "@/lib/ai-meeting/meeting-bot";

export const GET = ownerRoute(async () => {
  await connection();
  const extra = { ...creditStatus(), liveReplies: liveReplyStatus().on, liveReason: liveReplyStatus().reason, provider: providerName(), voiceCloning: cloneConfigured(), openMausBot: await ombStatus() };
  if (!botConfigured()) return done({ connected: false, message: "The meeting service is not set up yet.", ...extra });
  const r = await checkBot();
  return done({ connected: r.ok, message: r.message, ...extra });
});
