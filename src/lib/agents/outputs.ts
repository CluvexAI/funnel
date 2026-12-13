// The Output option of ONE AI agent or AI employee (Admin > AI agents > the agent > Output tab).
// When it is on, every finished run of that agent is also saved as a file the admin can download: a text file, Markdown, HTML, CSV,
// JSON, a PDF, or a list of the media links (images, audio, video) the agent returned. The agent's own answer is not changed:
// the file is made from what it returned, after the run. Pure functions only; the saving is in ./output-store.ts.

export const OUTPUT_FORMATS = ["txt", "md", "html", "csv", "json", "pdf", "media"] as const;
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

export const OUTPUT_FORMAT_INFO: Record<OutputFormat, { label: string; ext: string; help: string }> = {
  txt: { label: "Text file (.txt)", ext: "txt", help: "The answer exactly as the agent wrote it." },
  md: { label: "Markdown (.md)", ext: "md", help: "A titled document: the answer, with the date and the agent's name." },
  html: { label: "Web page (.html)", ext: "html", help: "The answer as a simple page you can open in a browser or print." },
  csv: { label: "Spreadsheet (.csv)", ext: "csv", help: "A JSON list becomes rows and columns; a JSON object becomes name and value rows; plain text becomes one column." },
  json: { label: "JSON (.json)", ext: "json", help: "The answer as JSON. Text that is not JSON is wrapped as {\"output\": ...}." },
  pdf: { label: "PDF (.pdf)", ext: "pdf", help: "A printable document. English and other Latin-letter text only: other scripts print as ?." },
  media: { label: "Media links (images, audio, video)", ext: "txt", help: "Finds the image, audio, video and PDF addresses in the answer and lists them with a link each. The media stays where the agent made it." },
};

export interface AgentOutputSpec {
  enabled: boolean;
  format: OutputFormat;
  /** File name without the extension. {agent}, {date} and {time} are filled in. */
  name: string;
  /** How many saved files of this agent to keep (the oldest go first). */
  keep: number;
  /** Put the question the agent was asked at the top (Markdown, HTML, PDF and text). */
  includeInput: boolean;
  version: number;
  updatedAt: number;
  updatedBy: string;
}

export const MAX_KEEP = 200;
export const MAX_FILE_BYTES = 200_000;
export const DEFAULT_NAME = "{agent}-{date}-{time}";

/** Agents that make pictures, sound or video start on the media option; the rest start on Markdown. Nothing is saved until the admin switches it on. */
export function defaultOutputSpec(slug = ""): AgentOutputSpec {
  const media = /image|video|voice|audio|thumbnail|logo|reel/.test(slug);
  return { enabled: false, format: media ? "media" : "md", name: DEFAULT_NAME, keep: 50, includeInput: false, version: 0, updatedAt: 0, updatedBy: "" };
}

const cleanName = (v: unknown, fallback: string): string => {
  const s = typeof v === "string" ? v.trim().replace(/[^\w{}.\- ]+/g, "").replace(/\.{2,}/g, ".").replace(/^\.+/, "").slice(0, 80) : "";
  return s || fallback;
};

/** Cleans what the admin typed. The version and who saved it are set by the store. */
export function sanitizeOutputSpec(raw: unknown, cur: AgentOutputSpec): AgentOutputSpec {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const format = (OUTPUT_FORMATS as readonly string[]).includes(String(r.format)) ? (r.format as OutputFormat) : cur.format;
  const keep = Number(r.keep);
  return {
    ...cur,
    enabled: r.enabled === undefined ? cur.enabled : r.enabled === true,
    format,
    name: r.name === undefined ? cur.name : cleanName(r.name, DEFAULT_NAME),
    keep: Number.isFinite(keep) ? Math.max(1, Math.min(MAX_KEEP, Math.round(keep))) : cur.keep,
    includeInput: r.includeInput === undefined ? cur.includeInput : r.includeInput === true,
  };
}

/** A saved file is either made from a run (one of the formats above) or uploaded by an admin. */
export type StoredFormat = OutputFormat | "upload";
export const formatLabel = (f: StoredFormat): string => (f === "upload" ? "Uploaded" : OUTPUT_FORMAT_INFO[f].label.split(" (")[0]);

// ─── Uploads: an admin attaches a file to the agent's Output ───

export const MAX_UPLOAD_BYTES = 5_000_000;
export const MAX_UPLOADS_PER_AGENT = 50;
/** Allowed by extension. The type served is the one listed here, never the one the browser claims. */
export const UPLOAD_TYPES: Record<string, string> = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", ogg: "audio/ogg", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime",
  txt: "text/plain; charset=utf-8", md: "text/markdown; charset=utf-8", csv: "text/csv; charset=utf-8", json: "application/json; charset=utf-8", html: "text/html; charset=utf-8",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", zip: "application/zip",
};
export const UPLOAD_ACCEPT = Object.keys(UPLOAD_TYPES).map((e) => `.${e}`).join(",");

