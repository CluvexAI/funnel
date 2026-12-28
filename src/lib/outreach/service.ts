// Everything the Outreach routes do, one function each. Cleans every input, never returns a sender password, and keeps the
// compliance rules in one place: no enrolment without a recorded lawful basis, every email carries an opt-out, suppressed
// addresses are never mailed.
import { createHash, randomBytes } from "node:crypto";
import {
  isConnected, BASES, MAX_LI_ACCOUNTS, MAX_SCHEDULES, type Schedule, cleanLinkedinProfileInput, MAX_SENDER_DAILY, cleanDomain, domainOf, cleanEmail, cleanLinkedin, cleanProspect, cleanRules, cleanStep, cleanText, launchProblems, newId,
  type Basis, type Campaign, type EmailStatus, type LinkedinAccount, type Prospect, type Sender, type SenderView, type Step, type Suppression,
} from "./model";
import { scheduleOf, completeTask, enroll, markEvent, prospectEligibility, record, runCampaign, runWarmup, statsFor, type Db, type RunReport } from "./engine";
import { allowedToday, warmDay, warmupDone } from "./warmup";
import { dealStats, dealSummary } from "./extras";
import { syncAudience } from "./linkedin";
import { findVerified, verifyDeep, verifyEmail, type MxLookup, type ProbeFn, dnsMx } from "./verify";
import { mxProbe, probeEnabled } from "./smtp-probe";
import { findCompanySite, type SiteLookup } from "./company-site";
import { tombaConfig, tombaFallback } from "./tomba";
import { mapRows, parseCsv, toCsv } from "./csv";
import { load, mutate, mutateAsync } from "./store";
import { sendCampaignMail, testSender } from "./mailer";
import { trackingLink } from "./tokens";
import { phoneConfigured } from "./phone";
import { DNC_MAX_ENTRIES, parseDnc } from "./dnc";
import { buildReport, exportRecipients, type ReportParams } from "./reports";
import { dnsRecords } from "./domains";
import { cleanSchedule, describeSchedule } from "./schedule";
import { STARTERS, starterById } from "./templates";

type Fail = { ok: false; error: string; status: number };
const fail = (status: number, error: string): Fail => ({ ok: false, error, status });
export const senderView = (s: Sender): SenderView => { const { pass, ...rest } = s; return { ...rest, hasPassword: Boolean(pass), connected: isConnected(s) }; };

export const PAGE = 300;

export const domainViews = (db: Db) => db.domains.map((d) => ({ ...d, mailboxes: db.senders.filter((s) => domainOf(s.fromEmail) === d.name).length, records: dnsRecords(d) }));

export function snapshot(listId?: string, q = "", page = 0) {
  const db = load();
  const live = db.prospects.filter((p) => !p.trashedAt);
  const term = q.trim().toLowerCase();
  const inList = (p: Prospect) => !listId || (listId === "trash" ? !!p.trashedAt : p.listId === listId && !p.trashedAt);
  const rows = (listId === "trash" ? db.prospects.filter((p) => p.trashedAt) : live).filter(inList).filter((p) => !term || `${p.firstName} ${p.lastName} ${p.email} ${p.company} ${p.title}`.toLowerCase().includes(term));
  return {
    identity: db.identity,
    phoneProvider: phoneConfigured(),
    icps: db.icps,
    schedules: db.schedules,
    domains: domainViews(db),
    lists: db.lists.map((l) => { const ps = live.filter((p) => p.listId === l.id); return { ...l, count: ps.length, readyEmail: ps.filter((p) => !prospectEligibility(db, p, true)).length, readyLinkedin: ps.filter((p) => !prospectEligibility(db, p, false)).length }; }),
    trashCount: db.prospects.filter((p) => p.trashedAt).length,
    prospects: rows.slice(page * PAGE, page * PAGE + PAGE).map((p) => ({ ...p, activity: undefined })), // the timeline is loaded when a prospect is opened
    prospectTotal: rows.length,
    liAccounts: db.liAccounts.map((a) => ({ id: a.id, name: a.name, url: a.url, paused: a.paused, createdAt: a.createdAt, connected: Boolean(a.connectedAt), connectedAt: a.connectedAt, pauseReason: a.pauseReason, open: db.tasks.filter((t) => t.accountId === a.id && !t.doneAt && !t.skippedAt).length, stats: accountStats(db, a.id) })),
    folders: db.folders,
    senders: db.senders.map((x) => ({ ...senderView(x), ramp: { day: warmDay(x, Date.now()), allowed: allowedToday(x, Date.now()), done: warmupDone(x, Date.now()) } })),
    deals: db.deals.slice().sort((a, b) => b.updatedAt - a.updatedAt).map((d) => ({ ...d, activity: (d.activity ?? []).slice(-60), prospect: briefProspect(db, d.prospectId), campaign: db.campaigns.find((c) => c.id === d.campaignId)?.name ?? "" })),
    crmTasks: db.crmTasks.slice().sort((a, b) => a.dueAt - b.dueAt).slice(0, 1000),
    team: db.team,
    dealStats: dealStats(db),
    dealSummary: dealSummary(db),
    searches: db.searches.slice().sort((a, b) => b.createdAt - a.createdAt),
    capture: { hasToken: Boolean(db.capture.tokenHash), listId: db.capture.listId, basis: db.capture.basis },
    campaigns: db.campaigns.map((c) => ({ ...c, stats: statsFor(db, c.id), problems: c.status === "draft" ? launchProblems(c, db.senders, undefined, db.liAccounts, db.icps.map((i) => i.id)) : [] })),
    tasks: db.tasks.filter((t) => !t.doneAt && !t.skippedAt).slice(0, 200).map((t) => ({ ...t, prospect: briefProspect(db, t.prospectId), campaign: db.campaigns.find((c) => c.id === t.campaignId)?.name ?? "", account: db.liAccounts.find((x) => x.id === t.accountId)?.name ?? "" })),
    threads: db.enrollments.filter((e) => ['active', 'waiting-task'].includes(e.status) && e.events.includes('sent')).slice(-200).reverse().map((e) => ({ id: e.id, campaign: db.campaigns.find((c) => c.id === e.campaignId)?.name ?? '', prospect: briefProspect(db, e.prospectId) })),
    replies: db.enrollments.filter((e) => e.status === "replied").slice(-50).reverse().map((e) => ({ id: e.id, campaign: db.campaigns.find((c) => c.id === e.campaignId)?.name ?? "", prospect: briefProspect(db, e.prospectId) })),
    suppressionTotal: db.suppressions.length,
    suppressions: db.suppressions.slice(-500).reverse(),
    starters: STARTERS,
  };
}
const briefProspect = (db: Db, id: string) => { const p = db.prospects.find((x) => x.id === id); return p ? { id: p.id, name: `${p.firstName} ${p.lastName}`.trim() || p.email || p.linkedin, email: p.email, company: p.company, title: p.title, linkedin: p.linkedin } : null; };

// ── Lists and prospects ──────────────────────────────────────────────────────

export function createList(nameRaw: unknown): { ok: true; id: string } | Fail {
  const name = cleanText(nameRaw, 80);
  if (!name) return fail(400, "Give the list a name.");
  return mutate((db) => {
    if (db.lists.some((l) => l.name.toLowerCase() === name.toLowerCase())) return fail(409, `You already have a list called "${name}".`);
    const id = newId("ls");
    db.lists.push({ id, name, createdAt: Date.now() });
    return { ok: true as const, id };
  });
}

export function renameList(id: string, nameRaw: unknown): { ok: true } | Fail {
  const name = cleanText(nameRaw, 80);
  if (!name) return fail(400, "Give the list a name.");
  return mutate((db) => { const l = db.lists.find((x) => x.id === id); if (!l) return fail(404, "List not found."); l.name = name; return { ok: true as const }; });
}

