// The LinkedIn database: people and companies captured from LinkedIn with the browser extension, kept per workspace and searched
// with the Outreach filters. The real home is the InsForge table `linkedin_records` (migrations/012_linkedin_records.sql), where every
// filter is a column and the search is SQL. Until that table exists, and on a machine with no InsForge keys, the same records are
// kept in the workspace's Outreach document and filtered in code; the moment the table appears they are moved into it.
// Nothing is shared between workspaces: every query is scoped to the caller's workspace.

import { createAdminClient } from "@insforge/sdk";
import { cleanLinkedin, cleanLinkedinCompany, cleanText, cleanDomain, newId } from "./model";
import { inferDepartment, inferLevel, linkedinSize, matchIndustry, type Filters } from "./search";
import { placeNames } from "./place-names";
import { currentWorkspace } from "@/lib/workspace-context";
import { load, mutate } from "./store";

export interface LiRecord {
  id: string;
  kind: "person" | "company";
  url: string;
  firstName: string; lastName: string; headline: string; title: string;
  company: string; domain: string; location: string; industry: string;
  managementLevel: string; department: string; companySize: string;
  revenue?: number; founded?: number;
  skills: string[]; specialities: string[];
  /** Found by the email finder or revealed by the owner. Never read from LinkedIn. */
  email: string; emailStatus: string; phone: string; phoneSource: string; source: string;
  capturedAt: number; updatedAt: number;
}

export const wsKey = (): string => currentWorkspace() ?? "agency";
const bar = (a: string[]): string => a.join("|");
const unbar = (s: unknown): string[] => (typeof s === "string" ? s.split("|").map((x) => x.trim()).filter(Boolean) : []);
const num = (v: unknown): number | undefined => { const n = Number(v); return v === null || v === undefined || v === "" || !Number.isFinite(n) ? undefined : n; };

// ── Building records from what the extension sent ────────────────────────────

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
const list = (v: unknown, n = 12): string[] => (typeof v === "string" ? v.split(/[,;|]/) : Array.isArray(v) ? v : []).map((x) => cleanText(x, 40)).filter(Boolean).slice(0, n);

export function buildPerson(raw: Record<string, unknown>, now: number): LiRecord | null {
  const url = cleanLinkedin(raw.url);
  const name = cleanText(raw.name, 100);
  if (!url || !name) return null;
  const [first, ...rest] = name.replace(/,.*$/, "").split(" ");
  const headline = cleanText(raw.headline, 160);
  const at = /\s+(?:at|@|\|)\s+(.+)$/i.exec(headline);
  const title = cleanText(raw.title, 100) || (at ? cleanText(headline.slice(0, at.index), 100) : headline);
  const serp = raw.source === "google-serp"; // read from a Google result's title and description, so an email or phone there was public text
  const email = serp && typeof raw.email === "string" && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(raw.email) ? raw.email.toLowerCase().slice(0, 120) : "";
  const phone = serp && typeof raw.phone === "string" && /^\+\d{8,15}$/.test(raw.phone) ? raw.phone : "";
  return {
    id: newId("li"), kind: "person", url, firstName: first ?? "", lastName: rest.join(" "), headline, title,
    company: cleanText(raw.company, 100) || (at ? cleanText(at[1], 100) : ""), domain: "", location: cleanText(raw.location, 100), industry: "",
    managementLevel: inferLevel(title), department: inferDepartment(title), companySize: "", skills: list(raw.skills), specialities: [], email, emailStatus: "unknown", phone, phoneSource: phone ? "google-serp" : "", source: serp ? "google-serp" : "extension", capturedAt: now, updatedAt: now,
  };
}

export function buildCompany(raw: Record<string, unknown>, now: number): LiRecord | null {
  const url = cleanLinkedinCompany(raw.url);
  const name = cleanText(raw.name, 100);
  if (!url || !name) return null;
  const founded = Number(raw.founded);
  return {
    id: newId("li"), kind: "company", url, firstName: "", lastName: "", headline: "", title: "", company: name, domain: cleanDomain(raw.website), location: cleanText(raw.location, 100),
    industry: matchIndustry(cleanText(raw.industry, 120)), managementLevel: "", department: "", companySize: linkedinSize(cleanText(raw.size, 40)),
    founded: Number.isInteger(founded) && founded >= 1800 && founded <= 2100 ? founded : undefined, skills: [], specialities: list(raw.specialities), email: "", emailStatus: "unknown", phone: "", phoneSource: "", source: "extension", capturedAt: now, updatedAt: now,
  };
}

