// POST /api/thumbnails/[id]/variants/[vid]/export {format: "jpg" | "png"}: renders the variant on the server (1280 x 720, under 2 MB) and returns its URL.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";
import { exportVariant } from "@/lib/thumbnails/render";
import { getProject, setExportUrl } from "@/lib/thumbnails/store";

type Ctx = { params: Promise<{ id: string; vid: string }> };
export const maxDuration = 60;

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { id, vid } = await params;
  const v = getProject(id)?.variants.find((x) => x.id === vid);
  if (!v) return failure({ error: "That thumbnail was not found.", code: "not_found", status: 404 });
  try {
    const out = await exportVariant(v.spec, r.body.format === "png" ? "png" : "jpg", currentWorkspace());
    setExportUrl(id, vid, out.url);
    return done({ url: out.url, bytes: out.bytes, ext: out.ext });
  } catch {
    return failure({ error: "The image could not be made. Try again.", code: "render", status: 500 });
  }
}, ["admin", "reseller"]);
