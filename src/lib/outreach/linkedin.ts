// What the Outreach routes do with the LinkedIn database: save captures (and share company facts with the people who work there),
// search with the filters, copy chosen records into a list as prospects, delete, and move earlier captures in.
import { cleanFilters, isEmpty } from "./search";
import { cleanText, newId, type Prospect } from "./model";
import { load, mutate } from "./store";
import type { Db } from "./engine";
import { fromProspect, mergeRecord, repo, wsKey, type LiRecord } from "./linkedin-db";
import { findVerified } from "./verify";
import { tombaConfig, tombaFallback } from "./tomba";
import { mxProbe, probeEnabled, type Probe } from "./smtp-probe";
import { lookupPhone, phoneConfigured } from "./phone";
import { cleanDomain } from "./model";
import { toCsv } from "./csv";
import { aiSearchUsage } from "./extras";
import { googleUsage, serpProvider } from "./serp-provider";
import { brightConfig, brightProfiles } from "./brightdata";
import { creditsFor } from "@/lib/credits/meter";
import { currentWorkspace } from "@/lib/workspace-context";

type Fail = { ok: false; error: string; status: number };
const fail = (status: number, error: string): Fail => ({ ok: false, error, status });
export const LI_PAGE = 50;

const facts = (c: LiRecord) => ({ industry: c.industry, companySize: c.companySize, founded: c.founded, domain: c.domain, specialities: c.specialities, revenue: c.revenue });

/** People who work at a company take its facts where they have none, and a new person takes the facts of a company already saved. */
function shareFacts(person: LiRecord, company: LiRecord): LiRecord | null {
  const f = facts(company);
  const next: LiRecord = { ...person, industry: person.industry || f.industry, companySize: person.companySize || f.companySize, founded: person.founded ?? f.founded, domain: person.domain || f.domain, revenue: person.revenue ?? f.revenue };
  return JSON.stringify(next) === JSON.stringify(person) ? null : next;
}

export async function captureToDatabase(recs: LiRecord[]): Promise<{ ok: true; backend: string; added: number; updated: number } | Fail> {
  if (!recs.length) return { ok: true, backend: (await repo()).backend, added: 0, updated: 0 };
  try {
    const r = await repo();
    // Give people the facts of companies already saved before they are written.
    const prepared: LiRecord[] = [];
    for (const rec of recs) {
      if (rec.kind === "person" && rec.company) { const co = await r.companyFor(rec.company, rec.domain); prepared.push(co ? shareFacts(rec, co) ?? rec : rec); } else prepared.push(rec);
    }
    const out = await r.upsert(prepared);
    // And people already saved at a company that was just captured.
    for (const co of prepared.filter((x) => x.kind === "company")) {
      const people = await r.peopleAt(co.company, co.domain);
      const changed = people.map((p) => shareFacts(p, co)).filter((p): p is LiRecord => p !== null).map((p) => ({ ...p, updatedAt: Date.now() }));
      if (changed.length) await r.upsert(changed);
    }
    return { ok: true, backend: r.backend, ...out };
  } catch (e) {
    return fail(502, `Saved to your list, but not to the LinkedIn database: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`);
  }
}

export interface Info { backend: string; people: number; companies: number; credits: number | null; emailPrice: number; phonePrice: number; aiUsed: number; aiLimit: number; smtpProbe: boolean; phoneProvider: boolean; googleSet: boolean; googleUsed: number; googleLimit: number; brightSet: boolean }

export async function status(): Promise<({ ok: true } & Info) | Fail> {
  try {
    const r = await repo();
    const ws = currentWorkspace();
    const email = creditsFor(ws, "outreach-email-find"), phone = creditsFor(ws, "outreach-phone");
    const ai = aiSearchUsage();
    return { ok: true, backend: r.backend, ...(await r.counts()), credits: email.credits, emailPrice: email.price, phonePrice: phone.price, aiUsed: ai.used, aiLimit: ai.limit, smtpProbe: probeEnabled(), phoneProvider: phoneConfigured(), googleSet: serpProvider() !== null, googleUsed: googleUsage().used, googleLimit: googleUsage().limit, brightSet: brightConfig() !== null };
  } catch (e) { return fail(502, `Could not read the LinkedIn database: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`); }
}

