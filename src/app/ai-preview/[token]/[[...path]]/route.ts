// The live preview of a project, served on the preview origin only (see lib/ai-coding/live-preview.ts). No sign-in and
// no cookies: the signed link is the whole credential. Any other hostname, including the console's own, gets a 404.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { callRunner } from "@/lib/ai-coding/runner";
import { LIVE_CSP, isBinary, previewFile, previewOrigin, typeFor, verifyPreview } from "@/lib/ai-coding/live-preview";
import { getProject } from "@/lib/ai-coding/store";
import { aiCodingEnabled } from "@/lib/ai-coding/config";
import { getPolicy } from "@/lib/ruflo/policy";
import { runInWorkspace } from "@/lib/workspace-context";

type Ctx = { params: Promise<{ token: string; path?: string[] }> };
const gone = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });

export async function GET(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const where = previewOrigin();
  const host = (request.headers.get("host") ?? "").toLowerCase();
  if (!where || host !== where.host || !aiCodingEnabled() || !getPolicy().livePreview) return gone();

  const { token, path } = await params;
  const claims = verifyPreview(token);
  const file = previewFile(path);
  const type = file ? typeFor(file) : null;
  if (!claims || !file || !type) return gone();

  // A deleted project stops serving at once, whatever the link says.
  const ws = claims.ws === "agency" ? null : claims.ws;
  if (!runInWorkspace(ws, () => getProject(claims.projectId))) return gone();

  let res: Response;
  try {
    res = await callRunner({ ws, userId: "preview", projectId: claims.projectId, mode: "plan" }, `/file?path=${encodeURIComponent(file)}${isBinary(file) ? "&encoding=base64" : ""}`, { timeoutMs: 30_000, signal: request.signal });
  } catch {
    return new Response("The preview is not available right now.", { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  if (!res.ok) return gone();
  const body = (await res.json().catch(() => null)) as { content?: unknown } | null;
  if (typeof body?.content !== "string") return gone();

  // Images and fonts come as base64; everything else is the file's text
  const payload = isBinary(file) ? new Uint8Array(Buffer.from(body.content, "base64")) : body.content;
  return new Response(payload, {
    headers: {
      "Content-Type": type,
      "Content-Security-Policy": LIVE_CSP,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