export function deleteList(id: string): { ok: true } | Fail {
  return mutate((db) => {
    if (!db.lists.some((l) => l.id === id)) return fail(404, "List not found.");
    if (db.campaigns.some((c) => c.listIds.includes(id) && c.status !== "done")) return fail(409, "A campaign still uses this list.");
    db.lists = db.lists.filter((l) => l.id !== id);
    db.prospects = db.prospects.filter((p) => p.listId !== id);
    return { ok: true as const };
  });
}

export interface ImportInput { listId: string; rows?: unknown; csv?: unknown; links?: unknown; basis?: unknown; source?: Prospect["source"] }
export interface ImportReport { ok: true; added: number; duplicates: number; rejected: number; unmapped: string[] }

export function importProspects(input: ImportInput): ImportReport | Fail {
  let rows: Record<string, unknown>[] = [];
  let unmapped: string[] = [];
  let source: Prospect["source"] = input.source ?? "manual";
  if (typeof input.csv === "string") {
    if (input.csv.length > 3_000_000) return fail(413, "That file is too large. Split it into files under about 20,000 rows.");
    const m = mapRows(parseCsv(input.csv)); rows = m.rows; unmapped = m.unmapped; source = "csv";
  } else if (typeof input.links === "string") {
    rows = input.links.split(/\s+/).map((l) => cleanLinkedin(l)).filter(Boolean).map((linkedin) => ({ linkedin })); source = "linkedin-links";
  } else if (Array.isArray(input.rows)) rows = input.rows.filter((r): r is Record<string, unknown> => !!r && typeof r === "object");
  if (!rows.length) return fail(400, "Nothing to import.");
  if (rows.length > 20000) return fail(413, "Import at most 20,000 rows at a time.");
  const basis: Basis = (BASES as readonly string[]).includes(input.basis as string) ? (input.basis as Basis) : "unknown";
  return mutate((db) => {
    if (!db.lists.some((l) => l.id === input.listId)) return fail(404, "List not found.");
    const emails = new Set(db.prospects.filter((p) => !p.trashedAt && p.listId === input.listId && p.email).map((p) => p.email));
    const links = new Set(db.prospects.filter((p) => !p.trashedAt && p.listId === input.listId && p.linkedin).map((p) => p.linkedin));
    let added = 0, duplicates = 0, rejected = 0;
    const now = Date.now();
    for (const r of rows) {
      const c = cleanProspect({ ...r, basis: r.basis ?? basis }, input.listId, source);
      if (!c) { rejected++; continue; }
      if ((c.email && emails.has(c.email)) || (!c.email && c.linkedin && links.has(c.linkedin))) { duplicates++; continue; }
      db.prospects.push({ ...c, id: newId("pr"), emailStatus: "unknown", emailNote: c.email ? "Not checked yet." : "", addedAt: now });
      if (c.email) emails.add(c.email);
      if (c.linkedin) links.add(c.linkedin);
      added++;
    }
    return { ok: true as const, added, duplicates, rejected, unmapped };
  });
}

export function updateProspects(ids: string[], patch: { basis?: unknown; tags?: unknown; trash?: unknown; restore?: unknown; purge?: unknown; listId?: unknown }): { ok: true; changed: number } | Fail {
  return mutate((db) => {
    const set = new Set(ids);
    let changed = 0;
    if (patch.purge === true) { const before = db.prospects.length; db.prospects = db.prospects.filter((p) => !(set.has(p.id) && p.trashedAt)); return { ok: true as const, changed: before - db.prospects.length }; }
    for (const p of db.prospects) {
      if (!set.has(p.id)) continue;
      if ((BASES as readonly string[]).includes(patch.basis as string)) p.basis = patch.basis as Basis;
      if (Array.isArray(patch.tags)) p.tags = patch.tags.map((t) => cleanText(t, 30)).filter(Boolean).slice(0, 10);
      if (patch.trash === true) p.trashedAt = Date.now();
      if (patch.restore === true) delete p.trashedAt;
      if (typeof patch.listId === "string" && db.lists.some((l) => l.id === patch.listId)) p.listId = patch.listId;
      changed++;
    }
    return { ok: true as const, changed };
  });
}

/** Check addresses (format, throwaway names, mail server). At most 200 per call. */
export async function verifyProspects(ids: string[], mx: MxLookup = dnsMx): Promise<{ ok: true; checked: number; counts: Record<string, number> }> {
  return mutateAsync(async (db) => {
    const targets = db.prospects.filter((p) => ids.includes(p.id) && p.email).slice(0, 200);
    const counts: Record<string, number> = {};
    const cache = new Map<string, boolean | null>();
    const cached: MxLookup = async (d) => { if (!cache.has(d)) cache.set(d, await mx(d)); return cache.get(d)!; };
    for (let i = 0; i < targets.length; i += 8) {
      await Promise.all(targets.slice(i, i + 8).map(async (p) => { const v = await verifyEmail(p.email, cached); p.emailStatus = v.status; p.emailNote = v.note; counts[v.status] = (counts[v.status] ?? 0) + 1; }));
    }
    return { ok: true as const, checked: targets.length, counts };
  });
}

/** Everyone in the Prospects tab (optionally one list) who has an email, for the Verify emails screen. `noEmail` counts the rest. */
export function prospectEmails(listId = ""): { ok: true; people: { id: string; name: string; email: string; status: string }[]; total: number; noEmail: number } {
  const rows = load().prospects.filter((p) => !p.trashedAt && (!listId || p.listId === listId));
  const withEmail = rows.filter((p) => p.email);
  return {
    ok: true,
    total: rows.length,
    noEmail: rows.length - withEmail.length,
    people: withEmail.slice(0, 5000).map((p) => ({ id: p.id, name: `${p.firstName} ${p.lastName}`.trim() || p.company || p.email, email: p.email.toLowerCase(), status: p.emailStatus })),
  };
}

/** Write verdicts from the Verify emails screen back onto the prospects they came from. */
export function applyProspectVerdicts(updatesRaw: unknown): { ok: true; updated: number } | Fail {
  const STATUSES = ["valid", "risky", "invalid", "unknown", "guessed", "catch_all"];
  const updates = (Array.isArray(updatesRaw) ? updatesRaw : []).filter((u): u is { id: string; status: EmailStatus; note?: unknown } => !!u && typeof (u as { id?: unknown }).id === "string" && STATUSES.includes((u as { status?: string }).status ?? "")).slice(0, 2000);
  if (!updates.length) return fail(400, "Nothing to save.");
  return mutate((db) => {
    const by = new Map(updates.map((u) => [u.id, u]));
    let updated = 0;
    for (const p of db.prospects) {
      const u = by.get(p.id);
      if (!u || !p.email || p.trashedAt) continue;
      const note = cleanText(u.note, 200);
      if (p.emailStatus !== u.status || (note && p.emailNote !== note)) { p.emailStatus = u.status; if (note) p.emailNote = note; updated++; }
    }
    return { ok: true as const, updated };
  });
}

/** Websites are looked up for at most this many companies per run: each is one Google search from the day's allowance. */
export const SITE_LOOKUPS_PER_RUN = 10;

export interface FindEmailsReport {
  ok: true; found: number; tried: number; verified: number;
  /** Why the others were not tried, so "0 of 0" is never a mystery. */
  skipped: { hasEmail: number; noFirstName: number; noWebsite: number };
  /** Company websites found on Google this run, and the reason the lookups stopped early (set up / daily limit), if they did. */
  sitesFound: number; siteNote: string;
  /** Addresses Tomba found where the built-in finder could not confirm one, and why Tomba stopped early (refused key, no credit), if it did. */
  viaTomba: number; tombaNote: string;
}