/** A saved prospect (captured earlier) as a record, so existing captures can be moved into the database. */
export function fromProspect(p: { email?: string; emailStatus?: string; phone?: string; firstName: string; lastName: string; title: string; company: string; domain: string; linkedin: string; location?: string; industry?: string; companySize?: string; founded?: number; skills?: string[]; specialities?: string[]; managementLevel?: string; department?: string; revenue?: number; tags: string[] }, now: number): LiRecord | null {
  const person = Boolean(p.linkedin);
  if (!person && !p.tags.includes("linkedin-company")) return null;
  if (!person && !p.company) return null;
  return {
    id: newId("li"), kind: person ? "person" : "company", url: person ? p.linkedin : `https://www.linkedin.com/company/${slug(p.company) || "unknown"}`,
    firstName: p.firstName, lastName: p.lastName, headline: "", title: p.title, company: p.company, domain: p.domain, location: p.location ?? "", industry: p.industry ?? "",
    managementLevel: p.managementLevel || (person ? inferLevel(p.title) : ""), department: person ? inferDepartment(p.title) : "", companySize: p.companySize ?? "",
    revenue: p.revenue, founded: p.founded, skills: p.skills ?? [], specialities: p.specialities ?? [], email: p.email ?? "", emailStatus: p.emailStatus ?? "unknown", phone: p.phone ?? "", phoneSource: "", source: "list", capturedAt: now, updatedAt: now,
  };
}

/** Newer values win where they say something; older ones stay where the new capture was blank. */
export function mergeRecord(old: LiRecord, nw: LiRecord): LiRecord {
  const pick = (a: string, b: string) => (b ? b : a);
  const union = (a: string[], b: string[]) => [...new Map([...a, ...b].map((x) => [x.toLowerCase(), x])).values()].slice(0, 20);
  return {
    ...old, firstName: pick(old.firstName, nw.firstName), lastName: pick(old.lastName, nw.lastName), headline: pick(old.headline, nw.headline), title: pick(old.title, nw.title),
    company: pick(old.company, nw.company), domain: pick(old.domain, nw.domain), location: pick(old.location, nw.location), industry: pick(old.industry, nw.industry),
    managementLevel: pick(old.managementLevel, nw.managementLevel), department: pick(old.department, nw.department), companySize: pick(old.companySize, nw.companySize),
    revenue: nw.revenue ?? old.revenue, founded: nw.founded ?? old.founded, skills: union(old.skills, nw.skills), specialities: union(old.specialities, nw.specialities),
    email: pick(old.email, nw.email), emailStatus: nw.email ? nw.emailStatus : old.emailStatus, phone: pick(old.phone, nw.phone), phoneSource: nw.phone ? nw.phoneSource : old.phoneSource, source: old.source || nw.source, updatedAt: nw.updatedAt,
  };
}

// ── Row mapping ──────────────────────────────────────────────────────────────

