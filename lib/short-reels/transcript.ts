// Short Video Reels: transcripts. Reading a pasted or uploaded transcript (SRT, VTT, or lines that start with a time), normalising what your speech-to-text service returns, stitching the chunks of a
// long video back together, the quality gate, and snapping a cut to a real word boundary. Pure: no network, no storage.

import { DEFAULTS, type Quality, type Segment, type Word } from "./shared";

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const r3 = (n: number) => Math.round(n * 1000) / 1000;

// ─── Words from segments ────────────────────────────────────────────────────

/** Splits each segment into words and spreads them over the segment by length. These times are estimated: a caption can only follow the speech roughly. */
export function wordsFromSegments(segments: readonly Segment[]): Word[] {
  const out: Word[] = [];
  for (const s of segments) {
    const toks = s.text.split(/\s+/).filter(Boolean);
    if (!toks.length || s.end <= s.start) continue;
    const weights = toks.map((t) => t.length + 1);
    const total = weights.reduce((a, b) => a + b, 0);
    let at = s.start;
    toks.forEach((t, i) => {
      const len = ((s.end - s.start) * weights[i]) / total;
      out.push({ w: t, start: r3(at), end: r3(i === toks.length - 1 ? s.end : at + len) });
      at += len;
    });
  }
  return out;
}

