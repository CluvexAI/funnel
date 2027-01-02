import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { createZip, type ZipEntry } from "@/lib/client-portals/zip";
import { readUpload } from "@/lib/uploads/storage";
import { ownerRoute } from "@/lib/workspace-guard";
import { cleanFolder, cleanName, uploadName } from "@/lib/websites/files";
import { filesPayload } from "@/lib/websites/files-view";
import { getSite } from "@/lib/websites/store";

type Ctx = { params: Promise<{ id: string }> };
const MAX_ZIP = 150 * 1024 * 1024;

// POST /api/websites/:id/files/zip {pages: [{name, content}]}: "Download all". The browser sends the page HTML it rendered; the crawl files and
// the uploads are added here.
export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const rec = getSite((await params).id);
  if (!rec) return failure({ error: "Website not found.", code: "not_found", status: 404 });
  const data = filesPayload(rec, { host: request.headers.get("host") ?? "", proto: request.headers.get("x-forwarded-proto") ?? "http" });
  const entries: ZipEntry[] = [];
  const taken = new Set<string>();
  let total = 0;
  const add = (path: string, content: Buffer | string) => {
    let name = path;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = path.replace(/(\.[^./]*)?$/, ` (${n})$1`);
    total += Buffer.byteLength(content);
    taken.add(name.toLowerCase());
    entries.push({ path: name, content });
  };
  const pages = (Array.isArray(r.body.pages) ? r.body.pages : []).slice(0, 100) as Array<{ name?: unknown; content?: unknown }>;
  for (const p of pages) { const name = cleanName(p?.name); if (name && typeof p.content === "string") add(name, p.content); }
  add("robots.txt", data.crawl.robots);
  if (data.crawl.sitemap) add("sitemap.xml", data.crawl.sitemap);
  if (data.llms) add("llms.txt", data.llms);
  const skipped: string[] = [];
  for (const f of data.files) {
    const stored = uploadName(f.url);
    const bytes = stored && total + f.size <= MAX_ZIP ? await readUpload(stored) : null;
    const path = [cleanFolder(f.folder), cleanName(f.name)].filter(Boolean).join("/");
    if (bytes && total + bytes.length <= MAX_ZIP) add(path, bytes);
    else skipped.push(path);
  }
  if (skipped.length) add("NOT-INCLUDED.txt", `These files were too large for one download, or could not be read. Download them one at a time.\n\n${skipped.join("\n")}\n`);
  return new Response(new Uint8Array(createZip(entries)), { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${rec.slug}.zip"` } });
}, ["admin", "reseller"]);
