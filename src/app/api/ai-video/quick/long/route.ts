// POST {idea, totalSeconds, aspect?, model?, title?}: plans the scenes of a long video (up to 10 minutes). Nothing is charged until it is started.
// POST {mode: "ugc", brief, options, script, characterId, productRefs?}: a UGC ad (creator talks, b-roll, captions, end card); started at once, the balance is checked first.
// POST {mode: "character", characterId, script, seconds?: 6|8|10|12}: a Character ID says the script, one line per clip, all from one talking-head picture; started at once.
// POST {mode: "images", images: [{ref, prompt?}], prompt?, seconds, model?, join?, aspect?}: Image to video. One clip per picture, started at once (the balance is checked first).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { createUgc } from "@/lib/ai-video/ugc/run";
import { createFromImages, createFromScript, createLong, startLong } from "@/lib/ai-video/quick/long-run";
import { publicLong } from "@/lib/ai-video/quick/long-store";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const body = (r.body ?? {}) as { mode?: unknown };
  if (body.mode === "images") {
    const ws = currentWorkspace();
    const made = createFromImages(ws, r.body as Parameters<typeof createFromImages>[1]);
    if (!made.ok) return failure({ error: made.error, code: made.code, status: made.status });
    const started = startLong(ws, made.project.id); // a draft that cannot be paid for is left as a draft the person can remove
    if (!started.ok) return failure({ error: started.error, code: started.code, status: started.status });
    return done({ project: publicLong(started.project) }, { status: 201 });
  }
  if (body.mode === "ugc") {
    const ws = currentWorkspace();
    const made = createUgc(ws, r.body as Parameters<typeof createUgc>[1]);
    if (!made.ok) return failure({ error: made.error, code: made.code, status: made.status });
    const started = startLong(ws, made.project.id); // a draft that cannot be paid for is left as a draft the person can remove
    if (!started.ok) return failure({ error: started.error, code: started.code, status: started.status });
    return done({ project: publicLong(started.project) }, { status: 201 });
  }
  if (body.mode === "character") {
    const ws = currentWorkspace();
    const made = createFromScript(ws, r.body as Parameters<typeof createFromScript>[1]);
    if (!made.ok) return failure({ error: made.error, code: made.code, status: made.status });
    const started = startLong(ws, made.project.id);
    if (!started.ok) return failure({ error: started.error, code: started.code, status: started.status });
    return done({ project: publicLong(started.project) }, { status: 201 });
  }
  const out = await createLong(currentWorkspace(), r.body);
  if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
  return done({ project: publicLong(out.project) }, { status: 201 });
}, ["admin", "reseller"]);
