// AI Meeting: reads a PowerPoint (.pptx) into deck slides: each slide's title, its text as bullets and its speaker notes (what the AI says).
// A .pptx is a zip of XML files. Only text is taken: pictures, charts, animations and layouts are not imported. A small zip reader (node:zlib) keeps
// this free of dependencies, with hard limits so a crafted file cannot use up memory.

import { inflateRawSync } from "node:zlib";

export const PPTX_MAX_BYTES = 25 * 1024 * 1024;
const MAX_ENTRY_BYTES = 4 * 1024 * 1024;
const MAX_TOTAL_BYTES = 40 * 1024 * 1024;
const MAX_ENTRIES = 3000;

/** The entries of a zip whose names pass `want`, decompressed. Throws a plain-words error for anything that is not a usable zip. */
export function readZip(buf: Buffer, want: (name: string) => boolean): Map<string, Buffer> {
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) throw new Error("That is not a PowerPoint (.pptx) file.");
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65_535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("This file is damaged or is not a .pptx.");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  if (count > MAX_ENTRIES) throw new Error("This file has too many parts to import.");
  const out = new Map<string, Buffer>();
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error("This file is damaged.");
    const method = buf.readUInt16LE(p + 10), comp = buf.readUInt32LE(p + 20), raw = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    p += 46 + nameLen + extraLen + commentLen;
    if (!want(name)) continue;
    if (raw > MAX_ENTRY_BYTES) throw new Error("A slide in this file is too large to import.");
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new Error("This file is damaged.");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const body = buf.subarray(start, start + comp);
    let data: Buffer;
    try { data = method === 0 ? Buffer.from(body) : method === 8 ? inflateRawSync(body, { maxOutputLength: MAX_ENTRY_BYTES }) : Buffer.alloc(0); }
    catch { throw new Error("This file is damaged or too large to import."); }
    total += data.length;
    if (total > MAX_TOTAL_BYTES) throw new Error("This file is too large to import.");
    out.set(name, data);
  }
  return out;
}

const decode = (s: string): string => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff)))
  .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Math.min(Number(d), 0x10ffff)))
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** The paragraphs of one shape (<a:p> ... </a:p>), each as plain text. Line breaks inside a paragraph become spaces. */
const paragraphs = (xml: string): string[] => (xml.match(/<a:p[ >][\s\S]*?<\/a:p>/g) ?? [])
  .map((p) => decode(p.replace(/<a:br\s*\/?>/g, " ").match(/<a:t(?:\s[^>]*)?>[\s\S]*?<\/a:t>|<a:t\s*\/>/g)?.map((t) => t.replace(/<[^>]+>/g, "")).join("") ?? "").replace(/\s+/g, " ").trim())
  .filter(Boolean);

interface Shape { type: string; paras: string[] }
const shapesOf = (xml: string): Shape[] => (xml.match(/<p:sp[ >][\s\S]*?<\/p:sp>/g) ?? []).map((sp) => ({
  type: /<p:ph\b[^>]*\btype="([^"]+)"/.exec(sp)?.[1] ?? "",
  paras: paragraphs(sp),
}));

const attr = (tag: string, name: string): string => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1] ?? "";
const relMap = (xml: string | undefined): Map<string, string> => {
  const m = new Map<string, string>();
  for (const r of xml?.match(/<Relationship\b[^>]*>/g) ?? []) m.set(attr(r, "Id"), attr(r, "Target"));
  return m;
};
const resolve = (base: string, target: string): string => {
  const parts = (target.startsWith("/") ? target.slice(1) : `${base}/${target}`).split("/");
  const out: string[] = [];
  for (const s of parts) { if (s === "..") out.pop(); else if (s && s !== ".") out.push(s); }
  return out.join("/");
};

export interface ImportedSlide { title: string; bullets: string[]; notes: string }
const SKIP = new Set(["sldNum", "dt", "ftr", "hdr"]);

/** The slides of a .pptx in presentation order. Throws a plain-words error when the file is not usable. */
export function parsePptx(buf: Buffer): { slides: ImportedSlide[]; skipped: number } {
  const files = readZip(buf, (n) => /^ppt\/(presentation\.xml|_rels\/presentation\.xml\.rels|slides\/slide\d+\.xml|slides\/_rels\/slide\d+\.xml\.rels|notesSlides\/notesSlide\d+\.xml)$/.test(n));
  const text = (name: string): string | undefined => files.get(name)?.toString("utf8");
  const pres = text("ppt/presentation.xml");
  if (!pres) throw new Error("This does not look like a PowerPoint file (no presentation found).");
  const rels = relMap(text("ppt/_rels/presentation.xml.rels"));
  const order = (pres.match(/<p:sldId\b[^>]*>/g) ?? []).map((t) => rels.get(attr(t, "r:id"))).filter((t): t is string => Boolean(t)).map((t) => resolve("ppt", t));
  const slides: ImportedSlide[] = [];
  let skipped = 0;
  for (const path of order) {
    const xml = text(path);
    if (!xml) { skipped++; continue; }
    const shapes = shapesOf(xml).filter((s) => !SKIP.has(s.type));
    const titleShape = shapes.find((s) => s.type === "title" || s.type === "ctrTitle");
    const title = titleShape?.paras.join(" ") ?? "";
    const bullets = shapes.filter((s) => s !== titleShape).flatMap((s) => s.paras).slice(0, 8);
    const relPath = path.replace(/^ppt\/slides\//, "ppt/slides/_rels/") + ".rels";
    const notesTarget = [...relMap(text(relPath)).values()].find((t) => /notesSlides\//.test(t));
    const notesXml = notesTarget ? text(resolve("ppt/slides", notesTarget)) : undefined;
    const notes = notesXml ? shapesOf(notesXml).filter((s) => s.type === "body").flatMap((s) => s.paras).join(" ") : "";
    if (!title && !bullets.length && !notes) { skipped++; continue; }
    slides.push({ title: title || bullets[0] || "", bullets: title ? bullets : bullets.slice(1), notes });
  }
  if (!slides.length) throw new Error("No text was found on the slides. Only text is imported (not pictures).");
  return { slides, skipped };
}