export async function search(kindRaw: unknown, filtersRaw: unknown, page: number): Promise<{ ok: true; backend: string; kind: "person" | "company"; total: number; rows: LiRecord[]; empty: boolean } | Fail> {
  const kind = kindRaw === "company" ? "company" : "person";
  const f = cleanFilters(filtersRaw);
  try { const r = await repo(); const out = await r.search(kind, f, Math.max(0, page), LI_PAGE); return { ok: true, backend: r.backend, kind, ...out, empty: isEmpty(f) }; }
  catch (e) { return fail(502, `The LinkedIn database search failed: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`); }
}

export interface SerpRow { id: string; name: string; title: string; company: string; location: string; email: string; phone: string; url: string; capturedAt: number }

/** The people saved from Google results (title and description), newest first, for the results table. Looks through the newest 200 people. */
export async function serpResults(limit = 100): Promise<{ ok: true; rows: SerpRow[]; total: number } | Fail> {
  try {
    const r = await repo();
    const rows: SerpRow[] = [];
    for (let page = 0; page < 4 && rows.length < limit; page++) {
      const got = await r.search("person", cleanFilters({}), page, LI_PAGE);
      for (const x of got.rows) if (x.source === "google-serp") rows.push({ id: x.id, name: `${x.firstName} ${x.lastName}`.trim(), title: x.title || x.headline, company: x.company, location: x.location, email: x.email, phone: x.phone, url: x.url, capturedAt: x.capturedAt });
      if (got.rows.length < LI_PAGE) break;
    }
    return { ok: true, rows: rows.slice(0, limit), total: rows.length };
  } catch (e) { return fail(502, `The results could not be loaded: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`); }
}

/** Turn LinkedIn records into prospects in a list. Anyone already there (same profile link, or same company for company records) is skipped.
 *  `keepTrashed` also counts people the owner trashed from that list, so a search audience never brings them back. */
export function addRecords(db: Db, recs: LiRecord[], listId: string, now: number, keepTrashed = false): { added: number; duplicates: number } {
  const there = db.prospects.filter((p) => p.listId === listId && (keepTrashed || !p.trashedAt));
  const links = new Set(there.map((p) => p.linkedin).filter(Boolean));
  const cos = new Set(there.filter((p) => !p.firstName && !p.linkedin).map((p) => p.domain || p.company.toLowerCase()));
  let added = 0, duplicates = 0;
  for (const r of recs) {
    const company = r.kind === "company";
    if ((!company && links.has(r.url)) || (company && cos.has(r.domain || r.company.toLowerCase()))) { duplicates++; continue; }
    const p: Prospect = {
      id: newId("pr"), listId, firstName: r.firstName, lastName: r.lastName, email: r.email, emailStatus: (r.email ? r.emailStatus : "unknown") as Prospect["emailStatus"], emailNote: "", company: r.company, domain: r.domain, title: r.title, phone: r.phone,
      linkedin: company ? "" : r.url, icebreaker: "", managementLevel: r.managementLevel || undefined, department: r.department || undefined, industry: r.industry || undefined, location: r.location || undefined,
      skills: r.skills.length ? r.skills : undefined, companySize: r.companySize || undefined, revenue: r.revenue, specialities: r.specialities.length ? r.specialities : undefined, founded: r.founded,
      tags: [company ? "linkedin-company" : "linkedin"], basis: db.capture.basis, source: "linkedin-links", addedAt: now,
    };
    db.prospects.push(p);
    (company ? cos : links).add(company ? r.domain || r.company.toLowerCase() : r.url);
    added++;
  }
  return { added, duplicates };
}

/** Copy chosen records into one of the owner's lists as prospects. */
export async function toList(ids: string[], listId: string, now = Date.now()): Promise<{ ok: true; added: number; duplicates: number } | Fail> {
  if (!load().lists.some((l) => l.id === listId)) return fail(404, "List not found.");
  let recs: LiRecord[];
  try { recs = await (await repo()).byIds(ids.slice(0, 500)); } catch (e) { return fail(502, `Could not read the LinkedIn database: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`); }
  return mutate((db) => ({ ok: true as const, ...addRecords(db, recs, listId, now) }));
}

/**
 * A campaign whose first trigger is a saved LinkedIn search: bring everyone who matches the search now into the campaign's audience list
 * (never twice, never anyone the owner trashed from it). Run when the campaign is saved or launched and on every scheduled pass, so people
 * captured later join on their own. They arrive with the reason for contact set under LinkedIn capture; without one they are skipped, not mailed.
 */
