// POST (multipart: file, kind, [ownerId]) uploads a sensitive document into the encrypted private store.
// GET ?ownerId=... lists a reseller's documents (metadata only; bytes are fetched through short-lived links).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { clientIp, failure } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { canAccessFile, resolveOwner } from "@/lib/files/access";
import { describe, listFiles, putPrivateFile } from "@/lib/files/private-store";

const hits = new Map<string, number[]>();
function limited(key: string, now: number): boolean {
  if (hits.size > 2000) hits.clear();
  const list = (hits.get(key) ?? []).filter((t) => now - t < 3_600_000);
  hits.set(key, list);
  if (list.length >= 30) return true;
  list.push(now);
  return false;
}

export async function POST(request: NextRequest): Promise<Response> {
  await connection();
  // Same-site only (multipart bodies skip the JSON content-type check, so verify the origin explicitly).
  const origin = request.headers.get("origin");
  if (origin) {
    let same = false;
    try { same = new URL(origin).host === request.headers.get("host"); } catch { /* malformed */ }
    if (!same) return failure({ error: "Cross-site requests aren't allowed here.", code: "cross_site", status: 403 });
  }
  if (request.headers.get("sec-fetch-site") === "cross-site") return failure({ error: "Cross-site requests aren't allowed here.", code: "cross_site", status: 403 });

  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  if (limited(`${g.user?.id ?? clientIp(request)}`, Date.now())) return failure({ error: "Too many uploads. Try again later.", code: "throttled", status: 429 });

  let form: FormData;
  try { form = await request.formData(); } catch { return failure({ error: "Invalid upload.", code: "invalid", status: 400 }); }
  const file = form.get("file");
  if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") return failure({ error: "No file provided.", code: "invalid", status: 400 });
  const owner = resolveOwner(g.user, String(form.get("ownerId") ?? ""));
  if (!owner) return failure({ error: "Choose whose document this is.", code: "invalid", status: 400 });

  const out = await putPrivateFile({
    ...owner,
    kind: form.get("kind"),
    name: (file as File).name ?? "document",
    bytes: Buffer.from(await file.arrayBuffer()),
    uploadedBy: g.user?.id ?? null,
  });
  if (!out.ok) return failure({ error: out.error, code: "rejected", status: out.status });
  return NextResponse.json({ ok: true, file: describe(out.record) }, { status: 201, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const requested = request.nextUrl.searchParams.get("ownerId") ?? "";
  const owner = resolveOwner(g.user, requested);
  if (!owner || !canAccessFile(g.user, owner)) return failure({ error: "Not allowed.", code: "forbidden", status: 403 });
  return NextResponse.json({ ok: true, files: listFiles(owner.ownerKind, owner.ownerId).map(describe) }, { headers: { "Cache-Control": "no-store" } });
}
