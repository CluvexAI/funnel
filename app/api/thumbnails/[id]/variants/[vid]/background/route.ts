// POST /api/thumbnails/[id]/variants/[vid]/background {prompt}: makes one AI background picture (gpt-image-1) from a short scene description and returns its URL.
// The editor puts it behind the variant. Costs 1 `thumbnail-ai` credit, returned if the picture can't be made. The AI never draws text: we add all the words.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";
import { aiImagesAvailable } from "@/lib/thumbnails/generate";
import { aiBackground } from "@/lib/thumbnails/render";
import { getProject } from "@/lib/thumbnails/store";
import { cleanText } from "@/lib/thumbnails/validate";

type Ctx = { params: Promise<{ id: string; vid: string }> };
export const maxDuration = 90;

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { id, vid } = await params;
  const p = getProject(id);
  const variant = p?.variants.find((v) => v.id === vid);
  if (!p || !variant) return failure({ error: "That thumbnail was not found.", code: "not_found", status: 404 });
  if (!aiImagesAvailable()) return failure({ error: "AI images are not set up on this server. Upload a photo or use designed art instead.", code: "unavailable", status: 400 });
  const prompt = cleanText(r.body.prompt, 300);
  if (prompt.length < 3) return failure({ error: "Describe the background in a few words, for example: a neon city street at night.", code: "invalid", status: 400 });
  const ws = currentWorkspace();
  try {
    const m = await metered(ws, "thumbnail-ai", async () => {
      const url = await aiBackground(prompt, ws, variant.spec.aspect ?? "16:9");
      if (!url) throw new Error("no image");
      return url;
    }, { units: 1 });
    if (!m.ok) return failure({ error: m.error, code: m.code, status: m.status });
    return done({ url: m.value });
  } catch {
    return failure({ error: "The picture could not be made. Any credits were returned. Try again.", code: "failed", status: 502 });
  }
}, ["admin", "reseller"]);