export async function syncAudience(campaignId: string, now = Date.now()): Promise<{ ok: true; added: number; matches: number } | Fail> {
  const c = load().campaigns.find((x) => x.id === campaignId);
  if (!c?.trigger) return { ok: true, added: 0, matches: 0 };
  const saved = load().searches.find((x) => x.id === c.trigger!.searchId);
  if (!saved) return fail(404, "The saved search for this campaign was deleted. Pick another audience.");
  try {
    const r = await repo();
    const recs: LiRecord[] = [];
    let total = 0;
    for (let page = 0; page < 4; page++) { const got = await r.search("person", saved.filters, page, 500); total = got.total; recs.push(...got.rows); if (got.rows.length < 500) break; }
    const out = mutate((db) => (db.lists.some((l) => l.id === c.trigger!.listId) ? addRecords(db, recs, c.trigger!.listId, now, true) : { added: 0, duplicates: 0 }));
    return { ok: true, added: out.added, matches: total };
  } catch (e) { return fail(502, `Could not read the LinkedIn database: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`); }
}

/** How many people each saved LinkedIn search matches right now (for the picker). */
export async function searchCounts(): Promise<{ ok: true; counts: Record<string, number> } | Fail> {
  const counts: Record<string, number> = {};
  try {
    const r = await repo();
    for (const s of load().searches.filter((x) => x.kind === "people").slice(0, 20)) counts[s.id] = (await r.search("person", s.filters, 0, 1)).total;
    return { ok: true, counts };
  } catch (e) { return fail(502, `Could not read the LinkedIn database: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`); }
}

export async function remove(ids: string[]): Promise<{ ok: true; removed: number } | Fail> {
  try { return { ok: true, removed: await (await repo()).remove(ids.slice(0, 500)) }; } catch (e) { return fail(502, `Could not delete: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`); }
}

/** Move captures made before the database existed (people and companies saved from LinkedIn into lists) into it. */
export async function backfill(now = Date.now()): Promise<{ ok: true; found: number; added: number; updated: number } | Fail> {
  const recs = load().prospects.filter((p) => !p.trashedAt).map((p) => fromProspect(p, now)).filter((r): r is LiRecord => r !== null);
  if (!recs.length) return { ok: true, found: 0, added: 0, updated: 0 };
  const out = await captureToDatabase(recs);
  return out.ok ? { ok: true, found: recs.length, added: out.added, updated: out.updated } : out;
}

export { cleanText, mergeRecord };

// ── Reveal an email or phone (credits) ───────────────────────────────────────

export type RevealMeter = (tool: string, fn: () => Promise<unknown>) => Promise<{ ok: true } | { ok: false; status: number; error: string }>;

/**
 * Plan 3.3 / 3.4. Email: patterns, MX and (when the server is allowed to) an SMTP probe from the person's name and company website.
 * Phone: the licensed provider, if one is configured. Credits are charged only when something is actually found: a confirmed-valid
 * email, or a phone number. An unconfirmed guess is shown for free, labelled as a guess. Emails and phones are never read from LinkedIn.
 */
