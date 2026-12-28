// Voiced talking clips: the second half. When the speech task of a "voiced" job is done, its audio is saved to Kie (their audio field wants a Kie upload address),
// and the lip-sync task is created from the character's picture and that audio. The job keeps its one charge; a failure anywhere refunds it.

import { kieCreate, kieDownload, kieUpload, lastKieError } from "@/lib/ai-images/kie";
import { KIE_AVATAR_MODEL, kieAvatarInput } from "@/lib/ai-images/kie-models";
import type { WorkspaceId } from "@/lib/workspace";
import type { QuickJob } from "../quick/jobs";
import { kieUrlForUpload } from "./reference";

export type Chained = { ok: true; taskId: string } | { ok: false; error: string };

export async function continueVoiced(ws: WorkspaceId, job: QuickJob, speechUrl: string, key: string, fetcher: typeof fetch = fetch): Promise<Chained> {
  const audio = await kieDownload(speechUrl, "audio", fetcher);
  if (!audio) return { ok: false, error: lastKieError() || "The spoken line could not be downloaded." };
  const audioUrl = await kieUpload(audio.bytes, audio.mime.startsWith("audio/") ? audio.mime : "audio/mpeg", "line.mp3", key, fetcher);
  if (!audioUrl) return { ok: false, error: lastKieError() || "The spoken line could not be copied to the video service." };
  const pic = job.voicePic ? await kieUrlForUpload(ws, job.voicePic, key, fetcher) : null;
  if (!pic) return { ok: false, error: "The picture for the clip is missing." };
  const taskId = await kieCreate(key, KIE_AVATAR_MODEL, kieAvatarInput(pic, audioUrl, ""), fetcher);
  return taskId ? { ok: true, taskId } : { ok: false, error: lastKieError() || "The video service did not accept the clip." };
}
