// PUT (raw .pptx body, x-file-name header): reads a PowerPoint into a draft deck (title, bullets and speaker notes as text). Nothing is saved:
// the owner reviews the draft and saves it. Pictures are not imported.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { PPTX_MAX_BYTES, parsePptx } from "@/lib/ai-meeting/pptx";
import { cleanDeck } from "@/lib/ai-meeting/decks";
import { clip } from "@/lib/ai-meeting/types";

export const PUT = ownerRoute(async (request: NextRequest) => {
  await connection();
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > PPTX_MAX_BYTES) return failure({ error: "That file is larger than 25 MB.", code: "too_large", status: 413 });
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length > PPTX_MAX_BYTES) return failure({ error: "That file is larger than 25 MB.", code: "too_large", status: 413 });
  let name = "";
  try { name = decodeURIComponent(request.headers.get("x-file-name") ?? ""); } catch { /* keep it empty */ }
  try {
    const { slides, skipped } = parsePptx(bytes);
    const clean = cleanDeck({ title: clip(name.replace(/\.pptx$/i, ""), 120) || "Imported deck", slides: slides.slice(0, 60) });
    if (!clean.ok) return failure({ error: clean.error, code: "invalid", status: 400 });
    return done({ deck: { title: clean.title, slides: clean.slides }, skipped, cut: slides.length > clean.slides.length });
  } catch (e) {
    return failure({ error: e instanceof Error ? e.message : "Could not read that file.", code: "invalid", status: 400 });
  }
});