export async function reveal(id: string, what: unknown, domainRaw: unknown, meter: RevealMeter, deps: { probe?: Probe; phone?: typeof lookupPhone; mx?: import("./verify").MxLookup; tomba?: typeof tombaFallback | null } = {}): Promise<{ ok: true; record: LiRecord; charged: boolean; note: string } | Fail> {
  if (what !== "email" && what !== "phone") return fail(400, "Reveal an email or a phone.");
  let r;
  try { r = await repo(); } catch (e) { return fail(502, `Could not read the LinkedIn database: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`); }
  const rec = (await r.byIds([id]))[0];
  if (!rec || rec.kind !== "person") return fail(404, "Person not found.");
  const save = async (next: LiRecord) => { await r.upsert([{ ...next, updatedAt: Date.now() }]); return (await r.byIds([id]))[0] ?? next; };

  if (what === "email") {
    if (rec.email) return { ok: true, record: rec, charged: false, note: "Already revealed." };
    const domain = cleanDomain(domainRaw) || rec.domain;
    if (!domain) return fail(422, "Add the company's website first: capture its LinkedIn company page, or type the website.");
    const probe = deps.probe ?? (probeEnabled() ? mxProbe : undefined);
    const first = await findVerified(rec.firstName, rec.lastName, domain, { mx: deps.mx, probe });
    let { found } = first;
    let note = first.note;
    // Nothing confirmed here (no address, or only a guess): ask Tomba.
    const tomba = deps.tomba ?? (tombaConfig() ? tombaFallback : null);
    if (tomba && (!found || found.status !== "valid")) {
      const t = await tomba(rec.firstName, rec.lastName, domain, { mx: deps.mx, probe });
      if (t.found) found = { email: t.found.email, status: t.found.status, note: t.found.note, alternatives: found?.alternatives ?? [] };
      else if (t.error && !found) note = `${note} ${t.error}`.trim();
    }
    if (!found) return fail(404, note || "No email found.");
    if (found.status === "valid") {
      const paid = await meter("outreach-email-find", async () => found);
      if (!paid.ok) return fail(paid.status, paid.error);
    }
    const saved = await save({ ...rec, domain, email: found.email, emailStatus: found.status });
    return { ok: true, record: saved, charged: found.status === "valid", note: found.status === "valid" ? found.note : `${found.note} Not charged: it isn't confirmed.` };
  }

  if (rec.phone) return { ok: true, record: rec, charged: false, note: "Already revealed." };
  if (!phoneConfigured() && !deps.phone) return fail(422, "No phone data provider is set up on this server (PHONE_PROVIDER_URL and PHONE_PROVIDER_KEY).");
  const got = await (deps.phone ?? lookupPhone)({ linkedin_url: rec.url, email: rec.email, full_name: `${rec.firstName} ${rec.lastName}`.trim(), company: rec.company });
  if (!got.phone) return fail(404, got.why || "No phone number found.");
  const paid = await meter("outreach-phone", async () => got.phone);
  if (!paid.ok) return fail(paid.status, paid.error);
  return { ok: true, record: await save({ ...rec, phone: got.phone, phoneSource: "provider" }), charged: true, note: "" };
}

/** Fills in saved people from Bright Data's public LinkedIn profile data (job title, company, place, skills). Up to 5 at a time; charged once per
 *  call, and only when Bright Data returned something. Existing values are replaced only by non-empty new ones. */
export async function enrich(ids: string[], meter: RevealMeter, deps: { fetchImpl?: typeof fetch } = {}): Promise<{ ok: true; updated: number; note: string } | Fail> {
  const cfg = brightConfig();
  if (!cfg) return fail(422, "Bright Data isn't set up. Add its API key on the Bright Data connector (Admin > AI Agents > Shared connector library).");
  let r;
  try { r = await repo(); } catch (e) { return fail(502, `Could not read the LinkedIn database: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`); }
  const people = (await r.byIds(ids.slice(0, 5))).filter((x) => x.kind === "person");
  if (!people.length) return fail(400, "Select people to look up (up to 5 at a time).");
  const got = await brightProfiles(cfg, people.map((x) => x.url), deps.fetchImpl);
  if (!got.ok) return fail(502, got.error);
  if (!got.profiles.length) return { ok: true, updated: 0, note: "Bright Data returned no profile data for these people. Nothing was charged." };
  const paid = await meter("outreach-ai", async () => got.profiles.length);
  if (!paid.ok) return fail(paid.status, paid.error);
  const byUrl = new Map(got.profiles.map((p) => [p.url.replace(/\/+$/, "").toLowerCase(), p]));
  const next: LiRecord[] = [];
  for (const rec of people) {
    const p = byUrl.get(rec.url.replace(/\/+$/, "").toLowerCase());
    if (!p) continue;
    const merged = { ...rec, headline: p.headline || rec.headline, title: p.title || rec.title, company: p.company || rec.company, location: p.location || rec.location, skills: p.skills.length ? [...new Set([...rec.skills, ...p.skills])].slice(0, 20) : rec.skills, updatedAt: Date.now() };
    next.push(merged);
  }
  if (next.length) await r.upsert(next);
  return { ok: true, updated: next.length, note: `Updated ${next.length} from Bright Data.` };
}

// ── Opt-out and erase (plan: /api/suppress) ──────────────────────────────────