/** Tomba is asked at most this many times per run: each call is one of the account's credits. */
export const TOMBA_LOOKUPS_PER_RUN = 25;

/** Guess an address for people who have a name and a company website but no email. A person with a company but no website gets it looked up on
 *  Google first. Marked "guessed" (or what the mail server confirmed), never assumed valid. */
export async function findEmails(ids: string[], mx: MxLookup = dnsMx, probe: ProbeFn | undefined = probeEnabled() ? mxProbe : undefined, siteOf: (company: string) => Promise<SiteLookup> = findCompanySite, tomba: typeof tombaFallback | null = tombaConfig() ? tombaFallback : null): Promise<FindEmailsReport> {
  const chosen = load().prospects.filter((p) => ids.includes(p.id) && !p.trashedAt);
  const skipped = { hasEmail: chosen.filter((p) => p.email).length, noFirstName: chosen.filter((p) => !p.email && !p.firstName).length, noWebsite: 0 };
  // 1. Websites for people who have a company but none saved. Done before the store is locked: it waits on the network.
  const sites = new Map<string, string>();
  let siteNote = "";
  const wanting = [...new Set(chosen.filter((p) => !p.email && p.firstName && !p.domain && p.company.trim()).map((p) => p.company.trim()))];
  for (const company of wanting.slice(0, SITE_LOOKUPS_PER_RUN)) {
    let r: SiteLookup;
    try { r = await siteOf(company); } catch (e) { r = { site: null, searched: false, why: `Website lookup failed: ${(e instanceof Error ? e.message : String(e)).slice(0, 120)}` }; }
    if (r.site) sites.set(company, r.site);
    else if (!r.searched) { siteNote = r.why; break; }
  }
  if (!siteNote && wanting.length > SITE_LOOKUPS_PER_RUN) siteNote = `Websites were looked up for the first ${SITE_LOOKUPS_PER_RUN} companies. Run it again for the rest.`;
  // 2. The finder.
  return mutateAsync(async (db) => {
    const picked = db.prospects.filter((p) => ids.includes(p.id) && !p.trashedAt && !p.email && p.firstName);
    for (const p of picked) if (!p.domain && sites.has(p.company.trim())) p.domain = sites.get(p.company.trim())!;
    const targets = picked.filter((p) => p.domain).slice(0, 200);
    skipped.noWebsite = picked.filter((p) => !p.domain).length;
    let found = 0, verified = 0, viaTomba = 0, tombaLeft = TOMBA_LOOKUPS_PER_RUN, tombaNote = "";
    const cache = new Map<string, boolean | null>();
    const cached: MxLookup = async (d) => { if (!cache.has(d)) cache.set(d, await mx(d)); return cache.get(d)!; };
    for (const p of targets) {
      let { found: r } = await findVerified(p.firstName, p.lastName, p.domain, { mx: cached, probe });
      // Nothing confirmed (no address, or only a pattern guess): ask Tomba, while its credits for this run last.
      if (tomba && tombaLeft > 0 && (!r || r.status !== "valid")) {
        tombaLeft--;
        const t = await tomba(p.firstName, p.lastName, p.domain, { mx: cached, probe });
        if (t.found) { r = { email: t.found.email, status: t.found.status, note: t.found.note, alternatives: r?.alternatives ?? [] }; viaTomba++; }
        else if (t.error) { tombaNote = t.error; if (t.stop) tombaLeft = 0; }
      }
      if (r) { p.email = r.email; p.emailStatus = r.status; p.emailNote = r.note; found++; if (r.status === "valid") verified++; }
    }
    if (tomba && !tombaNote && tombaLeft === 0 && targets.length > TOMBA_LOOKUPS_PER_RUN) tombaNote = `Tomba was asked for the first ${TOMBA_LOOKUPS_PER_RUN} people only. Run it again for the rest.`;
    return { ok: true as const, found, tried: targets.length, verified, skipped, sitesFound: sites.size, siteNote, viaTomba, tombaNote };
  });
}

export function exportList(listId?: string): string {
  const db = load();
  const rows = db.prospects.filter((p) => !p.trashedAt && (!listId || p.listId === listId));
  return toCsv([["First name", "Last name", "Email", "Email status", "Company", "Website", "Title", "Phone", "LinkedIn", "Tags", "Basis"], ...rows.map((p) => [p.firstName, p.lastName, p.email, p.emailStatus, p.company, p.domain, p.title, p.phone, p.linkedin, p.tags.join("|"), p.basis])]);
}

// ── Sender mailboxes ─────────────────────────────────────────────────────────

export function saveSender(input: unknown, id?: string): { ok: true; sender: SenderView } | Fail {
  const r = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  return mutate((db) => {
    const cur = id ? db.senders.find((s) => s.id === id) : undefined;
    if (id && !cur) return fail(404, "Mailbox not found.");
    const fromEmail = cleanEmail(r.fromEmail) || cur?.fromEmail || "";
    const host = cleanDomain(r.host) || cur?.host || "";
    const user = cleanText(r.user, 200) || cur?.user || "";
    const pass = typeof r.pass === "string" && r.pass.trim() ? r.pass.trim().slice(0, 300) : cur?.pass ?? "";
    if (!fromEmail || !host || !user || !pass) return fail(400, "Enter the sender address, SMTP host, login and password.");
    if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) || host.endsWith(".internal") || host.endsWith(".local")) return fail(400, "That SMTP host isn't allowed.");
    const port = Number(r.port) > 0 && Number(r.port) < 65536 ? Math.round(Number(r.port)) : cur?.port ?? 465;
    if (r.security === "none") return fail(400, "Sending without TLS or SSL would send your password in the clear, so it isn't allowed. Choose SSL (port 465) or TLS (port 587).");
    // "ssl" connects encrypted from the start (port 465); "tls" starts plain and upgrades (STARTTLS, port 587), and is refused if the server won't.
    const secure = r.security === "ssl" ? true : r.security === "tls" ? false : typeof r.secure === "boolean" ? r.secure : cur?.secure ?? port === 465;
    const changed = !cur || cur.host !== host || cur.port !== port || cur.secure !== secure || cur.user !== user || cur.pass !== pass || cur.fromEmail !== fromEmail;
    const next: Sender = {
      id: cur?.id ?? newId("sd"), label: cleanText(r.label, 60) || fromEmail, host, port, secure, user, pass,
      tags: r.tags !== undefined ? [...new Set((Array.isArray(r.tags) ? r.tags : []).map((t) => cleanText(t, 30)).filter(Boolean))].slice(0, 10) : cur?.tags,
      verifiedAt: changed ? 0 : cur?.verifiedAt,
      fromEmail, fromName: cleanText(r.fromName, 80) || cur?.fromName || "", dailyLimit: Math.min(MAX_SENDER_DAILY, Math.max(1, Math.round(Number(r.dailyLimit)) || cur?.dailyLimit || 30)),
      sentToday: cur?.sentToday ?? { day: "", n: 0 }, paused: typeof r.paused === "boolean" ? r.paused : cur?.paused ?? false, lastError: changed ? "" : cur?.lastError ?? "", createdAt: cur?.createdAt ?? Date.now(),
    };
    if (!cur && db.senders.some((s) => s.fromEmail === fromEmail)) return fail(409, "That mailbox is already connected.");
    if (cur) Object.assign(cur, next); else db.senders.push(next);
    return { ok: true as const, sender: senderView(next) };
  });
}

