// Step 1 of a direct upload: validates the file's metadata and returns a presigned storage URL so the browser
// can send the bytes (up to 200MB for videos) straight to InsForge Storage instead of through this server.
// Replies {mode:"proxy"} when direct upload isn't available; the client then falls back to POST /api/upload.

import type { NextRequest } from "next/server";
import { guard } from "@/lib/auth/session";
import { newStoredName, validateUpload } from "@/lib/uploads/rules";
import { requestUploadStrategy, signToken, storageEnabled } from "@/lib/uploads/storage";

export async function POST(request: NextRequest): Promise<Response> {
  // Signed-in agency or reseller accounts only (files used on public pages are still served from /api/uploads/<name>).
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return Response.json({ error: g.error }, { status: g.status });
  let body: { name?: unknown; type?: unknown; size?: unknown; kind?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid upload request." }, { status: 400 });
  }
  const name = typeof body.name === "string" ? body.name.slice(0, 200) : "";
  const type = typeof body.type === "string" ? body.type : "";
  const size = typeof body.size === "number" ? body.size : Number.NaN;
  const kind = typeof body.kind === "string" ? body.kind : null;

  const check = validateUpload({ name, type, size, kind });
  if (!check.ok) return Response.json({ error: check.error }, { status: check.status });

  if (!storageEnabled()) return Response.json({ mode: "proxy" });

  try {
    const stored = newStoredName(check.ext);
    const strategy = await requestUploadStrategy(stored, check.contentType, size);
    if (strategy.method !== "presigned" || strategy.key !== stored) return Response.json({ mode: "proxy" });
    const token = signToken({
      key: stored,
      confirmUrl: strategy.confirmRequired ? (strategy.confirmUrl ?? null) : null,
      size,
      type: check.contentType,
      kind: check.kind,
      name: check.kind === "file" ? name.slice(0, 120) : stored,
    });
    return Response.json({
      mode: "direct",
      uploadUrl: strategy.uploadUrl,
      fields: strategy.fields ?? {},
      token,
    });
  } catch (e) {
    console.error("[uploads] could not prepare a direct upload, using the server path:", e instanceof Error ? e.message : e);
    return Response.json({ mode: "proxy" });
  }
}