interface Row {
  id: string; workspace: string; kind: string; linkedin_url: string; first_name: string; last_name: string; headline: string; title: string; company: string; domain: string;
  location: string; industry: string; management_level: string; department: string; company_size: string; revenue: number | null; founded: number | null;
  skills: string; specialities: string; email: string; email_status: string; phone: string; phone_source: string; source: string; captured_at: number; updated_at: number;
}
export const toRow = (r: LiRecord, ws: string): Row => ({
  id: r.id, workspace: ws, kind: r.kind, linkedin_url: r.url, first_name: r.firstName, last_name: r.lastName, headline: r.headline, title: r.title, company: r.company, domain: r.domain,
  location: r.location, industry: r.industry, management_level: r.managementLevel, department: r.department, company_size: r.companySize, revenue: r.revenue ?? null, founded: r.founded ?? null,
  skills: bar(r.skills), specialities: bar(r.specialities), email: r.email, email_status: r.emailStatus, phone: r.phone, phone_source: r.phoneSource, source: r.source, captured_at: r.capturedAt, updated_at: r.updatedAt,
});
export const fromRow = (w: Row): LiRecord => ({
  id: w.id, kind: w.kind === "company" ? "company" : "person", url: w.linkedin_url, firstName: w.first_name ?? "", lastName: w.last_name ?? "", headline: w.headline ?? "", title: w.title ?? "",
  company: w.company ?? "", domain: w.domain ?? "", location: w.location ?? "", industry: w.industry ?? "", managementLevel: w.management_level ?? "", department: w.department ?? "", companySize: w.company_size ?? "",
  revenue: num(w.revenue), founded: num(w.founded), skills: unbar(w.skills), specialities: unbar(w.specialities), email: w.email ?? "", emailStatus: w.email_status ?? "unknown", phone: w.phone ?? "", phoneSource: w.phone_source ?? "", source: w.source ?? "extension", capturedAt: Number(w.captured_at) || 0, updatedAt: Number(w.updated_at) || 0,
});

// ── The filters, once as SQL and once in code (they must agree) ──────────────

const ALIASES: Record<string, string[]> = { us: ["united states", "usa", "america"], "u.s.": ["united states", "usa", "america"], "united states": ["united states", "usa", "america"], usa: ["usa", "united states"], uk: ["united kingdom", "england", "britain"], "united kingdom": ["united kingdom", "england"], uae: ["uae", "emirates", "dubai", "abu dhabi"] };
/** Place names to look for: the place itself plus common spellings. Short fragments are dropped ("us" would match "Austin"). */
export const locationTerms = (places: string[]): string[] => [...new Set(places.flatMap((p) => ALIASES[p.trim().toLowerCase()] ?? placeNames(p)).filter((t) => t.length >= 3))];