export function deleteSender(id: string): { ok: true } | Fail {
  return mutate((db) => {
    if (!db.senders.some((s) => s.id === id)) return fail(404, "Mailbox not found.");
    if (db.campaigns.some((c) => c.status === "running" && c.senderIds.includes(id))) return fail(409, "A running campaign uses this mailbox. Pause it first.");
    db.senders = db.senders.filter((s) => s.id !== id);
    for (const c of db.campaigns) c.senderIds = c.senderIds.filter((x) => x !== id);
    return { ok: true as const };
  });
}

export async function checkSender(id: string, test: typeof testSender = testSender, now = Date.now()): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const s = load().senders.find((x) => x.id === id);
  if (!s) return fail(404, "Mailbox not found.");
  const r = await test(s);
  // A mailbox sends only after its login worked: the result is remembered, and a failed check takes it out of use until it passes.
  mutate((db) => { const x = db.senders.find((y) => y.id === id); if (x) { x.lastError = r.ok ? "" : r.error; x.verifiedAt = r.ok ? now : 0; if (r.ok) x.paused = false; } });
  return r.ok ? { ok: true } : { ok: false, error: r.error, status: 400 };
}

// ── Campaigns ────────────────────────────────────────────────────────────────

export function saveCampaign(input: unknown, id?: string): { ok: true; id: string; problems: string[] } | Fail {
  const r = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  return mutate((db) => {
    const cur = id ? db.campaigns.find((c) => c.id === id) : undefined;
    if (id && !cur) return fail(404, "Campaign not found.");
    if (cur && cur.status === "running") return fail(409, "Pause the campaign before editing it.");
    const name = cleanText(r.name, 80) || cur?.name || "";
    if (!name) return fail(400, "Give the campaign a name.");
    let steps: Step[] | undefined;
    if (r.starter) { const st = starterById(String(r.starter)); if (!st) return fail(400, "Unknown starter sequence."); steps = st.steps.map((s) => ({ ...s })); }
    else if (Array.isArray(r.steps)) steps = r.steps.slice(0, 30).map((s, i) => cleanStep(s, i)).filter((s): s is Step => !!s);
    const ids = new Set<string>();
    for (const s of steps ?? []) { if (ids.has(s.id)) return fail(400, `Two steps share the id ${s.id}.`); ids.add(s.id); }
    const ok = <T,>(v: unknown, have: T[], key: (x: T) => string): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && have.some((h) => key(h) === x)) : []);
    // A saved LinkedIn search as the first trigger: its matches live in one audience list that the scheduler keeps topped up.
    let trigger = cur?.trigger;
    let audience: string | undefined;
    if (r.trigger === null || (r.trigger && (r.trigger as { kind?: string }).kind === "list")) trigger = undefined;
    else if (r.trigger && (r.trigger as { kind?: string }).kind === "search") {
      const sid = String((r.trigger as { searchId?: unknown }).searchId ?? "");
      const found = db.searches.find((x) => x.id === sid && x.kind === "people");
      if (!found) return fail(400, "Pick a saved LinkedIn search for the first trigger.");
      let listId = cur?.trigger?.searchId === sid && db.lists.some((l) => l.id === cur.trigger!.listId) ? cur.trigger.listId : "";
      if (!listId) {
        let nm = `LinkedIn search: ${found.name}`.slice(0, 80), n = 2;
        while (db.lists.some((l) => l.name.toLowerCase() === nm.toLowerCase())) nm = `LinkedIn search: ${found.name} (${n++})`.slice(0, 80);
        listId = newId("ls");
        db.lists.push({ id: listId, name: nm, createdAt: Date.now() });
      }
      trigger = { kind: "search", searchId: sid, listId };
      audience = listId;
    }
    const c: Campaign = {
      trigger,
      id: cur?.id ?? newId("cp"), name, status: cur?.status ?? "draft", createdAt: cur?.createdAt ?? Date.now(), launchedAt: cur?.launchedAt,
      steps: steps ?? cur?.steps ?? [],
      listIds: r.listIds !== undefined ? ok(r.listIds, db.lists, (l) => l.id) : cur?.listIds ?? [],
      senderIds: r.senderIds !== undefined ? ok(r.senderIds, db.senders, (s) => s.id) : cur?.senderIds ?? [],
      liAccountIds: r.liAccountIds !== undefined ? ok(r.liAccountIds, db.liAccounts, (a) => a.id).slice(0, MAX_LI_ACCOUNTS) : cur?.liAccountIds,
      folderId: r.folderId !== undefined ? (db.folders.some((f) => f.id === r.folderId) ? (r.folderId as string) : undefined) : cur?.folderId,
      rules: r.rules !== undefined ? cleanRules(r.rules) : cur?.rules ?? cleanRules({}),
      icpId: r.icpId !== undefined ? (db.icps.some((i) => i.id === r.icpId) ? (r.icpId as string) : undefined) : cur?.icpId,
      scheduleId: r.scheduleId !== undefined ? (db.schedules.some((x) => x.id === r.scheduleId) ? (r.scheduleId as string) : undefined) : cur?.scheduleId,
    };
    if (c.trigger) { if (audience && !c.listIds.includes(audience)) c.listIds = [audience, ...c.listIds]; } else if (cur?.trigger) c.listIds = c.listIds.filter((x) => x !== cur.trigger!.listId);
    if (cur) Object.assign(cur, c); else db.campaigns.push(c);
    if (!c.trigger && cur?.trigger) delete cur.trigger;
    return { ok: true as const, id: c.id, problems: launchProblems(c, db.senders, undefined, db.liAccounts, db.icps.map((i) => i.id)) };
  });
}

export function launchCampaign(id: string, now = Date.now()): { ok: true; enrolled: number; skipped: { why: string; count: number }[] } | Fail {
  return mutate((db) => {
    const c = db.campaigns.find((x) => x.id === id);
    if (!c) return fail(404, "Campaign not found.");
    if (c.status === "running") return fail(409, "Already running.");
    const problems = launchProblems(c, db.senders, undefined, db.liAccounts, db.icps.map((i) => i.id));
    if (problems.length) return fail(422, problems[0]);
    c.status = "running"; c.launchedAt ??= now;
    const rep = enroll(db, c, now);
    const by = new Map<string, number>();
    for (const s of rep.skipped) by.set(s.why, (by.get(s.why) ?? 0) + 1);
    return { ok: true as const, enrolled: rep.enrolled, skipped: [...by].map(([why, count]) => ({ why, count })) };
  });
}

export function setCampaignStatus(id: string, status: "paused" | "running"): { ok: true } | Fail {
  return mutate((db) => {
    const c = db.campaigns.find((x) => x.id === id);
    if (!c) return fail(404, "Campaign not found.");
    if (status === "running") { const p = launchProblems(c, db.senders, undefined, db.liAccounts, db.icps.map((i) => i.id)); if (p.length) return fail(422, p[0]); }
    if (c.status === "draft" && status === "paused") return fail(409, "Launch it first.");
    c.status = status;
    return { ok: true as const };
  });
}

export function deleteCampaign(id: string): { ok: true } | Fail {
  return mutate((db) => {
    const c = db.campaigns.find((x) => x.id === id);
    if (!c) return fail(404, "Campaign not found.");
    if (c.status === "running") return fail(409, "Pause the campaign first.");
    const ens = new Set(db.enrollments.filter((e) => e.campaignId === id).map((e) => e.id));
    db.campaigns = db.campaigns.filter((x) => x.id !== id);
    db.enrollments = db.enrollments.filter((e) => e.campaignId !== id);
    db.events = db.events.filter((e) => e.campaignId !== id);
    db.tasks = db.tasks.filter((t) => !ens.has(t.enrollmentId));
    return { ok: true as const };
  });
}

// ── Tasks, replies, do-not-contact ───────────────────────────────────────────

