import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure } from "@/lib/auth/http";
import { readUpload } from "@/lib/uploads/storage";
import { ownerRoute } from "@/lib/workspace-guard";
import { uploadName } from "@/lib/websites/files";
import { getSite } from "@/lib/websites/store";

type Ctx = { params: Promise<{ id: string; fileId: string }> };

// GET /api/websites/:id/files/:fileId: one uploaded file as a download, under the name the owner gave it.
export const GET = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id, fileId } = await params;
  const file = getSite(id)?.files?.find((f) => f.id === fileId);
  const stored = file && uploadName(file.url);
  const bytes = stored ? await readUpload(stored) : null;
  if (!file || !bytes) return failure({ error: "That file could not be read.", code: "not_found", status: 404 });
  return new Response(new Uint8Array(bytes), { headers: { "content-type": "application/octet-stream", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`, "x-content-type-options": "nosniff" } });
}, ["admin", "reseller"]);