const startsWith = (b: Uint8Array, sig: number[]): boolean => sig.every((v, i) => b[i] === v);
const MAGIC: Record<string, number[][]> = { pdf: [[0x25, 0x50, 0x44, 0x46]], png: [[0x89, 0x50, 0x4e, 0x47]], jpg: [[0xff, 0xd8, 0xff]], jpeg: [[0xff, 0xd8, 0xff]], gif: [[0x47, 0x49, 0x46, 0x38]], zip: [[0x50, 0x4b]], docx: [[0x50, 0x4b]], xlsx: [[0x50, 0x4b]], pptx: [[0x50, 0x4b]] };

/** Checks an uploaded file's name, size and (for the common types) its first bytes. Returns the clean name and the type to serve. */
export function validateUpload(rawName: string, bytes: Uint8Array): { ok: true; name: string; mime: string } | { ok: false; error: string; status: number } {
  const base = (rawName.split(/[\/]/).pop() ?? "").replace(/[^\w.\- ]+/g, "_").replace(/^\.+/, "").trim().slice(0, 100);
  const ext = (base.includes(".") ? base.split(".").pop() ?? "" : "").toLowerCase();
  if (!base || !UPLOAD_TYPES[ext]) return { ok: false, error: "That file type isn't allowed. Use a PDF, image, audio, video, text, CSV, JSON, HTML, Word, Excel, PowerPoint or ZIP file.", status: 400 };
  if (bytes.length === 0) return { ok: false, error: "That file is empty.", status: 400 };
  if (bytes.length > MAX_UPLOAD_BYTES) return { ok: false, error: `That file is too large. The maximum is ${MAX_UPLOAD_BYTES / 1_000_000} MB.`, status: 413 };
  const magic = MAGIC[ext];
  if (magic && !magic.some((sig) => startsWith(bytes, sig))) return { ok: false, error: `That file isn't a real .${ext} file.`, status: 400 };
  return { ok: true, name: base, mime: UPLOAD_TYPES[ext] };
}

export interface MediaLink { url: string; kind: "image" | "audio" | "video" | "pdf" | "file" }

export interface OutputFile {
  id: string;
  agent: string;
  runId: string;
  at: number;
  name: string;
  format: StoredFormat;
  mime: string;
  /** Uploads: who attached it. */
  by?: string;
  size: number;
  /** Text formats. */
  text?: string;
  /** PDF, as base64. */
  b64?: string;
  /** The media format. */
  links?: MediaLink[];
}

const pad = (n: number) => String(n).padStart(2, "0");
export function fileNameFor(spec: Pick<AgentOutputSpec, "name" | "format">, slug: string, at: number): string {
  const d = new Date(at);
  const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const time = `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
  const base = spec.name.replace(/\{agent\}/g, slug).replace(/\{date\}/g, date).replace(/\{time\}/g, time).replace(/[{}]/g, "").replace(/[^\w.\- ]+/g, "-").trim() || slug;
  return `${base.replace(/\.+$/, "")}.${OUTPUT_FORMAT_INFO[spec.format].ext}`;
}

// ─── Builders ─────────────────────────────────────────────────────────────────────────────────────────────────────

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const stamp = (at: number) => new Date(at).toISOString().replace("T", " ").slice(0, 19) + " UTC";

function parseJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  if (!/^[\[{]/.test(t)) return undefined;
  try { return JSON.parse(t); } catch { return undefined; }
}

const csvCell = (v: unknown): string => {
  let s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  // A spreadsheet runs a cell that starts with = + - @ as a formula. Make it plain text.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(text: string): string {
  const j = parseJson(text);
  if (Array.isArray(j) && j.length) {
    const objs = j.filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x));
    if (objs.length === j.length) {
      const cols = [...new Set(objs.flatMap((o) => Object.keys(o)))].slice(0, 50);
      return [cols.map(csvCell).join(","), ...objs.map((o) => cols.map((c) => csvCell(o[c])).join(","))].join("\r\n");
    }
    return ["value", ...j.map((x) => csvCell(x))].join("\r\n");
  }
  if (j && typeof j === "object" && !Array.isArray(j)) return ["name,value", ...Object.entries(j).map(([k, v]) => `${csvCell(k)},${csvCell(v)}`)].join("\r\n");
  return ["output", ...text.split(/\r?\n/).filter((l) => l.trim()).map(csvCell)].join("\r\n");
}

export function findMedia(text: string): MediaLink[] {
  const out: MediaLink[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(/https?:\/\/[^\s"'<>()\]\\]+/g)) {
    const url = m[0].replace(/[.,;:]+$/, "");
    if (seen.has(url)) continue;
    const path = url.split(/[?#]/)[0].toLowerCase();
    const kind: MediaLink["kind"] | null = /\.(png|jpe?g|gif|webp|svg|avif)$/.test(path) ? "image" : /\.(mp3|wav|m4a|ogg|aac|flac)$/.test(path) ? "audio" : /\.(mp4|webm|mov|m4v|mkv)$/.test(path) ? "video" : /\.pdf$/.test(path) ? "pdf" : null;
    if (!kind) continue;
    seen.add(url);
    out.push({ url: url.slice(0, 1000), kind });
    if (out.length >= 50) break;
  }
  return out;
}

const latin = (s: string): string => s
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/…/g, "...").replace(/ /g, " ")
  .replace(/\t/g, "    ").replace(/[^\x0A\x20-\x7E\xA1-\xFF]/g, "?");
const pdfText = (s: string): string => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

/** A small, valid PDF 1.4: Helvetica, A4, wrapped text on as many pages as it needs. */
export function makePdf(title: string, body: string): Buffer {
  const width = 92, perPage = 52;
  const wrapped: string[] = [];
  for (const raw of latin(`${title}\n\n${body}`).split("\n")) {
    let line = raw.replace(/\r/g, "");
    if (!line) { wrapped.push(""); continue; }
    while (line.length > width) {
      let cut = line.lastIndexOf(" ", width);
      if (cut < width / 2) cut = width;
      wrapped.push(line.slice(0, cut));
      line = line.slice(cut).replace(/^ /, "");
    }
    wrapped.push(line);
  }
  const pages: string[][] = [];
  for (let i = 0; i < wrapped.length; i += perPage) pages.push(wrapped.slice(i, i + perPage));
  if (!pages.length) pages.push([""]);

  const objs: string[] = [];
  const pageIds = pages.map((_, i) => 4 + i * 2 + 1);
  objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objs[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  pages.forEach((lines, i) => {
    const stream = `BT /F1 10 Tf 14 TL 50 800 Td ${lines.map((l) => `(${pdfText(l)}) '`).join("\n")} ET`;
    objs[4 + i * 2] = `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`;
    objs[5 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${4 + i * 2} 0 R >>`;
  });
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let id = 1; id < objs.length; id++) {
    offsets[id] = Buffer.byteLength(out, "latin1");
    out += `${id} 0 obj\n${objs[id]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n `).join("\n")}\ntrailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

