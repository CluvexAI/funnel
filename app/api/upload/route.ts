// Server-side upload path. The browser normally sends files straight to storage (see ./sign and ./confirm);
// this route remains for local runs without InsForge and as the fallback when a direct upload isn't possible.

import { mkdir } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { NextRequest } from "next/server";
import { guard } from "@/lib/auth/session";
import { recordUploadOwner } from "@/lib/uploads/owners";
import { workspaceOf } from "@/lib/workspace";
import { newStoredName, validateUpload } from "@/lib/uploads/rules";
import { saveUploadBytes, storageEnabled, uploadDir } from "@/lib/uploads/storage";

function fail(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

export async function POST(request: NextRequest): Promise<Response> {
  // Signed-in agency or reseller accounts only (files used on public pages are still served from /api/uploads/<name>).
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return Response.json({ error: g.error }, { status: g.status });
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return fail(400, "Invalid upload payload.");
  }

  const raw = formData.get("file");
  if (!raw || typeof raw === "string" || typeof raw.arrayBuffer !== "function") {
    return fail(400, "No file provided.");
  }
  const file = raw as File;

  const kindField = formData.get("kind");
  const check = validateUpload({
    name: file.name ?? "",
    type: file.type,
    size: file.size,
    kind: typeof kindField === "string" ? kindField : null,
  });
  if (!check.ok) return fail(check.status, check.error);

  const stored = newStoredName(check.ext);
  try {
    if (storageEnabled()) {
      await saveUploadBytes(stored, new Uint8Array(await file.arrayBuffer()), check.contentType);
    } else {
      const dir = uploadDir();
      await mkdir(dir, { recursive: true });
      await pipeline(
        Readable.fromWeb(file.stream() as unknown as import("node:stream/web").ReadableStream),
        createWriteStream(path.join(dir, stored)),
      );
    }
  } catch {
    return fail(500, "Could not save the file on this server.");
  }

  recordUploadOwner(stored, workspaceOf(g.user));
  return Response.json(
    check.kind === "file"
      ? { url: `/api/uploads/${stored}`, name: file.name.slice(0, 120), type: file.type, size: file.size, kind: "file" }
      : { url: `/api/uploads/${stored}`, name: stored, type: file.type, size: file.size, kind: check.kind },
    { status: 201 },
  );
}
