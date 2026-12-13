// Upload a file to an agent's Output (admin accounts only). Multipart field "file".
// The name, size and type are checked here; the type served on download is chosen by the extension, never by the browser.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { recordAudit } from "@/lib/admin/audit";
import { saveUpload } from "@/lib/agents/output-store";
import { validateUpload } from "@/lib/agents/outputs";
import { getAgent } from "@/lib/agents/store";

type Ctx = { params: Promise<{ slug: string }> };

export const POST = adminRoute(async (request: NextRequest, actor: Actor, ctx: Ctx) => {
  await connection();
  const origin = request.headers.get("origin");
  if ((origin && new URL(origin).host !== request.headers.get("host")) || request.headers.get("sec-fetch-site") === "cross-site") {
    return failure({ error: "Cross-site requests aren't allowed here.", code: "forbidden", status: 403 });
  }
  const { slug } = await ctx.params;
  if (!getAgent(slug)) return failure({ error: "That agent doesn't exist.", code: "missing", status: 404 });
  let form: FormData;
  try { form = await request.formData(); } catch { return failure({ error: "Invalid upload.", code: "invalid", status: 400 }); }
  const raw = form.get("file");
  if (!raw || typeof raw === "string" || typeof raw.arrayBuffer !== "function") return failure({ error: "No file provided.", code: "invalid", status: 400 });
  const file = raw as File;
  if (file.size > 6_000_000) return failure({ error: "That file is too large.", code: "invalid", status: 413 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const v = validateUpload(file.name ?? "", bytes);
  if (!v.ok) return failure({ error: v.error, code: "invalid", status: v.status });
  const saved = saveUpload(slug, { name: v.name, mime: v.mime, bytes }, actor.email);
  if (!saved.ok) return failure({ error: saved.error, code: "invalid", status: saved.status });
  try { recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "agent.output-upload", targetType: "agent", targetId: slug, reason: `Uploaded ${v.name}`, details: { size: bytes.length } }); } catch { /* the audit log never blocks an upload */ }
  return done({ file: saved.file });
});