export function finishTask(id: string, opts: { skipped?: boolean; connected?: boolean }, now = Date.now()): { ok: true } | Fail {
  return mutate((db) => (completeTask(db, id, opts, now) ? { ok: true as const } : fail(404, "Task not found or already done.")));
}

export function markReplied(enrollmentId: string, now = Date.now()): { ok: true } | Fail {
  return mutate((db) => (markEvent(db, enrollmentId, "reply", now) ? { ok: true as const } : fail(404, "Not found.")));
}

export function addSuppression(kindRaw: unknown, valueRaw: unknown, reason: unknown): { ok: true } | Fail {
  const kind = kindRaw === "domain" ? "domain" : kindRaw === "linkedin" ? "linkedin" : "email";
  const value = kind === "email" ? cleanEmail(valueRaw) : kind === "domain" ? cleanDomain(valueRaw) : cleanLinkedin(valueRaw);
  if (!value) return fail(400, `That isn't a valid ${kind}.`);
  return mutate((db) => {
    if (!db.suppressions.some((s) => s.kind === kind && s.value === value)) db.suppressions.push({ kind, value, reason: cleanText(reason, 80) || "added by you", at: Date.now() } as Suppression);
    // Anyone already in a sequence who matches stops now.
    for (const e of db.enrollments) {
      if (!["active", "waiting-task"].includes(e.status)) continue;
      const p = db.prospects.find((x) => x.id === e.prospectId);
      if (p && ((kind === "email" && p.email === value) || (kind === "domain" && (p.domain === value || p.email.endsWith(`@${value}`))) || (kind === "linkedin" && p.linkedin === value))) { e.status = "stopped"; e.note = "On your do-not-contact list."; }
    }
    return { ok: true as const };
  });
}

export interface BulkDnc { ok: true; added: number; duplicates: number; alreadyThere: number; invalid: string[]; counts: { email: number; domain: number; linkedin: number }; stopped: number }

/** Adds many entries at once to the do-not-contact list: emails, whole domains and LinkedIn profile links, in one block of text. Anyone already in a
 *  sequence who matches stops now. Entries that are not recognised are reported, not added. */
export function addSuppressions(textRaw: unknown, reasonRaw: unknown, now = Date.now()): BulkDnc | Fail {
  const text = typeof textRaw === "string" ? textRaw : "";
  if (!text.trim()) return fail(400, "Enter at least one email, domain or LinkedIn profile link.");
  const parsed = parseDnc(text);
  if (parsed.entries.length > DNC_MAX_ENTRIES) return fail(413, `Add at most ${DNC_MAX_ENTRIES.toLocaleString()} entries at a time.`);
  if (!parsed.entries.length) return fail(400, parsed.invalid.length ? `None of those looked like an email, a domain or a LinkedIn profile link (for example ${parsed.invalid.slice(0, 3).join(", ")}).` : "Enter at least one email, domain or LinkedIn profile link.");
  const reason = cleanText(reasonRaw, 80) || "added in bulk";
  return mutate((db) => {
    const have = new Set(db.suppressions.map((x) => `${x.kind}:${x.value}`));
    const fresh = parsed.entries.filter((e) => !have.has(`${e.kind}:${e.value}`));
    for (const e of fresh) db.suppressions.push({ kind: e.kind, value: e.value, reason, at: now } as Suppression);
    const emails = new Set(fresh.filter((e) => e.kind === "email").map((e) => e.value));
    const domains = new Set(fresh.filter((e) => e.kind === "domain").map((e) => e.value));
    const links = new Set(fresh.filter((e) => e.kind === "linkedin").map((e) => e.value));
    let stopped = 0;
    const byId = new Map(db.prospects.map((p) => [p.id, p]));
    for (const en of db.enrollments) {
      if (!["active", "waiting-task"].includes(en.status)) continue;
      const p = byId.get(en.prospectId);
      if (p && (emails.has(p.email) || links.has(p.linkedin) || (p.domain && domains.has(p.domain)) || [...domains].some((d) => p.email.endsWith(`@${d}`)))) { en.status = "stopped"; en.note = "On the do-not-contact list."; stopped++; }
    }
    return { ok: true as const, added: fresh.length, duplicates: parsed.duplicates, alreadyThere: parsed.entries.length - fresh.length, invalid: parsed.invalid, counts: parsed.counts, stopped };
  });
}

export interface DncRow { kind: "email" | "domain" | "linkedin"; value: string; reason: string; at: number; removable: boolean }
const MANUAL_REASONS = ["added by you", "added in bulk", "imported from file"];

/** The list, newest first, 50 a page, with a search and a type filter, so a list of thousands stays quick. */
export function suppressionList(qRaw: unknown, kindRaw: unknown, pageRaw: unknown): { ok: true; rows: DncRow[]; total: number; all: number; counts: { email: number; domain: number; linkedin: number }; page: number } {
  const db = load();
  const q = cleanText(qRaw, 80).toLowerCase();
  const kind = kindRaw === "email" || kindRaw === "domain" || kindRaw === "linkedin" ? kindRaw : "";
  const rows = db.suppressions.filter((x) => (!kind || x.kind === kind) && (!q || x.value.includes(q) || x.reason.toLowerCase().includes(q))).slice().reverse();
  const page = Math.max(0, Math.floor(Number(pageRaw) || 0));
  const count = (k: string) => db.suppressions.filter((x) => x.kind === k).length;
  return { ok: true, total: rows.length, all: db.suppressions.length, counts: { email: count("email"), domain: count("domain"), linkedin: count("linkedin") }, page, rows: rows.slice(page * 50, page * 50 + 50).map((x) => ({ ...x, removable: x.reason !== "unsubscribed" })) };
}

/** Removes everything the owner added by hand or in bulk. Unsubscribes and bounces stay: the person asked, or the address does not work. */
export function clearManualSuppressions(): { ok: true; removed: number } {
  return mutate((db) => {
    const before = db.suppressions.length;
    db.suppressions = db.suppressions.filter((x) => !MANUAL_REASONS.includes(x.reason));
    return { ok: true as const, removed: before - db.suppressions.length };
  });
}

export function removeSuppression(kind: string, value: string): { ok: true } | Fail {
  return mutate((db) => {
    const n = db.suppressions.length;
    // An unsubscribe is a person's request: it can't be undone from here.
    db.suppressions = db.suppressions.filter((s) => !(s.kind === kind && s.value === value && s.reason !== "unsubscribed"));
    return db.suppressions.length < n ? { ok: true as const } : fail(409, "Unsubscribes can't be removed: the person asked not to be contacted.");
  });
}

export function setIdentity(companyRaw: unknown, addressRaw: unknown): { ok: true } {
  return mutate((db) => { db.identity = { company: cleanText(companyRaw, 100), address: cleanText(addressRaw, 200) }; return { ok: true as const }; });
}

// ── Scheduler ────────────────────────────────────────────────────────────────

/** One pass over this workspace's running campaigns. Called by the platform cron tick, once per workspace. */
export async function runOutreachTick(now = Date.now(), send = sendCampaignMail, only?: string): Promise<RunReport> {
  const total: RunReport = { sent: 0, deferred: 0, failed: 0, tasks: 0, advanced: 0, finished: 0, warmed: 0 };
  for (const c of load().campaigns.filter((x) => x.status === "running" && x.trigger && (!only || x.id === only))) await syncAudience(c.id, now); // new matches join before anyone is scheduled
  const now0 = load();
  if (!now0.campaigns.some((c) => c.status === "running") && now0.senders.filter((x) => x.warmup?.on).length < 2) return total;
  return mutateAsync(async (db) => {
    for (const c of db.campaigns.filter((x) => x.status === "running" && (!only || x.id === only))) {
      const r = await runCampaign(db, c, { now, send, link: (k, id) => trackingLink(k, id) });
      for (const k of Object.keys(total) as (keyof RunReport)[]) total[k] += r[k];
    }
    if (!only) total.warmed = await runWarmup(db, now, send);
    return total;
  });
}

