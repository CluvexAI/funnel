// The files saved by the Output option of each agent (see ./outputs.ts). One document, "agent-outputs", capped per agent and in total.
// Admin only: no route outside /api/control reaches these functions.

import { randomBytes } from "node:crypto";
import { docIO } from "@/lib/insforge/doc-store";
import { buildOutput, MAX_UPLOADS_PER_AGENT, type OutputFile, type OutputFormat, type RunForOutput, type AgentOutputSpec } from "./outputs";

interface OutputsDb { version: 1; files: OutputFile[] }
const io = docIO("agent-outputs", "AGENT_OUTPUTS_STORE_PATH", "agent-outputs-store.json");

const MAX_TOTAL_FILES = 1000;
const MAX_TOTAL_BYTES = 40_000_000;

function load(): OutputsDb {
  try {
    const raw = io.read() as Partial<OutputsDb> | null;
    return { version: 1, files: Array.isArray(raw?.files) ? raw.files : [] };
  } catch { return { version: 1, files: [] }; }
}
const save = (db: OutputsDb): void => io.write(db);
const newId = () => `out_${randomBytes(6).toString("base64url")}`;
const weight = (f: OutputFile): number => (f.text?.length ?? 0) + (f.b64?.length ?? 0) + 300;

export type OutputMeta = Omit<OutputFile, "text" | "b64">;
const meta = (f: OutputFile): OutputMeta => { const { text: _t, b64: _b, ...rest } = f; return rest; };

/** The saved files of one agent, newest first, without their content. */
export const listOutputs = (slug: string): OutputMeta[] => load().files.filter((f) => f.agent === slug).sort((a, b) => b.at - a.at).map(meta);

export const getOutput = (slug: string, id: string): OutputFile | null => load().files.find((f) => f.agent === slug && f.id === id) ?? null;

/** Make and keep the file for one run. Returns it (without content), or null when there was nothing to save. Never throws. */
export function saveRunOutput(spec: Pick<AgentOutputSpec, "format" | "name" | "includeInput" | "keep">, run: RunForOutput): OutputMeta | null {
  try {
    const built = buildOutput(spec, run);
    if (!built) return null;
    const file: OutputFile = { ...built, id: newId(), agent: run.slug };
    const db = load();
    db.files.push(file);
    // Per agent: keep the newest `keep`. Overall: newest files that fit the caps.
    const mine = db.files.filter((f) => f.agent === run.slug && f.format !== "upload").sort((a, b) => b.at - a.at);
    const drop = new Set(mine.slice(Math.max(1, spec.keep)).map((f) => f.id));
    db.files = db.files.filter((f) => !drop.has(f.id));
    if (db.files.length > MAX_TOTAL_FILES || db.files.reduce((n, f) => n + weight(f), 0) > MAX_TOTAL_BYTES) {
      const newest = [...db.files].sort((a, b) => b.at - a.at);
      let total = 0;
      const keep = new Set<string>();
      for (const f of newest) {
        if (keep.size >= MAX_TOTAL_FILES || total + weight(f) > MAX_TOTAL_BYTES) break;
        keep.add(f.id); total += weight(f);
      }
      keep.add(file.id);
      db.files = db.files.filter((f) => keep.has(f.id));
    }
    save(db);
    return meta(file);
  } catch { return null; }
}

/** Keep a file an admin uploaded. It is never trimmed by the "keep the latest" setting. */
export function saveUpload(slug: string, file: { name: string; mime: string; bytes: Uint8Array }, by: string, now = Date.now()): { ok: true; file: OutputMeta } | { ok: false; error: string; status: number } {
  const db = load();
  if (db.files.filter((f) => f.agent === slug && f.format === "upload").length >= MAX_UPLOADS_PER_AGENT) return { ok: false, error: `An agent can have up to ${MAX_UPLOADS_PER_AGENT} uploaded files. Delete one first.`, status: 400 };
  if (db.files.reduce((n, f) => n + weight(f), 0) + Math.ceil(file.bytes.length * 1.4) > MAX_TOTAL_BYTES) return { ok: false, error: "The saved files are full (40 MB in all). Delete some files first.", status: 413 };
  const out: OutputFile = { id: newId(), agent: slug, runId: "", at: now, name: file.name, format: "upload", mime: file.mime, size: file.bytes.length, b64: Buffer.from(file.bytes).toString("base64"), by };
  db.files.push(out);
  save(db);
  return { ok: true, file: meta(out) };
}

export function deleteOutput(slug: string, id: string): boolean {
  const db = load();
  const n = db.files.length;
  db.files = db.files.filter((f) => !(f.agent === slug && f.id === id));
  if (db.files.length === n) return false;
  save(db);
  return true;
}

export function clearOutputs(slug: string): number {
  const db = load();
  const n = db.files.length;
  db.files = db.files.filter((f) => f.agent !== slug);
  if (db.files.length !== n) save(db);
  return n - db.files.length;
}

export type { OutputFormat };