/** A term that is safe inside a PostgREST filter expression (no commas, brackets, wildcards or quotes). */
export const safeTerm = (t: string): string => t.replace(/[,()*%\\"'`:]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);

export interface Q {
  eq(col: string, v: string): Q; in(col: string, v: string[]): Q; ilike(col: string, v: string): Q; gte(col: string, v: number): Q; lte(col: string, v: number): Q; or(expr: string): Q;
}
/** A space inside an `or(...)` value makes the database refuse the whole filter ("failed to parse filter"), so the words of a term are joined
 *  by a wildcard: "Digital Marketer" matches "Digital Marketer", "Digital Marketing Manager" is not matched, "Digital & Marketer" is. */
const gap = (t: string): string => t.trim().replace(/\s+/g, "*");
const anyOf = (cols: string[], terms: string[]): string => terms.flatMap((t) => cols.map((c) => `${c}.ilike.*${gap(t)}*`)).join(",");

const STOP_WORDS = new Set(["of", "the", "in", "and", "&", "for", "at"]);

export function applyFilters<T extends Q>(q: T, f: Filters, kind: "person" | "company"): T {
  let x: Q = q.eq("kind", kind);
  const groups: string[] = []; // every OR group; sent as ONE or(), because the database refuses a second or() on the same query
  const terms = (a: string[]) => a.map(safeTerm).filter(Boolean);
  if (terms(f.jobTitles).length) groups.push(anyOf(["title", "headline"], terms(f.jobTitles)));
  if (f.levels.length) x = x.in("management_level", f.levels);
  if (f.departments.length) x = x.in("department", f.departments);
  const places = terms(locationTerms(f.locations));
  if (places.length) groups.push(anyOf(["location"], places));
  else if (f.locations.length) x = x.eq("id", "__no_match__"); // a place too short to search for matches nothing, never everything
  if (f.industries.length) x = x.in("industry", f.industries);
  if (terms(f.skills).length) groups.push(anyOf(["skills"], terms(f.skills)));
  if (f.sizes.length) x = x.in("company_size", f.sizes);
  if (f.revenueFrom !== undefined) x = x.gte("revenue", f.revenueFrom);
  if (f.revenueTo !== undefined) x = x.lte("revenue", f.revenueTo);
  if (terms(f.specialities).length) groups.push(anyOf(["specialities"], terms(f.specialities)));
  if (f.foundedFrom !== undefined) x = x.gte("founded", f.foundedFrom);
  if (f.foundedTo !== undefined) x = x.lte("founded", f.foundedTo);
  if (safeTerm(f.company)) groups.push(anyOf(["company", "domain"], [safeTerm(f.company.replace(/^www\./i, ""))]));
  if (safeTerm(f.firstName)) x = x.ilike("first_name", `%${safeTerm(f.firstName)}%`);
  if (safeTerm(f.lastName)) x = x.ilike("last_name", `%${safeTerm(f.lastName)}%`);
  if (groups.length === 1) x = x.or(groups[0]);
  else if (groups.length > 1) x = x.or(`and(${groups.map((g) => `or(${g})`).join(",")})`); // job title AND place AND skills ..., each a list of alternatives
  return x as T;
}

const matchWords = (h: string, words: string[]) => {
  let at = 0;
  for (const w of words) {
    const i = h.indexOf(w, at);
    if (i < 0) return false;
    at = i + w.length;
  }
  return true;
};

/** The same rule as the database's wildcard: the words of a term must appear in that order, with anything between them.
 *  If connecting stop words are present (e.g. "Head of Marketing"), matching without the stop words in order (e.g. "Head Marketing", "Head - Marketing") is also accepted. */
const has = (hay: string, needles: string[]) => !needles.length || needles.some((n) => {
  const words = n.toLowerCase().split(/\s+/).filter(Boolean);
  const h = hay.toLowerCase();
  if (matchWords(h, words)) return true;
  const sig = words.filter((w) => !STOP_WORDS.has(w));
  if (sig.length >= 2 && sig.length !== words.length && matchWords(h, sig)) return true;
  return false;
});
export function matchRecord(r: LiRecord, f: Filters, kind: "person" | "company"): boolean {
  if (r.kind !== kind) return false;
  const t = (a: string[]) => a.map(safeTerm).filter(Boolean);
  if (t(f.jobTitles).length && !(has(r.title, t(f.jobTitles)) && r.title) && !(has(r.headline, t(f.jobTitles)) && r.headline)) return false; // each column on its own, like the database's or()
  if (f.levels.length && !f.levels.includes(r.managementLevel)) return false;
  if (f.departments.length && !f.departments.includes(r.department)) return false;
  const places = t(locationTerms(f.locations));
  if (places.length && !has(r.location, places)) return false;
  if (!places.length && f.locations.length) return false;
  if (f.industries.length && !f.industries.includes(r.industry)) return false;
  if (t(f.skills).length && !has(bar(r.skills), t(f.skills))) return false;
  if (f.sizes.length && !f.sizes.includes(r.companySize)) return false;
  if (f.revenueFrom !== undefined && !(r.revenue !== undefined && r.revenue >= f.revenueFrom)) return false;
  if (f.revenueTo !== undefined && !(r.revenue !== undefined && r.revenue <= f.revenueTo)) return false;
  if (t(f.specialities).length && !has(bar(r.specialities), t(f.specialities))) return false;
  if (f.foundedFrom !== undefined && !(r.founded !== undefined && r.founded >= f.foundedFrom)) return false;
  if (f.foundedTo !== undefined && !(r.founded !== undefined && r.founded <= f.foundedTo)) return false;
  if (safeTerm(f.company) && !has(`${r.company} ${r.domain}`, [safeTerm(f.company.replace(/^www\./i, ""))])) return false;
  if (safeTerm(f.firstName) && !r.firstName.toLowerCase().includes(safeTerm(f.firstName).toLowerCase())) return false;
  if (safeTerm(f.lastName) && !r.lastName.toLowerCase().includes(safeTerm(f.lastName).toLowerCase())) return false;
  return true;
}

// ── Two homes for the same records ───────────────────────────────────────────

export interface Repo {
  readonly backend: "database" | "document";
  upsert(recs: LiRecord[]): Promise<{ added: number; updated: number }>;
  byIds(ids: string[]): Promise<LiRecord[]>;
  /** The saved records with these profile links. */
  byUrls(urls: string[]): Promise<LiRecord[]>;
  search(kind: "person" | "company", f: Filters, page: number, size: number): Promise<{ total: number; rows: LiRecord[] }>;
  counts(): Promise<{ people: number; companies: number }>;
  companyFor(name: string, domain: string): Promise<LiRecord | null>;
  peopleAt(name: string, domain: string): Promise<LiRecord[]>;
  remove(ids: string[]): Promise<number>;
  /** Erase everything about a person: by profile link and/or email. */
  removeWhere(w: { url?: string; email?: string }): Promise<number>;
}

const newestFirst = (a: LiRecord, b: LiRecord) => b.capturedAt - a.capturedAt || (a.id < b.id ? 1 : -1);

/** Records kept in the workspace's Outreach document (used until the InsForge table exists). */
export const docRepo: Repo = {
  backend: "document",
  async upsert(recs) {
    return mutate((db) => {
      let added = 0, updated = 0;
      for (const r of recs) {
        const i = db.linkedin.findIndex((x) => x.url === r.url);
        if (i >= 0) { db.linkedin[i] = mergeRecord(db.linkedin[i], r); updated++; } else { db.linkedin.push(r); added++; }
      }
      return { added, updated };
    });
  },
  async byIds(ids) { return load().linkedin.filter((r) => ids.includes(r.id)); },
  async byUrls(urls) { const want = new Set(urls); return load().linkedin.filter((r) => want.has(r.url)); },
  async search(kind, f, page, size) {
    const all = load().linkedin.filter((r) => matchRecord(r, f, kind)).sort(newestFirst);
    return { total: all.length, rows: all.slice(page * size, (page + 1) * size) };
  },
  async counts() { const l = load().linkedin; return { people: l.filter((r) => r.kind === "person").length, companies: l.filter((r) => r.kind === "company").length }; },
  async companyFor(name, domain) { return load().linkedin.find((r) => r.kind === "company" && ((domain && r.domain === domain) || r.company.toLowerCase() === name.toLowerCase())) ?? null; },
  async peopleAt(name, domain) { return load().linkedin.filter((r) => r.kind === "person" && ((domain && r.domain === domain) || (name && r.company.toLowerCase() === name.toLowerCase()))); },
  async remove(ids) { return mutate((db) => { const n = db.linkedin.length; db.linkedin = db.linkedin.filter((r) => !ids.includes(r.id)); return n - db.linkedin.length; }); },
  async removeWhere(w) { return mutate((db) => { const n = db.linkedin.length; db.linkedin = db.linkedin.filter((r) => !((w.url && r.url === w.url) || (w.email && r.email && r.email.toLowerCase() === w.email.toLowerCase()))); return n - db.linkedin.length; }); },
};

const TABLE = "linkedin_records";
const client = () => createAdminClient({ baseUrl: process.env.INSFORGE_URL!, apiKey: process.env.INSFORGE_API_KEY! }).database;
const fail = (error: unknown): never => { throw new Error(String((error as { message?: unknown } | null)?.message ?? error)); };
const chunk = <T,>(a: T[], n: number): T[][] => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, (i + 1) * n));

