// POST /api/thumbnails/[id]/zip {variantIds: string[], pack?: boolean}: the chosen variants as JPGs in one .zip. With `pack` the zip also holds a short
// how-to for YouTube Studio's Test & compare (YouTube has no public API to start that test, so it is done by hand there with up to three thumbnails).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { makeZip } from "@/lib/logos/zip";
import { ownerRoute } from "@/lib/workspace-guard";
import { renderBytes } from "@/lib/thumbnails/render";
import { getProject } from "@/lib/thumbnails/store";

type Ctx = { params: Promise<{ id: string }> };
export const maxDuration = 90;

const HOWTO = [
  "How to run an A/B test on YouTube",
  "",
  "1. Open YouTube Studio and go to Content.",
  "2. Open the video, then click the thumbnail and choose Test & compare.",
  "3. Upload the three images in this pack (A, B and C).",
  "4. Pick the setting that tests for watch time share (YouTube's default) and start the test.",
  "5. Let it run. YouTube picks the winner for you when it has enough views.",
  "",
  "Test & compare needs a verified channel and is only available in YouTube Studio.",
].join("\n");

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const p = getProject((await params).id);
  if (!p) return failure({ error: "Thumbnail project not found.", code: "not_found", status: 404 });
  const ids = (Array.isArray(r.body.variantIds) ? r.body.variantIds : []).filter((x): x is string => typeof x === "string");
  const pack = r.body.pack === true;
  const chosen = ids.map((id) => p.variants.find((v) => v.id === id)).filter((v): v is NonNullable<typeof v> => !!v).slice(0, pack ? 3 : 8);
  if (!chosen.length) return failure({ error: pack ? "Pick up to three thumbnails for the A/B pack." : "Pick at least one thumbnail.", code: "empty", status: 400 });
  try {
    const files = await Promise.all(chosen.map(async (v, i) => ({ name: `thumbnail-${pack ? "ABC"[i] : i + 1}.jpg`, data: new Uint8Array((await renderBytes(v.spec, "jpg")).bytes) })));
    if (pack) files.push({ name: "HOW-TO-AB-TEST.txt", data: new TextEncoder().encode(HOWTO) });
    const zip = makeZip(files);
    return new Response(zip as BodyInit, { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${pack ? "ab-pack" : "thumbnails"}.zip"`, "Cache-Control": "no-store" } });
  } catch {
    return failure({ error: "The files could not be made. Try again.", code: "render", status: 500 });
  }
}, ["admin", "reseller"]);
