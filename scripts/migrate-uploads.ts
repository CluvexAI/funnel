// Copies the files in ./uploads into the private InsForge Storage bucket (same names, so every existing
// /api/uploads/<name> URL keeps working). Safe to re-run: files already in the bucket are skipped.
//
//   npm run uploads:migrate            # dry run: lists what would be uploaded
//   npm run uploads:migrate -- --apply # uploads
//
// Local files are never deleted. Once the app serves them fine from storage you can remove ./uploads yourself.

import { createAdminClient } from "@insforge/sdk";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const CONTENT_TYPES: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", avif: "image/avif",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", m4v: "video/x-m4v", ogv: "video/ogg",
  pdf: "application/pdf", doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain", csv: "text/csv", zip: "application/zip",
};

async function main() {
  const apply = process.argv.includes("--apply");
  const url = process.env.INSFORGE_URL?.replace(/\/+$/, ""), apiKey = process.env.INSFORGE_API_KEY;
  if (!url || !apiKey) throw new Error("INSFORGE_URL / INSFORGE_API_KEY missing (run via npm so .env.local is loaded).");
  const bucket = process.env.UPLOADS_BUCKET?.trim() || "uploads";
  const dir = path.join(process.cwd(), "uploads");
  const files = readdirSync(dir).filter((f) => !f.endsWith(".tmp") && statSync(path.join(dir, f)).isFile());
  console.log(`${files.length} local file(s) in ${dir}; bucket "${bucket}"`);

  const storage = createAdminClient({ baseUrl: url, apiKey }).storage.from(bucket);
  if (apply) {
    const r = await fetch(`${url}/api/storage/buckets`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ bucketName: bucket, isPublic: false }),
    });
    if (!r.ok && r.status !== 409 && !/exist/i.test(await r.text())) throw new Error(`Could not create bucket "${bucket}" (${r.status}). Create it as a PRIVATE bucket in InsForge → Storage.`);
  }

  const existing = new Set<string>();
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await storage.list({ limit: 1000, offset });
    if (error) { console.log(`(could not list the bucket yet: ${error.message ?? error})`); break; }
    const objs = ((data as unknown as { data?: { key: string }[] })?.data ?? []) as { key: string }[];
    objs.forEach((o) => existing.add(o.key));
    if (objs.length < 1000) break;
  }

  let uploaded = 0, skipped = 0, failed = 0;
  for (const name of files) {
    if (existing.has(name)) { skipped++; console.log(`= ${name} (already in storage)`); continue; }
    const mb = (statSync(path.join(dir, name)).size / 1048576).toFixed(1);
    if (!apply) { console.log(`+ ${name} (${mb} MB) would upload`); continue; }
    const type = CONTENT_TYPES[path.extname(name).slice(1).toLowerCase()] ?? "application/octet-stream";
    const { error } = await storage.upload(name, new Blob([readFileSync(path.join(dir, name))], { type }));
    if (error) { failed++; console.error(`! ${name}: ${error.message ?? error}`); } else { uploaded++; console.log(`✓ ${name} (${mb} MB)`); }
  }
  console.log(apply ? `Done: ${uploaded} uploaded, ${skipped} already there, ${failed} failed.` : "\nDry run — nothing uploaded. Re-run with --apply.");
  if (failed) process.exit(1);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
