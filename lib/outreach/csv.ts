// CSV and link-list import. Reads quoted fields, maps common header names, and neutralises spreadsheet formulas on the way out.

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === "," || c === ";" || c === "\t") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some((x) => x.trim())) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

const HEADERS: Record<string, string> = {
  email: "email", "e-mail": "email", "email address": "email", mail: "email",
  "full name": "fullName", name: "fullName", "profile name": "fullName",
  "first name": "firstName", firstname: "firstName", first: "firstName", "given name": "firstName",
  "last name": "lastName", lastname: "lastName", last: "lastName", surname: "lastName", "family name": "lastName",
  company: "company", "company name": "company", organization: "company", organisation: "company",
  website: "domain", domain: "domain", "company domain": "domain", url: "domain",
  title: "title", "job title": "title", position: "title", role: "title",
  phone: "phone", "phone number": "phone", mobile: "phone",
  linkedin: "linkedin", "linkedin url": "linkedin", "linkedin profile": "linkedin", "profile url": "linkedin",
  tags: "tags",
  "management level": "managementLevel", seniority: "managementLevel", level: "managementLevel",
  department: "department", industry: "industry", sector: "industry",
  location: "location", city: "location", country: "location", headquarters: "location",
  skills: "skills", "company size": "companySize", employees: "companySize", size: "companySize", "number of employees": "companySize",
  revenue: "revenue", "annual revenue": "revenue", specialities: "specialities", specialties: "specialities",
  founded: "founded", "year founded": "founded", "founded year": "founded",
};

export interface Mapped { rows: Record<string, unknown>[]; unmapped: string[] }

export function mapRows(table: string[][]): Mapped {
  if (!table.length) return { rows: [], unmapped: [] };
  const head = table[0].map((h) => h.trim().toLowerCase());
  const cols = head.map((h) => HEADERS[h] ?? "");
  const hasHeader = cols.some(Boolean);
  const unmapped = hasHeader ? table[0].filter((_, i) => !cols[i]).map((h) => h.trim()).filter(Boolean) : [];
  // No recognisable header: treat a one-column file as emails or LinkedIn links.
  const body = hasHeader ? table.slice(1) : table;
  const rows = body.map((r) => {
    const o: Record<string, unknown> = {};
    if (hasHeader) r.forEach((v, i) => { if (cols[i] && v.trim()) o[cols[i]] = ["tags", "skills", "specialities"].includes(cols[i]) ? v.split(/[|;]/).map((t) => t.trim()) : v.trim(); });
    else for (const v of r) { if (/linkedin\.com\/in\//i.test(v)) o.linkedin = v.trim(); else if (/@/.test(v)) o.email = v.trim(); }
    if (typeof o.fullName === "string" && !o.firstName) { const [first, ...rest] = o.fullName.replace(/,.*$/, "").split(/\s+/); o.firstName = first; o.lastName = o.lastName || rest.join(" "); }
    delete o.fullName;
    return o;
  });
  return { rows, unmapped };
}

/** Text a spreadsheet would run as a formula starts with = + - @; prefix it so exports are safe to open. */
export const safeCell = (v: string): string => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
export const toCsv = (rows: string[][]): string => rows.map((r) => r.map((v) => `"${safeCell(String(v ?? "")).replace(/"/g, '""')}"`).join(",")).join("\r\n");

export const MAX_LINES = 100_000;
const EMAIL = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;

/** Every address in some text (any column, any separator), lower-cased and de-duplicated, at most MAX_LINES of them. */
export function extractEmails(text: string): { emails: string[]; lines: number } {
  const seen = new Set<string>();
  for (const m of text.match(EMAIL) ?? []) { const e = m.toLowerCase().replace(/[.'-]+$/, ""); if (e.includes("@")) seen.add(e); if (seen.size >= MAX_LINES) break; }
  return { emails: [...seen], lines: text.split(/\r?\n/).filter(Boolean).length };
}