/** Erase everything about a person: the LinkedIn database record, and any prospect in a list with that profile link or email. */
export async function erase(w: { url?: string; email?: string }): Promise<{ ok: true; records: number; prospects: number } | Fail> {
  const url = w.url ? cleanLinkedinUrl(w.url) : "", email = (w.email ?? "").trim().toLowerCase();
  if (!url && !email) return fail(400, "Give a profile link or an email.");
  let records = 0;
  try { records = await (await repo()).removeWhere({ url: url || undefined, email: email || undefined }); } catch (e) { return fail(502, `Could not erase from the LinkedIn database: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`); }
  const prospects = mutate((db) => { const n = db.prospects.length; db.prospects = db.prospects.filter((p) => !((url && p.linkedin === url) || (email && p.email === email))); return n - db.prospects.length; });
  return { ok: true, records, prospects };
}
import { cleanLinkedin as cleanLinkedinUrl } from "./model";

// ── CSV export ───────────────────────────────────────────────────────────────

export async function exportCsv(kindRaw: unknown, filtersRaw: unknown): Promise<string> {
  const kind = kindRaw === "company" ? "company" : "person";
  const f = cleanFilters(filtersRaw);
  const r = await repo();
  const out: LiRecord[] = [];
  for (let page = 0; page < 10; page++) { const got = await r.search(kind, f, page, 500); out.push(...got.rows); if (got.rows.length < 500) break; }
  const head = ["LinkedIn URL", "Full name", "Headline", "Title", "Company", "Company domain", "Location", "Industry", "Seniority", "Department", "Company size", "Email", "Email status", "Phone", "Phone source", "Source", "Captured at"];
  return toCsv([head, ...out.map((x) => [x.url, kind === "person" ? `${x.firstName} ${x.lastName}`.trim() : x.company, x.headline, x.title, x.company, x.domain, x.location, x.industry, x.managementLevel, x.department, x.companySize, x.email, x.emailStatus, x.phone, x.phoneSource, x.source, new Date(x.capturedAt).toISOString()])]);
}

export { wsKey };

// ── Bulk email verification of LinkedIn-searched emails ──────────────────────

/** People in the LinkedIn database who have an email (revealed or found), optionally only those matching a saved search. */
export async function emailsFor(searchId: string): Promise<{ ok: true; people: { id: string; name: string; email: string; status: string }[]; total: number } | Fail> {
  const saved = searchId ? load().searches.find((x) => x.id === searchId) : undefined;
  if (searchId && !saved) return fail(404, "That saved search no longer exists.");
  try {
    const r = await repo();
    const out: LiRecord[] = [];
    let total = 0;
    for (let page = 0; page < 20; page++) { const got = await r.search("person", saved?.filters ?? cleanFilters({}), page, 500); total = got.total; out.push(...got.rows.filter((x) => x.email)); if (got.rows.length < 500 || out.length >= 5000) break; }
    return { ok: true, total, people: out.slice(0, 5000).map((x) => ({ id: x.id, name: `${x.firstName} ${x.lastName}`.trim() || x.company, email: x.email, status: x.emailStatus })) };
  } catch (e) { return fail(502, `Could not read the LinkedIn database: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`); }
}

/** Write verification results back onto the LinkedIn records they came from. */
export async function applyVerdicts(updates: unknown): Promise<{ ok: true; updated: number } | Fail> {
  const STATUSES = ["valid", "risky", "invalid", "unknown", "guessed", "catch_all"];
  const rows = (Array.isArray(updates) ? updates : []).filter((u): u is { id: string; status: string } => !!u && typeof (u as { id?: unknown }).id === "string" && STATUSES.includes((u as { status?: string }).status ?? "")).slice(0, 500);
  if (!rows.length) return fail(400, "Nothing to save.");
  try {
    const r = await repo();
    const recs = await r.byIds(rows.map((x) => x.id));
    const status = new Map(rows.map((x) => [x.id, x.status]));
    const changed = recs.filter((x) => x.email && status.get(x.id) && status.get(x.id) !== x.emailStatus).map((x) => ({ ...x, emailStatus: status.get(x.id)!, updatedAt: Date.now() }));
    if (changed.length) await r.upsert(changed);
    return { ok: true, updated: changed.length };
  } catch (e) { return fail(502, `Could not update the LinkedIn database: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`); }
}