// ── Public links (unsubscribe, open, click) ──────────────────────────────────

export const enrollmentExists = (id: string): boolean => load().enrollments.some((e) => e.id === id) || (id.startsWith("pr_") && load().prospects.some((p) => p.id === id));

export function unsubscribeById(id: string, now = Date.now()): { ok: true; email: string } | Fail {
  return mutate((db) => {
    // A one-to-one email from a prospect's page has no enrollment: its link carries the prospect's own id.
    const direct = id.startsWith("pr_") ? db.prospects.find((x) => x.id === id) : undefined;
    if (direct) {
      if (direct.email && !db.suppressions.some((s) => s.kind === "email" && s.value === direct.email.toLowerCase())) db.suppressions.push({ kind: "email", value: direct.email.toLowerCase(), reason: "unsubscribed", at: now });
      for (const x of db.enrollments) if (x.prospectId === direct.id && ["active", "waiting-task"].includes(x.status)) x.status = "unsubscribed";
      return { ok: true as const, email: direct.email };
    }
    const e = db.enrollments.find((x) => x.id === id);
    const p = e && db.prospects.find((x) => x.id === e.prospectId);
    if (!e || !p) return fail(404, "This link isn't valid.");
    markEvent(db, id, "unsubscribe", now);
    return { ok: true as const, email: p.email };
  });
}

export function trackOpen(id: string, now = Date.now()): void {
  mutate((db) => { const e = db.enrollments.find((x) => x.id === id); if (e && !e.events.includes("open")) record(db, e, "open", now); });
}