/** Sentences from words, for a service that returns only words: a new segment at a full stop, a pause over 0.8 s, or after 14 seconds. */
export function segmentsFromWords(words: readonly Word[]): Segment[] {
  const out: Segment[] = [];
  let cur: Word[] = [];
  const flush = () => { if (cur.length) { out.push({ start: cur[0].start, end: cur[cur.length - 1].end, text: cur.map((w) => w.w).join(" ") }); cur = []; } };
  words.forEach((w, i) => {
    cur.push(w);
    const next = words[i + 1];
    if (/[.!?…]["')\]]?$/.test(w.w) || (next && next.start - w.end > 0.8) || w.end - cur[0].start > 14) flush();
  });
  flush();
  return out;
}

// ─── Reading pasted text ────────────────────────────────────────────────────

/** "00:01:02,500", "01:02.5", "1:02" -> seconds. */
export function clockToSeconds(s: string): number | null {
  const m = /^(?:(\d{1,2}):)?(\d{1,3}):(\d{2})(?:[.,](\d{1,3}))?$/.exec(s.trim());
  if (!m) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + (m[4] ? Number(`0.${m[4]}`) : 0);
}

const TAGS = /<[^>]+>|\{[^}]*\}/g;

export type ParsedText = { ok: true; segments: Segment[] } | { ok: false; error: string };

/**
 * Reads a transcript the person pasted or uploaded: SRT or VTT cues, or lines that begin with a time ("[01:23] text", "1:23 text"). Text with no times at all is refused: a cut needs the real time of
 * every word, and spreading plain text over the video would cut in the wrong places.
 */
export function parseTranscriptText(raw: string, durationSec: number): ParsedText {
  const text = raw.replace(/^﻿/, "").replace(/\r/g, "");
  const segs: Segment[] = [];
  if (/-->/.test(text)) {
    for (const block of text.split(/\n{2,}/)) {
      const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
      const i = lines.findIndex((l) => l.includes("-->"));
      if (i < 0) continue;
      const [a, b] = lines[i].split("-->").map((x) => x.trim().split(/\s+/)[0]);
      const start = clockToSeconds(a), end = clockToSeconds(b);
      const body = lines.slice(i + 1).join(" ").replace(TAGS, "").replace(/\s+/g, " ").trim();
      if (start === null || end === null || end <= start || !body) continue;
      segs.push({ start: r3(start), end: r3(end), text: body });
    }
  } else {
    const stamped: { t: number; text: string }[] = [];
    for (const line of text.split("\n")) {
      const m = /^\s*[[(]?(\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?)[\])]?\s*[-–:]?\s*(.+)$/.exec(line);
      const t = m ? clockToSeconds(m[1]) : null;
      if (m && t !== null && m[2].trim()) stamped.push({ t, text: m[2].replace(TAGS, "").replace(/\s+/g, " ").trim() });
    }
    stamped.forEach((s, i) => {
      const end = stamped[i + 1]?.t ?? Math.min(durationSec || s.t + 6, s.t + 8);
      if (end > s.t) segs.push({ start: r3(s.t), end: r3(Math.min(end, s.t + 30)), text: s.text });
    });
  }
  if (segs.length < 3) return { ok: false, error: "That text has no usable timestamps. Paste an SRT or VTT file, or lines that start with a time like [01:23] followed by what was said." };
  segs.sort((a, b) => a.start - b.start);
  return { ok: true, segments: segs };
}

// ─── Validating and the quality gate ────────────────────────────────────────

/** Makes word times valid: in order, inside the video, never ending before they start. Words with no usable time are dropped. Returns what was fixed. */
export function cleanWords(words: readonly Word[], duration: number): { words: Word[]; dropped: number } {
  const out: Word[] = [];
  let dropped = 0;
  let last = 0;
  for (const w of [...words].sort((a, b) => a.start - b.start)) {
    const start = num(w.start), end = num(w.end);
    const text = typeof w.w === "string" ? w.w.trim() : "";
    if (!text || start === null || end === null || start < 0 || start > duration + 1 || end < start) { dropped++; continue; }
    const s = Math.max(start, last);
    const e = Math.min(Math.max(end, s + 0.01), duration);
    if (e <= s) { dropped++; continue; }
    const conf = num(w.conf);
    out.push({ w: text, start: r3(s), end: r3(e), ...(conf !== null ? { conf: Math.max(0, Math.min(1, conf)) } : {}) });
    last = s;
  }
  return { words: out, dropped };
}

/** Words per minute, average confidence and how much of the video is silent gaps: a bad transcript is stopped here, before a clip is picked from it. */
export function qualityOf(words: readonly Word[], duration: number, estimated = false): Quality {
  const problems: string[] = [];
  const minutes = Math.max(duration / 60, 1 / 60);
  const wpm = Math.round(words.length / minutes);
  const confs = words.map((w) => w.conf).filter((c): c is number => typeof c === "number");
  const avgConf = confs.length ? Math.round((confs.reduce((a, b) => a + b, 0) / confs.length) * 100) / 100 : null;
  let gaps = 0;
  for (let i = 1; i < words.length; i++) { const g = words[i].start - words[i - 1].end; if (g > 2) gaps += g; }
  if (words.length) gaps += Math.max(0, words[0].start - 2);
  const gapRatio = Math.round(Math.min(1, gaps / Math.max(duration, 1)) * 100) / 100;
  let ok = true;
  if (wpm < 40) { ok = false; problems.push(`Only ${wpm} words a minute were heard. This does not look like a talking video, or the speech was not picked up.`); }
  if (avgConf !== null && avgConf < 0.55) { ok = false; problems.push(`The transcript is low confidence (${Math.round(avgConf * 100)}%).`); }
  if (gapRatio > 0.7) { ok = false; problems.push(`${Math.round(gapRatio * 100)}% of the video has no speech.`); }
  if (estimated) problems.push("The word times were worked out from the line times, so captions follow the speech only roughly.");
  return { wpm, avgConf, gapRatio, ok, problems };
}

// ─── Snapping a cut to a word boundary ──────────────────────────────────────

/** The start of the word nearest to `t`: a clip never starts in the middle of a word. */
export function snapStart(words: readonly Word[], t: number): number {
  let best = words[0]?.start ?? t, d = Infinity;
  for (const w of words) { const x = Math.abs(w.start - t); if (x < d) { d = x; best = w.start; } else if (w.start > t + 30) break; }
  return best;
}
/** The end of the word nearest to `t`. */
export function snapEnd(words: readonly Word[], t: number): number {
  let best = words[words.length - 1]?.end ?? t, d = Infinity;
  for (const w of words) { const x = Math.abs(w.end - t); if (x < d) { d = x; best = w.end; } else if (w.end > t + 30) break; }
  return best;
}
/** Is `t` exactly the start or end of a word (to the millisecond)? */
export const onBoundary = (words: readonly Word[], t: number): boolean => words.some((w) => Math.abs(w.start - t) < 0.002 || Math.abs(w.end - t) < 0.002);

/** The words that fall inside a time range. */
export const wordsBetween = (words: readonly Word[], start: number, end: number): Word[] => words.filter((w) => w.start >= start - 0.001 && w.end <= end + 0.001);

// ─── Your speech-to-text service ────────────────────────────────────────────

export interface SttResult { language: string; duration: number; words: Word[]; segments: Segment[] }
export type SttNormalised = { ok: true; value: SttResult } | { ok: false; error: string };

/** The result of a speech-to-text job, normalised to the one shape the rest of the pipeline uses (docs: short-video-reels plan section 5). Word-level timestamps are required. */
export function normaliseStt(raw: unknown, fallbackDuration: number): SttNormalised {
  const r = (raw ?? {}) as Record<string, unknown>;
  const rawWords = Array.isArray(r.words) ? r.words : [];
  const words: Word[] = rawWords.flatMap((x) => {
    const o = (x ?? {}) as Record<string, unknown>;
    const start = num(o.start), end = num(o.end);
    const w = typeof o.w === "string" ? o.w : typeof o.word === "string" ? o.word : "";
    return w && start !== null && end !== null ? [{ w, start, end, ...(num(o.conf) !== null ? { conf: num(o.conf)! } : {}) }] : [];
  });
  if (!words.length) return { ok: false, error: "The speech-to-text service did not return word-level timestamps, which cutting and captions need." };
  const duration = num(r.duration) ?? fallbackDuration;
  const cleaned = cleanWords(words, duration);
  if (!cleaned.words.length) return { ok: false, error: "The speech-to-text service returned times that do not fit the video." };
  const segs = (Array.isArray(r.segments) ? r.segments : []).flatMap((x): Segment[] => {
    const o = (x ?? {}) as Record<string, unknown>;
    const start = num(o.start), end = num(o.end);
    return typeof o.text === "string" && start !== null && end !== null && end > start ? [{ start, end, text: o.text.trim(), ...(typeof o.speaker === "string" ? { speaker: o.speaker } : {}) }] : [];
  });
  return { ok: true, value: { language: typeof r.language === "string" && r.language ? r.language : "auto", duration, words: cleaned.words, segments: segs.length ? segs : segmentsFromWords(cleaned.words) } };
}

/** Joins the results of 10-minute chunks sent in parallel: each chunk's times are moved by its offset, and the words of the 2-second overlap are kept once (from the chunk that heard them first). */
export function stitchChunks(chunks: readonly { offset: number; result: SttResult }[], overlap = DEFAULTS.chunkOverlap): SttResult {
  const ordered = [...chunks].sort((a, b) => a.offset - b.offset);
  const words: Word[] = [];
  let lastEnd = -1;
  for (const c of ordered) {
    for (const w of c.result.words) {
      const start = w.start + c.offset, end = w.end + c.offset;
      // A word that starts before the previous chunk's last word ended is the same word heard twice in the overlap.
      if (start < lastEnd - 0.05 && c.offset > 0 && start < c.offset + overlap) continue;
      words.push({ ...w, start: r3(start), end: r3(end) });
      lastEnd = Math.max(lastEnd, end);
    }
  }
  const duration = ordered.length ? Math.max(...ordered.map((c) => c.offset + c.result.duration)) : 0;
  return { language: ordered[0]?.result.language ?? "auto", duration, words, segments: segmentsFromWords(words) };
}
