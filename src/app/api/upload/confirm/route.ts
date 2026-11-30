// Step 2 of a direct upload: the browser finished sending the bytes to storage. Verifies the signed token from
// /api/upload/sign, tells storage to finalise the object, and returns the same shape as POST /api/upload.

import type { NextRequest } from "next/server";
import { guard } from "@/lib/auth/session";
import { recordUploadOwner } from "@/lib/uploads/owners";
import { workspaceOf } from "@/lib/workspace";
import { confirmUpload, storageEnabled, verifyToken } from "@/lib/uploads/storage";

interface Grant {
  key: string;
  confirmUrl: string | null;
  size: number;
  type: string;
  kind: string;
  name: string;
}

export async function POST(request: NextRequest): Promise<Response> {
  // Signed-in agency or reseller accounts only (files used on public pages are still served from /api/uploads/<name>).
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return Response.json({ error: g.error }, { status: g.status });
  let body: { token?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const grant = verifyToken<Grant>(body.token);
  if (!grant || !storageEnabled()) return Response.json({ error: "This upload expired. Please try again." }, { status: 400 });
  try {
    if (grant.confirmUrl) await confirmUpload(grant.confirmUrl, grant.size, grant.type);
  } catch (e) {
    console.error("[uploads] confirm failed:", e instanceof Error ? e.message : e);
    return Response.json({ error: "Could not finish the upload. Please try again." }, { status: 502 });
  }
  recordUploadOwner(grant.key, workspaceOf(g.user));
  return Response.json(
    { url: `/api/uploads/${grant.key}`, name: grant.name, type: grant.type, size: grant.size, kind: grant.kind },
    { status: 201 },
  );
}
