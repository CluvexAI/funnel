// The do-not-contact list in bulk: one block of text (typed, pasted, or read from a CSV / text file) with emails, whole domains and LinkedIn profile
// links, separated by commas, semicolons, spaces or line breaks. Each entry is told apart by what it looks like. Pure: used by the screen (to preview
// before adding) and by the server (to add).

import { cleanDomain, cleanEmail, cleanLinkedin, cleanLinkedinProfileInput } from "./model";

export type DncKind = "email" | "domain" | "linkedin";
export interface DncEntry { kind: DncKind; value: string }
export interface DncParsed { entries: DncEntry[]; invalid: string[]; counts: Record<DncKind, number>; duplicates: number }

export const DNC_MAX_ENTRIES = 20_000;
export const DNC_MAX_CHARS = 3_000_000;
/** Words a CSV file's first row may hold; they are not entries. */
const HEADERS = new Set(["email", "emails", "e-mail", "email address", "domain", "domains", "linkedin", "url", "urls", "link", "links", "name", "contact", "contacts"]);

export function parseDnc(text: unknown): DncParsed {
  const raw = typeof text === "string" ? text.slice(0, DNC_MAX_CHARS) : "";
  const seen = new Set<string>();
  const entries: DncEntry[] = [];
  const invalid: string[] = [];
  const counts: Record<DncKind, number> = { email: 0, domain: 0, linkedin: 0 };
  let duplicates = 0;
  for (const piece of raw.split(/[\s,;]+/)) {
    const t = piece.replace(/^["'<(\[]+|["'>)\],.]+$/g, "").trim();
    if (!t || HEADERS.has(t.toLowerCase())) continue;
    let kind: DncKind | null = null;
    let value = "";
    if (/linkedin\.com\//i.test(t)) { kind = "linkedin"; value = cleanLinkedin(t) || cleanLinkedinProfileInput(t); }
    else if (t.includes("@") && !t.startsWith("@")) { kind = "email"; value = cleanEmail(t); }
    else { kind = "domain"; value = /\./.test(t) ? cleanDomain(t.replace(/^@/, "")) : ""; }
    if (!value) { if (invalid.length < 50) invalid.push(t.slice(0, 80)); counts.domain += 0; continue; }
    const key = `${kind}:${value}`;
    if (seen.has(key)) { duplicates++; continue; }
    seen.add(key);
    entries.push({ kind: kind!, value });
    counts[kind!]++;
  }
  return { entries, invalid, counts, duplicates };
}