export interface RunForOutput { slug: string; agentName: string; runId: string; at: number; input: string; output: string }

const MIME: Record<OutputFormat, string> = { txt: "text/plain; charset=utf-8", md: "text/markdown; charset=utf-8", html: "text/html; charset=utf-8", csv: "text/csv; charset=utf-8", json: "application/json; charset=utf-8", pdf: "application/pdf", media: "text/plain; charset=utf-8" };

/** The file for one run in the given format, or null when there is nothing to save. */
export function buildOutput(spec: Pick<AgentOutputSpec, "format" | "name" | "includeInput">, run: RunForOutput): Omit<OutputFile, "id" | "agent"> | null {
  const text = run.output.slice(0, MAX_FILE_BYTES);
  if (!text.trim()) return null;
  const name = fileNameFor(spec, run.slug, run.at);
  const base = { runId: run.runId, at: run.at, name, format: spec.format, mime: MIME[spec.format] };
  const asked = spec.includeInput && run.input.trim() ? run.input.trim().slice(0, 4000) : "";
  const title = `${run.agentName}, ${stamp(run.at)}`;

  switch (spec.format) {
    case "txt": { const t = asked ? `Asked: ${asked}\n\n${text}` : text; return { ...base, size: Buffer.byteLength(t), text: t }; }
    case "md": { const t = `# ${run.agentName}\n\n_${stamp(run.at)}_\n\n${asked ? `## Asked\n\n${asked}\n\n## Answer\n\n` : ""}${text}\n`; return { ...base, size: Buffer.byteLength(t), text: t }; }
    case "html": {
      const t = `<!doctype html><html lang="en"><meta charset="utf-8"><title>${esc(title)}</title><body style="font:15px/1.6 system-ui,sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem"><h1 style="font-size:1.3rem">${esc(run.agentName)}</h1><p style="color:#666">${esc(stamp(run.at))}</p>${asked ? `<h2 style="font-size:1rem">Asked</h2><p style="white-space:pre-wrap">${esc(asked)}</p><h2 style="font-size:1rem">Answer</h2>` : ""}<div style="white-space:pre-wrap">${esc(text)}</div></body></html>`;
      return { ...base, size: Buffer.byteLength(t), text: t };
    }
    case "csv": { const t = toCsv(text); return { ...base, size: Buffer.byteLength(t), text: t }; }
    case "json": {
      const j = parseJson(text);
      const t = JSON.stringify(j === undefined ? { output: text } : j, null, 2);
      return { ...base, size: Buffer.byteLength(t), text: t };
    }
    case "pdf": {
      const pdf = makePdf(title, `${asked ? `Asked: ${asked}\n\n` : ""}${text}`);
      return { ...base, size: pdf.length, b64: pdf.toString("base64") };
    }
    case "media": {
      const links = findMedia(text);
      if (!links.length) return null;
      const t = links.map((l) => `${l.kind}\t${l.url}`).join("\n");
      return { ...base, size: Buffer.byteLength(t), text: t, links };
    }
  }
}
