// POST /api/vsl/presenter — makes (or finds) the ready-made presenter for the video: an original AI Meeting persona with a calm, clear ready-made voice.

import { connection } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ensurePresenter } from "@/lib/vsl/presenter";
import { ownerRoute } from "@/lib/workspace-guard";

export const POST = ownerRoute(async () => {
  await connection();
  const r = await ensurePresenter();
  if (!r.ok) return failure({ error: r.error, code: "presenter", status: 400 });
  return done({ presenter: { id: r.persona.id, name: r.persona.name, voice: r.voice, created: r.created } });
}, ["admin", "reseller"]);