/** Records kept in the InsForge table, always scoped to one workspace. */
export function dbRepo(ws: string): Repo {
  const q = () => client().from(TABLE);
  const rows = (d: unknown): LiRecord[] => ((d ?? []) as Row[]).map(fromRow);
  return {
    backend: "database",
    async upsert(recs) {
      let added = 0, updated = 0;
      for (const group of chunk(recs, 100)) {
        const { data, error } = await q().select("*").eq("workspace", ws).in("linkedin_url", group.map((r) => r.url)).limit(group.length);
        if (error) fail(error);
        const have = new Map(rows(data).map((r) => [r.url, r]));
        const fresh: Row[] = [];
        for (const r of group) {
          const old = have.get(r.url);
          if (!old) { fresh.push(toRow(r, ws)); continue; }
          const m = toRow(mergeRecord(old, r), ws);
          const { error: e2 } = await q().update(m).eq("workspace", ws).eq("id", old.id);
          if (e2) fail(e2);
          updated++;
        }
        if (fresh.length) { const { error: e3 } = await q().insert(fresh); if (e3) fail(e3); added += fresh.length; }
      }
      return { added, updated };
    },
    async byIds(ids) {
      const out: LiRecord[] = [];
      for (const g of chunk(ids, 100)) { const { data, error } = await q().select("*").eq("workspace", ws).in("id", g).limit(g.length); if (error) fail(error); out.push(...rows(data)); }
      return out;
    },
    async byUrls(urls) {
      const out: LiRecord[] = [];
      for (const g of chunk(urls, 100)) { const { data, error } = await q().select("*").eq("workspace", ws).in("linkedin_url", g).limit(g.length); if (error) fail(error); out.push(...rows(data)); }
      return out;
    },
    async search(kind, f, page, size) {
      const base = q().select("*", { count: "exact" }).eq("workspace", ws) as unknown as Q;
      const { data, error, count } = await (applyFilters(base, f, kind) as unknown as { order(c: string, o: { ascending: boolean }): { order(c: string, o: { ascending: boolean }): { range(a: number, b: number): Promise<{ data: unknown; error: unknown; count: number | null }> } } })
        .order("captured_at", { ascending: false }).order("id", { ascending: false }).range(page * size, (page + 1) * size - 1);
      if (error) fail(error);
      return { total: count ?? rows(data).length, rows: rows(data) };
    },
    async counts() {
      const one = async (kind: string) => { const { count, error } = await q().select("id", { count: "exact" }).eq("workspace", ws).eq("kind", kind).limit(1); if (error) fail(error); return count ?? 0; };
      return { people: await one("person"), companies: await one("company") };
    },
    async companyFor(name, domain) {
      const terms = [domain ? `domain.eq.${safeTerm(domain)}` : "", name ? `company.ilike.${gap(safeTerm(name))}` : ""].filter(Boolean).join(",");
      if (!terms) return null;
      const { data, error } = await q().select("*").eq("workspace", ws).eq("kind", "company").or(terms).limit(1);
      if (error) fail(error);
      return rows(data)[0] ?? null;
    },
    async peopleAt(name, domain) {
      const terms = [domain ? `domain.eq.${safeTerm(domain)}` : "", name ? `company.ilike.${gap(safeTerm(name))}` : ""].filter(Boolean).join(",");
      if (!terms) return [];
      const { data, error } = await q().select("*").eq("workspace", ws).eq("kind", "person").or(terms).limit(500);
      if (error) fail(error);
      return rows(data);
    },
    async remove(ids) {
      let n = 0;
      for (const g of chunk(ids, 100)) { const { error } = await q().delete().eq("workspace", ws).in("id", g); if (error) fail(error); n += g.length; }
      return n;
    },
    async removeWhere(w) {
      let n = 0;
      if (w.url) { const { data, error } = await q().delete().eq("workspace", ws).eq("linkedin_url", w.url).select("id"); if (error) fail(error); n += ((data ?? []) as unknown[]).length; }
      if (w.email) { const { data, error } = await q().delete().eq("workspace", ws).ilike("email", w.email.replace(/[%_]/g, " ")).select("id"); if (error) fail(error); n += ((data ?? []) as unknown[]).length; }
      return n;
    },
  };
}