/** The destination for a click link, or null. The URL comes from the enrollment's own sent links, never from the request. */
export function trackClick(id: string, n: number, now = Date.now()): string | null {
  return mutate((db) => {
    const e = db.enrollments.find((x) => x.id === id);
    const url = e?.links?.[n];
    if (!e || !url || !/^https?:\/\//i.test(url)) return null;
    if (!e.events.includes("click")) record(db, e, "click", now);
    return url;
  });
}

// ── LinkedIn accounts and campaign folders ───────────────────────────────────

export function saveLiAccount(input: unknown, id?: string): { ok: true; id: string } | Fail {
  const r = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  return mutate((db) => {
    const cur = id ? db.liAccounts.find((a) => a.id === id) : undefined;
    if (id && !cur) return fail(404, "LinkedIn account not found.");
    const name = cleanText(r.name, 60) || cur?.name || "";
    const url = r.url !== undefined ? cleanLinkedinProfileInput(r.url) : cur?.url ?? "";
    if (!name) return fail(400, "Give the account a name.");
    if (!url) return fail(400, "That doesn't look like a LinkedIn profile link. Paste the address of your profile page, for example linkedin.com/in/your-name.");
    if (db.liAccounts.some((a) => a.id !== cur?.id && a.url === url)) return fail(409, "That LinkedIn profile is already added.");
    if (cur) { Object.assign(cur, { name, url, paused: typeof r.paused === "boolean" ? r.paused : cur.paused }); return { ok: true as const, id: cur.id }; }
    const a = { id: newId("la"), name, url, paused: false, createdAt: Date.now() };
    db.liAccounts.push(a);
    return { ok: true as const, id: a.id };
  });
}

export function deleteLiAccount(id: string): { ok: true } | Fail {
  return mutate((db) => {
    if (!db.liAccounts.some((a) => a.id === id)) return fail(404, "LinkedIn account not found.");
    if (db.campaigns.some((c) => c.status === "running" && c.liAccountIds?.includes(id))) return fail(409, "A running campaign uses this account. Pause it first.");
    db.liAccounts = db.liAccounts.filter((a) => a.id !== id);
    for (const c of db.campaigns) if (c.liAccountIds) c.liAccountIds = c.liAccountIds.filter((x) => x !== id);
    for (const t of db.tasks) if (t.accountId === id && !t.doneAt && !t.skippedAt) delete t.accountId; // open to-dos stay, unassigned
    return { ok: true as const };
  });
}

export function createFolder(nameRaw: unknown): { ok: true; id: string } | Fail {
  const name = cleanText(nameRaw, 60);
  if (!name) return fail(400, "Name the folder.");
  return mutate((db) => {
    if (db.folders.some((f) => f.name.toLowerCase() === name.toLowerCase())) return fail(409, `You already have a folder called "${name}".`);
    if (db.folders.length >= 50) return fail(409, "You can keep up to 50 folders.");
    const f = { id: newId("fd"), name, createdAt: Date.now() };
    db.folders.push(f);
    return { ok: true as const, id: f.id };
  });
}

/** Deleting a folder never deletes its campaigns: they go back to "All campaigns". */
export function deleteFolder(id: string): { ok: true } | Fail {
  return mutate((db) => {
    if (!db.folders.some((f) => f.id === id)) return fail(404, "Folder not found.");
    db.folders = db.folders.filter((f) => f.id !== id);
    for (const c of db.campaigns) if (c.folderId === id) delete c.folderId;
    return { ok: true as const };
  });
}

export function moveCampaign(id: string, folderId: string): { ok: true } | Fail {
  return mutate((db) => {
    const c = db.campaigns.find((x) => x.id === id);
    if (!c) return fail(404, "Campaign not found.");
    if (folderId && !db.folders.some((f) => f.id === folderId)) return fail(404, "Folder not found.");
    if (folderId) c.folderId = folderId; else delete c.folderId;
    return { ok: true as const };
  });
}

/** A copy as a new draft: same steps, lists, mailboxes and rules, no results. */
export function duplicateCampaign(id: string): { ok: true; id: string } | Fail {
  return mutate((db) => {
    const c = db.campaigns.find((x) => x.id === id);
    if (!c) return fail(404, "Campaign not found.");
    const copy = { ...JSON.parse(JSON.stringify(c)) as Campaign, id: newId("cp"), name: `${c.name} (copy)`.slice(0, 80), status: "draft" as const, createdAt: Date.now(), launchedAt: undefined };
    db.campaigns.push(copy);
    return { ok: true as const, id: copy.id };
  });
}

// ── Bulk email verification ──────────────────────────────────────────────────

export const BULK_MAX = 500;
export interface Checked { email: string; status: EmailStatus; note: string }

/** Verify up to 500 addresses (duplicates and blanks dropped). Charged per 100 checked, refunded if the check itself fails. */
export async function bulkVerify(raw: unknown, meter: (units: number, fn: () => Promise<Checked[]>) => Promise<{ ok: true; value: Checked[] } | { ok: false; status: number; error: string }>, deps: { mx?: MxLookup; probe?: ProbeFn } = {}): Promise<{ ok: true; results: Checked[]; probed: boolean } | Fail> {
  const list = [...new Set((Array.isArray(raw) ? raw : []).filter((x): x is string => typeof x === "string").map((x) => x.trim().toLowerCase()).filter(Boolean))];
  if (!list.length) return fail(400, "No email addresses to check.");
  if (list.length > BULK_MAX) return fail(413, `Send at most ${BULK_MAX} addresses at a time.`);
  const probe = deps.probe ?? (probeEnabled() ? mxProbe : undefined);
  const out = await meter(Math.ceil(list.length / 100), async () => {
    const mxCache = new Map<string, boolean | null>();
    const mx: MxLookup = async (d) => { if (!mxCache.has(d)) mxCache.set(d, await (deps.mx ?? dnsMx)(d)); return mxCache.get(d)!; };
    const catchAll = new Map<string, "yes" | "no" | "unknown">();
    const results: Checked[] = [];
    for (let i = 0; i < list.length; i += 8) {
      results.push(...await Promise.all(list.slice(i, i + 8).map(async (email) => { const v = await verifyDeep(email, { mx, probe, catchAll }); return { email, status: v.status, note: v.note }; })));
    }
    return results;
  });
  return out.ok ? { ok: true, results: out.value, probed: Boolean(probe) } : fail(out.status, out.error);
}

/** Save verified addresses as a new list (optionally only the ones that came back valid). */
export function importVerified(nameRaw: unknown, rowsRaw: unknown, basisRaw: unknown, onlyValid: boolean, now = Date.now()): { ok: true; id: string; added: number; skipped: number } | Fail {
  const name = cleanText(nameRaw, 80);
  if (!name) return fail(400, "Name the list.");
  if (!Array.isArray(rowsRaw) || !rowsRaw.length) return fail(400, "Nothing to save.");
  const basis = (BASES as readonly string[]).includes(basisRaw as string) ? (basisRaw as Basis) : "unknown";
  const STATUSES: EmailStatus[] = ["valid", "risky", "invalid", "unknown", "guessed", "catch_all"];
  return mutate((db) => {
    if (db.lists.some((l) => l.name.toLowerCase() === name.toLowerCase())) return fail(409, `You already have a list called "${name}".`);
    const id = newId("ls");
    const seen = new Set<string>();
    let added = 0, skipped = 0;
    const staged: Prospect[] = [];
    for (const r of rowsRaw.slice(0, 100_000) as { email?: unknown; status?: unknown; note?: unknown }[]) {
      const email = cleanEmail(r?.email);
      const status = (STATUSES as string[]).includes(r?.status as string) ? (r.status as EmailStatus) : "unknown";
      if (!email || seen.has(email) || (onlyValid && status !== "valid")) { skipped++; continue; }
      seen.add(email);
      const c = cleanProspect({ email, basis }, id, "csv");
      if (!c) { skipped++; continue; }
      staged.push({ ...c, id: newId("pr"), emailStatus: status, emailNote: cleanText(r.note, 200), addedAt: now });
      added++;
    }
    if (!added) return fail(400, onlyValid ? "None of those came back valid, so nothing was saved." : "Nothing to save.");
    db.lists.push({ id, name, createdAt: now });
    db.prospects.push(...staged);
    return { ok: true as const, id, added, skipped };
  });
}

// ── Connecting a LinkedIn account, and connection requests run by the browser extension ─────────────────────────────

const ACTION_KEYS = { "view-profile": "profileViews", "like-post": "likes", follow: "follows", connect: "connectionRequests", message: "messages", endorse: "endorsements" } as const;
export type AccountStats = Record<(typeof ACTION_KEYS)[keyof typeof ACTION_KEYS], number> & { today: number };

/** What each account has done, from the to-dos marked done on its behalf. */
export function accountStats(db: Db, accountId: string, now = Date.now()): AccountStats {
  const out = { profileViews: 0, likes: 0, follows: 0, connectionRequests: 0, messages: 0, endorsements: 0, today: 0 } as AccountStats;
  const day = new Date(now).toISOString().slice(0, 10);
  for (const t of db.tasks) {
    if (t.accountId !== accountId || !t.doneAt) continue;
    out[ACTION_KEYS[t.action]]++;
    if (new Date(t.doneAt).toISOString().slice(0, 10) === day) out.today++;
  }
  return out;
}

const hashCode = (code: string): string => createHash("sha256").update(`outreach-pair:${code.trim().toUpperCase()}`).digest("hex");

/** A one-time code to type into the extension while signed in to the account's LinkedIn profile. Valid 15 minutes; only its hash is kept. */
export function liPairStart(id: string, now = Date.now()): { ok: true; code: string; expiresAt: number } | Fail {
  return mutate((db) => {
    const a = db.liAccounts.find((x) => x.id === id);
    if (!a) return fail(404, "LinkedIn account not found.");
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = randomBytes(8);
    const code = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("").replace(/(.{4})(.{4})/, "$1-$2");
    a.pairHash = hashCode(code); a.pairExpires = now + 15 * 60_000;
    return { ok: true as const, code, expiresAt: a.pairExpires };
  });
}

export function liPairStatus(id: string): { ok: true; connected: boolean; paused: boolean; pauseReason?: string } | Fail {
  const a = load().liAccounts.find((x) => x.id === id);
  return a ? { ok: true, connected: Boolean(a.connectedAt), paused: a.paused, pauseReason: a.pauseReason } : fail(404, "LinkedIn account not found.");
}

/** The extension, signed in to a LinkedIn profile, sends the code and the profile link. It must be the profile the owner added. */
export function completePairing(codeRaw: unknown, urlRaw: unknown, now = Date.now()): { ok: true; accountId: string; name: string } | Fail {
  const code = typeof codeRaw === "string" ? codeRaw.trim() : "";
  const url = cleanLinkedin(urlRaw);
  if (!code || !url) return fail(400, "Open your own LinkedIn profile page, then enter the code.");
  return mutate((db) => {
    const a = db.liAccounts.find((x) => x.pairHash && x.pairHash === hashCode(code) && (x.pairExpires ?? 0) > now);
    if (!a) return fail(404, "That code isn't valid or has expired. Make a new one in Outreach.");
    if (a.url !== url) return fail(409, "That is a different LinkedIn profile from the one you added for this account. Open the right profile and try again.");
    a.connectedAt = now; delete a.pairHash; delete a.pairExpires; delete a.pauseReason;
    return { ok: true as const, accountId: a.id, name: a.name };
  });
}

/** Most connection requests one account may send in a day through the extension, whatever a campaign asks for. */
export const AUTO_CONNECT_CEILING = 20;

/** The connection-request to-dos the extension may work through now for this account: open, assigned to it, within today's number. */
export function extensionTasks(accountId: string, now = Date.now()): { ok: true; remaining: number; tasks: { id: string; url: string; name: string; note: string }[]; hint: string } | Fail {
  const db = load();
  const a = db.liAccounts.find((x) => x.id === accountId);
  if (!a) return fail(404, "LinkedIn account not found.");
  if (!a.connectedAt) return fail(409, "Connect this account first.");
  const day = new Date(now).toISOString().slice(0, 10);
  const doneToday = db.tasks.filter((t) => t.accountId === accountId && t.action === "connect" && t.doneAt && new Date(t.doneAt).toISOString().slice(0, 10) === day).length;
  const remaining = a.paused ? 0 : Math.max(0, AUTO_CONNECT_CEILING - doneToday);
  // Connection requests are sent only for a campaign that has an ideal customer profile (ICP): the company says who it wants to reach first.
  const hasIcp = (campaignId: string) => { const c = db.campaigns.find((x) => x.id === campaignId); return !!c?.icpId && db.icps.some((i) => i.id === c.icpId); };
  const open = db.tasks.filter((t) => t.accountId === accountId && t.action === "connect" && !t.doneAt && !t.skippedAt);
  const tasks = a.paused ? [] : open.filter((t) => hasIcp(t.campaignId)).slice(0, remaining).map((t) => {
    const p = db.prospects.find((x) => x.id === t.prospectId);
    return { id: t.id, url: p?.linkedin ?? "", name: p ? `${p.firstName} ${p.lastName}`.trim() : "", note: t.note.slice(0, 300) };
  }).filter((t) => t.url);
  const noIcp = !a.paused && open.length > 0 && !open.some((t) => hasIcp(t.campaignId));
  return { ok: true, remaining, tasks, hint: tasks.length ? "" : noIcp ? "The campaign has no ideal customer profile (ICP). Choose one in the campaign, or define it in LinkedIn, Ideal customers (ICP): connection requests are sent only to a persona you described." : whyNothing(db, a, remaining) };
}

/** In plain words, why the extension has nothing to send for this account right now. */
function whyNothing(db: Db, a: LinkedinAccount, remaining: number): string {
  if (a.paused) return a.pauseReason ? `This account is paused in Outreach. ${a.pauseReason}` : "This account is paused in Outreach. Resume it under LinkedIn accounts.";
  if (remaining === 0) return "Today's number of connection requests for this account is used up. Try again tomorrow.";
  const mine = db.campaigns.filter((c) => c.liAccountIds?.includes(a.id) && c.steps.some((s) => s.type === "linkedin" && s.action === "connect"));
  if (!mine.length) return "No campaign sends connection requests from this account yet. In Outreach, LinkedIn accounts, press Automate connection requests.";
  const running = mine.filter((c) => c.status === "running");
  if (!running.length) return "Your connection-request campaign isn't running. Launch or resume it on the Campaigns page.";
  const ids = new Set(running.map((c) => c.id));
  const waiting = db.enrollments.filter((e) => ids.has(e.campaignId) && e.status === "active").length;
  const r = running[0].rules;
  const sched = scheduleOf(db, running[0]);
  if (!waiting) return "Nobody is in the campaign yet. Check that its saved search has matches and that they have a reason for contact set (Prospects, My lists, LinkedIn capture).";
  return `${waiting} people are waiting, but their to-dos are only created inside the campaign's ${sched ? `schedule "${sched.name}" (${describeSchedule(sched)}, ${sched.timezone})` : `working window (${r.windowStart}:00 to ${r.windowEnd}:00${r.weekdaysOnly ? ", weekdays" : ""}, your time zone)`} when the schedule runs. Press "Run a pass now" on the Campaigns page, or try again then.`;
}

export type Outcome = "sent" | "pending" | "already" | "cannot" | "limit" | "checkpoint";

/** The extension reports what happened to one request. A LinkedIn limit or a checkpoint pauses the account until the owner resumes it. */
export function extensionResult(taskId: string, outcome: unknown, now = Date.now()): { ok: true; paused: boolean } | Fail {
  const o = outcome as Outcome;
  if (!["sent", "pending", "already", "cannot", "limit", "checkpoint"].includes(o)) return fail(400, "Unknown outcome.");
  return mutate((db) => {
    const t = db.tasks.find((x) => x.id === taskId);
    if (!t || t.doneAt || t.skippedAt) return fail(404, "That to-do isn't open.");
    const acct = db.liAccounts.find((x) => x.id === t.accountId);
    if (o === "limit" || o === "checkpoint") {
      if (acct) { acct.paused = true; acct.pauseReason = o === "limit" ? "LinkedIn said the weekly invitation limit was reached. Resume when it resets." : "LinkedIn asked for a security check. Sign in to LinkedIn, complete it, then resume."; }
      return { ok: true as const, paused: true };
    }
    completeTask(db, taskId, o === "cannot" ? { skipped: true } : { connected: o === "already" }, now);
    if (o === "sent" || o === "pending" || o === "already") t.outcome = o;
    return { ok: true as const, paused: false };
  });
}

export interface ConnectCampaignInput { icpId?: unknown; accountIds?: unknown; note?: unknown; perDay?: unknown }

/** Connection requests to an ideal customer profile (ICP): the ICP's saved people search is the audience, its connection note is sent with each
 *  request (unless another is given), and the extension works through them within the daily number. There must be an ICP first.
 *  After acceptance the campaign waits, then marks the person warm (or cold). */
export function connectCampaignSpec(input: ConnectCampaignInput): { ok: true; spec: Record<string, unknown> } | Fail {
  const db = load();
  if (!db.icps.length) return fail(400, "Define your ideal customer profile (ICP) first: LinkedIn, Ideal customers (ICP). Connection requests are sent to that persona.");
  const icp = db.icps.find((x) => x.id === input.icpId);
  if (!icp) return fail(400, "Choose the ideal customer profile (ICP) these connection requests are for.");
  const search = db.searches.find((x) => x.id === icp.searchId && x.kind === "people");
  if (!search) return fail(400, "This profile's people search is missing. Open the profile and save it again.");
  const accounts = (Array.isArray(input.accountIds) ? input.accountIds : []).filter((id): id is string => typeof id === "string" && db.liAccounts.some((a) => a.id === id && !a.paused));
  if (!accounts.length) return fail(400, "Choose at least one LinkedIn account that isn't paused.");
  const note = (typeof input.note === "string" && input.note.trim() ? input.note : icp.note).replace(/\r/g, "").trim();
  if (note.length > 280) return fail(400, "A connection note can be at most 300 characters once names are filled in. Keep this under 280.");
  const perDay = Math.min(AUTO_CONNECT_CEILING, Math.max(1, Math.round(Number(input.perDay)) || 15));
  const steps = [
    { id: "s1", type: "linkedin", action: "connect", note, next: "s2" },
    { id: "s2", type: "condition", condition: "connected", waitDays: 5, yes: "s3", no: "s4" },
    { id: "s3", type: "goal", goal: "warm" },
    { id: "s4", type: "goal", goal: "cold" },
  ];
  return { ok: true, spec: { name: `Connection requests: ${icp.name}`.slice(0, 80), icpId: icp.id, trigger: { kind: "search", searchId: search.id }, liAccountIds: accounts, steps, rules: { linkedinDaily: { connect: perDay }, windowStart: 9, windowEnd: 18, weekdaysOnly: true, stopOnReply: true } } };
}

// ── Schedules ────────────────────────────────────────────────────────────────

/** Saves a schedule (new, or `id` to change one). A campaign that uses it follows the change from its next run. */
export function saveSchedule(raw: unknown, id?: string, now = Date.now()): { ok: true; schedule: Schedule } | Fail {
  const c = cleanSchedule(raw);
  if (!c.ok) return fail(400, c.error);
  return mutate((db) => {
    const cur = id ? db.schedules.find((x) => x.id === id) : undefined;
    if (id && !cur) return fail(404, "That schedule doesn't exist.");
    if (!cur && db.schedules.length >= MAX_SCHEDULES) return fail(409, `You can keep up to ${MAX_SCHEDULES} schedules. Delete one first.`);
    if (db.schedules.some((x) => x.id !== cur?.id && x.name.toLowerCase() === c.name.toLowerCase())) return fail(409, "Another schedule already has that name.");
    const schedule: Schedule = { id: cur?.id ?? newId("sc"), name: c.name, timezone: c.timezone, days: c.days, createdAt: cur?.createdAt ?? now, updatedAt: now };
    if (cur) Object.assign(cur, schedule); else db.schedules.push(schedule);
    return { ok: true as const, schedule };
  });
}

/** Deleting a schedule frees the campaigns that used it: they go back to the working window in their rules. */
export function deleteSchedule(id: string): { ok: true; released: number } | Fail {
  return mutate((db) => {
    if (!db.schedules.some((x) => x.id === id)) return fail(404, "That schedule doesn't exist.");
    db.schedules = db.schedules.filter((x) => x.id !== id);
    let released = 0;
    for (const c of db.campaigns) if (c.scheduleId === id) { delete c.scheduleId; released++; }
    return { ok: true as const, released };
  });
}

/** The Reports page: Email, LinkedIn and General numbers for a date range, with a time series. */
export const report = (p: ReportParams, now = Date.now()) => buildReport(load(), p, now);
export const reportExport = (p: ReportParams & { tab?: unknown; columns?: unknown }, origin: string, now = Date.now()) => exportRecipients(load(), p, origin, now);