// ── Choosing the home ────────────────────────────────────────────────────────

const configured = (): boolean => !!(process.env.INSFORGE_URL && process.env.INSFORGE_API_KEY) && !process.env.VITEST && process.env.NODE_ENV !== "test";
const RECHECK_MS = 5 * 60_000;
let probe: { ok: boolean; at: number } | null = null;

async function tableReady(): Promise<boolean> {
  try { const { error } = await client().from(TABLE).select("id").limit(1); return !error; } catch { return false; }
}

/** The InsForge table when it exists, the document otherwise. When the table appears, records kept in the document are moved into it. */
export async function repo(): Promise<Repo> {
  if (!configured()) return docRepo;
  if (!(probe?.ok) ) {
    if (probe && Date.now() - probe.at < RECHECK_MS) return docRepo;
    const ok = await tableReady();
    probe = { ok, at: Date.now() };
    if (!ok) { console.warn("[outreach] The InsForge table linkedin_records doesn't exist yet. Run migrations/012_linkedin_records.sql. Using the Outreach document meanwhile."); return docRepo; }
  }
  const mine = dbRepo(wsKey());
  const legacy = load().linkedin;
  if (legacy.length) { await mine.upsert(legacy); mutate((db) => { db.linkedin = []; }); }
  return mine;
}

