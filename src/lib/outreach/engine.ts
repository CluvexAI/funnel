// The campaign engine: who gets enrolled, which step runs next, and every limit that stops a send. It works on a plain `Db`
// object with an injected clock and mailer, so it is fully testable and the store stays a thin save/load layer.
//
// LinkedIn steps never run on their own. They become tasks for the person to do in their own browser (with the profile link,
// the note to paste and daily ceilings), and the sequence moves on when they mark the task done.

import { dayKeyTz, inSchedule, nextInSchedule } from "./schedule";
import { isConnected, type Schedule, type Icp, type NetworkEntry, type SearchLogEntry,
  DEFAULT_RULES, LINKEDIN_DAILY, DEAL_STAGES, type CrmTask, type TeamMember, type Folder, type LinkedinAccount, type Basis, type Campaign, type Deal, type DealStage, type Enrollment, type EventKind, type LinkedinTask, type OutEvent, type Prospect, type ProspectList, type Rules,
  type Sender, type SendingDomain, type Step, type Suppression, newId, domainOf,
} from "./model";
import { render, toHtml, variablesFor, withUnsubscribe } from "./template";
import type { Filters } from "./search";
import type { LiRecord } from "./linkedin-db";
import { allowedToday, peerMessage, peerTarget, warmDay } from "./warmup";

export interface SavedSearch { id: string; name: string; kind: "people" | "companies"; filters: Filters; createdAt: number }

export interface Db {
  version: 1;
  lists: ProspectList[];
  prospects: Prospect[];
  senders: Sender[];
  campaigns: Campaign[];
  enrollments: Enrollment[];
  events: OutEvent[];
  tasks: LinkedinTask[];
  suppressions: Suppression[];
  deals: Deal[];
  crmTasks: CrmTask[];
  team: TeamMember[];
  liAccounts: LinkedinAccount[];
  folders: Folder[];
  searches: SavedSearch[];
  /** LinkedIn records, used only until the InsForge table linkedin_records exists (see linkedin-db.ts). */
  linkedin: LiRecord[];
  /** AI searches used today (the counter on the prompt box, like "0/10"). Reading a sentence with the built-in reader is not counted. */
  aiSearch: { day: string; n: number };
  /** Google searches run for the Prospects form today. */
  googleSearch: { day: string; n: number };
  /** My network: connections read from each LinkedIn account. */
  network: NetworkEntry[];
  /** Ideal customer profiles (ICP). A campaign with LinkedIn steps needs one. */
  icps: Icp[];
  /** Named weekly schedules a campaign can run in. */
  schedules: Schedule[];
  /** Domains connected for done-for-you mailboxes (DNS records to publish, then verified). */
  domains: SendingDomain[];
  /** What the AI Employee searched, newest last (the last 300). */
  searchLog: SearchLogEntry[];
  /** LinkedIn capture from the browser extension: only a hash of the token is kept. */
  capture: { tokenHash: string; listId: string; basis: Basis };
  /** Postal address / sender identity line added to every email (CAN-SPAM and similar require one). */
  identity: { company: string; address: string };
}
export const emptyDb = (): Db => ({ version: 1, lists: [], prospects: [], senders: [], campaigns: [], enrollments: [], events: [], tasks: [], suppressions: [], deals: [], crmTasks: [], team: [], liAccounts: [], folders: [], searches: [], linkedin: [], aiSearch: { day: "", n: 0 }, googleSearch: { day: "", n: 0 }, network: [], searchLog: [], icps: [], schedules: [], domains: [], capture: { tokenHash: "", listId: "", basis: "unknown" }, identity: { company: "", address: "" } });

export interface Mail { to: string; subject: string; text: string; html: string; messageId: string; unsubscribeUrl: string; sender: Sender }
export type MailResult = { ok: true } | { ok: false; error: string; permanent: boolean };
export interface Deps { now: number; send: (m: Mail) => Promise<MailResult>; link: (kind: "u" | "o" | "c", enrollmentId: string) => string }

export const dayKey = (t: number, offsetMin: number): string => new Date(t + offsetMin * 60000).toISOString().slice(0, 10);

/** Is this moment inside the campaign's sending window (local hours, weekdays, start and end dates)? */
export function inWindow(t: number, r: Rules): boolean {
  if (r.startAt && t < r.startAt) return false;
  if (r.endAt && t > r.endAt) return false;
  const local = new Date(t + r.timezoneOffsetMin * 60000);
  if (r.weekdaysOnly && [0, 6].includes(local.getUTCDay())) return false;
  const h = local.getUTCHours();
  return h >= r.windowStart && h < r.windowEnd;
}

/** The next time the window opens, so a deferred send isn't retried every minute. */
export function nextWindow(t: number, r: Rules): number {
  // Quarter-hour steps so time zones that aren't on the hour (India is +5:30) land on the real opening time.
  const q = 15 * 60000;
  for (let i = 1; i <= 96 * 8; i++) { const c = Math.floor(t / q) * q + i * q; if (inWindow(c, r)) return c; }
  return t + 24 * 3600000;
}

/** The schedule a campaign runs in, if it has one that still exists. */
export const scheduleOf = (db: Pick<Db, "schedules">, c: Pick<Campaign, "scheduleId">): Schedule | undefined => (c.scheduleId ? db.schedules.find((x) => x.id === c.scheduleId) : undefined);
/** "Today" for a campaign's daily limits: in the schedule's time zone when it has one. */
export const campaignDay = (db: Pick<Db, "schedules">, c: Pick<Campaign, "scheduleId" | "rules">, t: number): string => { const s = scheduleOf(db, c); return s ? dayKeyTz(t, s.timezone) : dayKey(t, c.rules.timezoneOffsetMin); };
/** Is this moment inside the campaign's schedule (or its working window, without one)? Start and end dates in the rules still apply. */
export const campaignInWindow = (db: Pick<Db, "schedules">, c: Pick<Campaign, "scheduleId" | "rules">, t: number): boolean => { const s = scheduleOf(db, c); return s ? inSchedule(t, s, c.rules) : inWindow(t, c.rules); };
export const campaignNextWindow = (db: Pick<Db, "schedules">, c: Pick<Campaign, "scheduleId" | "rules">, t: number): number => { const s = scheduleOf(db, c); return s ? nextInSchedule(t, s, c.rules) : nextWindow(t, c.rules); };

export const isSuppressed = (db: Db, p: Pick<Prospect, "email" | "linkedin" | "domain">): string => {
  for (const s of db.suppressions) {
    if (s.kind === "email" && p.email && s.value === p.email.toLowerCase()) return `On your do-not-contact list (${s.reason || "email"}).`;
    if (s.kind === "domain" && (p.domain === s.value || (p.email && domainOf(p.email) === s.value))) return `Domain ${s.value} is on your do-not-contact list.`;
    if (s.kind === "linkedin" && p.linkedin && p.linkedin === s.value) return "LinkedIn profile is on your do-not-contact list.";
  }
  return "";
};

const stepOf = (c: Campaign, id: string): Step | undefined => c.steps.find((s) => s.id === id);
/** The step after `s`: its explicit link, else the next one in the list. "end" or running off the list ends the sequence. */
const after = (c: Campaign, s: Step, branch?: "yes" | "no"): string => {
  const explicit = branch === "yes" ? s.yes : branch === "no" ? s.no : s.next;
  if (explicit) return explicit;
  const i = c.steps.findIndex((x) => x.id === s.id);
  return c.steps[i + 1]?.id ?? "end";
};

const STAGE_RANK = (s: DealStage): number => DEAL_STAGES.indexOf(s);

/** One deal per person per campaign. Never moves a deal backwards, and never touches a won or lost one. */
export function ensureDeal(db: Db, e: Enrollment, stage: DealStage, now: number): Deal | null {
  const c = db.campaigns.find((x) => x.id === e.campaignId);
  const p = db.prospects.find((x) => x.id === e.prospectId);
  if (!c || !p || !c.rules.autoDeal) return null;
  const cur = db.deals.find((d) => d.prospectId === p.id && d.campaignId === c.id);
  if (cur) { if (!["won", "lost"].includes(cur.stage) && STAGE_RANK(stage) > STAGE_RANK(cur.stage)) { cur.stage = stage; cur.updatedAt = now; } return cur; }
  const d: Deal = { id: newId("dl"), title: `${`${p.firstName} ${p.lastName}`.trim() || p.email || "Prospect"}${p.company ? ` · ${p.company}` : ""}`, prospectId: p.id, campaignId: c.id, stage, value: 0, note: "", source: "auto", createdAt: now, updatedAt: now, contactName: `${p.firstName} ${p.lastName}`.trim(), contactEmail: p.email, contactLinkedin: p.linkedin, listId: p.listId, activity: [{ id: newId("ac"), kind: "created", text: `Created automatically from the campaign "${c.name}".`, at: now }] };
  db.deals.push(d);
  return d;
}

export function record(db: Db, e: Enrollment, kind: EventKind, at: number, detail?: string): void {
  e.events.push(kind);
  db.events.push({ id: newId("ev"), enrollmentId: e.id, campaignId: e.campaignId, kind, at, detail });
  if (db.events.length > 20000) db.events.splice(0, db.events.length - 20000);
}

export interface EnrollReport { enrolled: number; skipped: { prospectId: string; why: string }[] }

/** Put every eligible prospect of the campaign's lists into the sequence. Safe to run again: new list members join, nobody is added twice. */
export function enroll(db: Db, c: Campaign, now: number): EnrollReport {
  const out: EnrollReport = { enrolled: 0, skipped: [] };
  const first = c.steps[0];
  if (!first) return out;
  const needsEmail = c.steps.some((s) => s.type === "email");
  for (const p of db.prospects) {
    if (p.trashedAt || !c.listIds.includes(p.listId)) continue;
    if (db.enrollments.some((e) => e.campaignId === c.id && e.prospectId === p.id)) continue;
    const why = ineligible(db, c, p, needsEmail);
    if (why) { out.skipped.push({ prospectId: p.id, why }); continue; }
    db.enrollments.push({ id: newId("en"), campaignId: c.id, prospectId: p.id, stepId: first.id, status: "active", nextRunAt: Math.max(now, c.rules.startAt || 0), threadId: `${newId("t")}`, events: [], enrolledAt: now });
    out.enrolled++;
  }
  return out;
}

/** Why a prospect would be skipped by a campaign with the default rules, or "" when they would be contacted. */
export const prospectEligibility = (db: Db, p: Prospect, needsEmail: boolean, rules: Rules = DEFAULT_RULES): string => ineligible(db, { id: "", rules } as Campaign, p, needsEmail);

function ineligible(db: Db, c: Campaign, p: Prospect, needsEmail: boolean): string {
  if (p.basis === "unknown") return "No lawful basis recorded (set why you may contact them).";
  const sup = isSuppressed(db, p);
  if (sup) return sup;
  if (needsEmail) {
    if (!p.email) return "No email address.";
    if (c.rules.verifiedOnly && p.emailStatus !== "valid") return `Email is ${p.emailStatus === "unknown" ? "not verified yet" : p.emailStatus}: only verified emails are sent to.`;
    if (c.rules.skipStatuses.includes(p.emailStatus)) return `Email is ${p.emailStatus}.`;
    if (c.rules.skipDuplicates && db.enrollments.some((e) => e.campaignId !== c.id && ["active", "waiting-task"].includes(e.status) && db.prospects.find((x) => x.id === e.prospectId)?.email === p.email)) return "Already in another running campaign.";
  } else if (!p.linkedin) return "No LinkedIn profile link.";
  return "";
}

const hash = (s: string): number => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); };

/** The sender with the most room left today (rotation), or undefined when every mailbox is at its limit or paused. */
export function pickSender(db: Db, c: Campaign, now: number, used: Map<string, number>): Sender | undefined {
  const day = campaignDay(db, c, now);
  const ok = db.senders.filter((s) => c.senderIds.includes(s.id) && !s.paused && isConnected(s)); // only a mailbox whose login was checked and worked sends
  let best: Sender | undefined, bestLeft = 0;
  for (const s of ok) {
    const sent = (s.sentToday.day === day ? s.sentToday.n : 0) + (used.get(s.id) ?? 0);
    const left = allowedToday(s, now) - sent;
    if (left > bestLeft) { best = s; bestLeft = left; }
  }
  return best;
}

export interface RunReport { sent: number; deferred: number; failed: number; tasks: number; advanced: number; finished: number; warmed: number }

/** One scheduler pass over a running campaign. Follow-ups go before first emails so the daily limits don't starve existing threads. */
export async function runCampaign(db: Db, c: Campaign, deps: Deps): Promise<RunReport> {
  const rep: RunReport = { sent: 0, deferred: 0, failed: 0, tasks: 0, advanced: 0, finished: 0, warmed: 0 };
  const now = deps.now;
  if (c.status !== "running") return rep;
  if (c.rules.endAt && now > c.rules.endAt) { c.status = "done"; return rep; }
  enroll(db, c, now); // list members added since launch
  const day = campaignDay(db, c, now);
  const used = new Map<string, number>();
  const sentToday = db.events.filter((e) => e.campaignId === c.id && e.kind === "sent" && campaignDay(db, c, e.at) === day).length;
  let campaignLeft = c.rules.dailyLimit - sentToday;
  let newLeft = c.rules.newPerDay - db.events.filter((e) => e.campaignId === c.id && e.kind === "sent" && e.detail?.startsWith("first") && campaignDay(db, c, e.at) === day).length;

  const due = db.enrollments.filter((e) => e.campaignId === c.id && e.status === "active" && e.nextRunAt <= now)
    .sort((a, b) => Number(a.events.includes("sent")) === Number(b.events.includes("sent")) ? a.nextRunAt - b.nextRunAt : a.events.includes("sent") ? -1 : 1);

  for (const e of due) {
    const p = db.prospects.find((x) => x.id === e.prospectId);
    if (!p || p.trashedAt) { e.status = "stopped"; e.note = "Prospect removed."; continue; }
    // Hop through non-sending steps in one pass (bounded so a loop in the graph can't hang the tick).
    for (let hops = 0; hops < 12; hops++) {
      if (e.status !== "active" || e.nextRunAt > now) break;
      const sup = isSuppressed(db, p);
      if (sup) { e.status = "stopped"; e.note = sup; break; }
      const s = e.stepId === "end" ? undefined : stepOf(c, e.stepId);
      if (!s) { e.status = "done"; rep.finished++; break; }

      if (s.type === "delay") { e.nextRunAt = now + (s.days ?? 0) * 86400000 + (s.hours ?? 0) * 3600000; e.stepId = after(c, s); rep.advanced++; continue; }
      if (s.type === "goal") { e.goal = s.goal; e.status = "done"; rep.finished++; record(db, e, "task-done", now, `goal:${s.goal}`); if (s.goal === "hot" || s.goal === "warm") ensureDeal(db, e, "contacted", now); break; }
      if (s.type === "condition") {
        // First visit: wait. Second visit (after the wait): look for the event and branch.
        if (!e.note?.startsWith(`wait:${s.id}`)) { e.note = `wait:${s.id}`; e.nextRunAt = now + (s.waitDays ?? 3) * 86400000; break; }
        const kind = s.condition === "connected" ? "connected" : s.condition === "replied" ? "reply" : s.condition === "clicked" ? "click" : "open";
        e.note = undefined;
        e.stepId = after(c, s, e.events.includes(kind) ? "yes" : "no"); rep.advanced++; continue;
      }
      if (s.type === "linkedin") {
        const action = s.action ?? "view-profile";
        // Only connection requests are run (by the extension). Any other LinkedIn action in an older campaign is passed over, not left waiting for a to-do nobody can see.
        if (action !== "connect") { e.stepId = after(c, s); rep.advanced++; e.note = "Only connection requests are run now: this LinkedIn step was skipped."; continue; }
        if (!campaignInWindow(db, c, now)) { e.nextRunAt = campaignNextWindow(db, c, now); rep.deferred++; break; } // to-dos show up during the working window, like emails
        const cap = Math.min(LINKEDIN_DAILY[action], c.rules.linkedinDaily?.[action] ?? Infinity);
        const today = (t: LinkedinTask) => t.action === action && campaignDay(db, c, t.dueAt) === day;
        // The to-do goes to the campaign's LinkedIn account with the most room today (limits are per account); older campaigns without accounts share one count.
        let accountId: string | undefined;
        if (c.liAccountIds !== undefined) {
          const load = (id: string) => db.tasks.filter((t) => t.accountId === id && today(t)).length;
          const open = db.liAccounts.filter((a) => c.liAccountIds!.includes(a.id) && !a.paused && load(a.id) < cap).sort((a, b) => load(a.id) - load(b.id))[0];
          if (!open) { e.nextRunAt = now + 6 * 3600000; rep.deferred++; break; } // every account is at its daily number (or paused): look again later
          accountId = open.id;
        } else if (db.tasks.filter(today).length >= cap) { e.nextRunAt = now + 6 * 3600000; rep.deferred++; break; }
        if (!p.linkedin) { e.stepId = after(c, s); rep.advanced++; e.note = "No LinkedIn link: step skipped."; continue; }
        db.tasks.push({ id: newId("tk"), enrollmentId: e.id, campaignId: c.id, prospectId: p.id, action, note: render(s.note ?? "", variablesFor(p, "")).text, accountId, dueAt: now });
        e.status = "waiting-task"; rep.tasks++; break;
      }
      // email
      // Checked again at the moment of sending: the address may have been re-verified, or edited, since the person was enrolled.
      if (c.rules.verifiedOnly && p.emailStatus !== "valid") { e.status = "skipped"; e.note = `Email is ${p.emailStatus}: only verified emails are sent to.`; break; }
      if (!campaignInWindow(db, c, now)) { e.nextRunAt = campaignNextWindow(db, c, now); rep.deferred++; break; }
      const isFirst = !e.events.includes("sent");
      if (campaignLeft <= 0 || (isFirst && newLeft <= 0)) { e.nextRunAt = campaignNextWindow(db, c, now + 12 * 3600000); rep.deferred++; break; }
      const sender = pickSender(db, c, now, used);
      if (!sender) { e.nextRunAt = campaignNextWindow(db, c, now + 12 * 3600000); rep.deferred++; break; }
      const variant = s.variantB && (e.variant ? e.variant === "B" : hash(e.id) % 2 === 1) ? "B" : "A";
      e.variant = variant;
      const src = variant === "B" && s.variantB ? s.variantB : { subject: s.subject ?? "", body: s.body ?? "" };
      const vars = variablesFor(p, sender.fromName);
      const subj = render(src.subject, vars), body = render(src.body, vars);
      const missing = [...subj.missing, ...body.missing];
      if (missing.length && c.rules.missing === "skip") { e.status = "skipped"; e.note = `Missing ${missing.join(", ")} for this prospect.`; break; }
      const unsub = deps.link("u", e.id);
      const identity = [db.identity.company, db.identity.address].filter(Boolean).join(", ");
      const text = withUnsubscribe(body.text, unsub, identity);
      const pixel = c.rules.trackOpens ? `<img src="${deps.link("o", e.id)}" width="1" height="1" alt="" style="display:none">` : "";
      const html = toHtml(text, c.rules.trackClicks ? (u) => { if (u === unsub) return u; e.links ??= []; let i = e.links.indexOf(u); if (i < 0 && e.links.length < 30) i = e.links.push(u) - 1; return i < 0 ? u : `${deps.link("c", e.id)}?n=${i}`; } : (u) => u, pixel);
      const res = await deps.send({ to: p.email, subject: subj.text.replace(/[\r\n]+/g, " "), text, html, messageId: `<${e.threadId}.${hops}.${Math.floor(now / 1000)}@outreach.local>`, unsubscribeUrl: unsub, sender });
      if (res.ok) {
        const today = sender.sentToday.day === day ? sender.sentToday.n : 0;
        sender.sentToday = { day, n: today + 1 };
        sender.lastError = "";
        used.set(sender.id, 0);
        campaignLeft--; if (isFirst) newLeft--;
        record(db, e, "sent", now, `${isFirst ? "first" : "follow"}:${variant}:${s.id}`);
        e.senderId = sender.id; e.attempts = 0;
        e.stepId = after(c, s); rep.sent++;
        if (e.stepId === "end") { e.status = "done"; rep.finished++; } // that was the last step
        else e.nextRunAt = now + 60000; // the following step (usually a delay) takes over on the next pass
        break; // one email per prospect per pass
      }
      if (res.permanent) {
        e.status = "bounced"; record(db, e, "bounce", now, res.error.slice(0, 200)); p.emailStatus = "invalid"; p.emailNote = "Bounced.";
        if (!db.suppressions.some((x) => x.kind === "email" && x.value === p.email)) db.suppressions.push({ kind: "email", value: p.email, reason: "bounced", at: now });
        rep.failed++; break;
      }
      sender.lastError = res.error.slice(0, 200);
      e.attempts = (e.attempts ?? 0) + 1;
      if (e.attempts >= 3) { e.status = "stopped"; e.note = `Sending failed 3 times: ${res.error.slice(0, 120)}`; if (/auth|login|credential|535/i.test(res.error)) sender.paused = true; }
      else e.nextRunAt = now + 3600000;
      rep.failed++; break;
    }
  }
  if (!db.enrollments.some((e) => e.campaignId === c.id && ["active", "waiting-task"].includes(e.status)) && db.enrollments.some((e) => e.campaignId === c.id)) c.status = "done";
  return rep;
}

/** The person did a LinkedIn task by hand; the sequence continues. `connected` records that a connection request was accepted. */
export function completeTask(db: Db, taskId: string, opts: { skipped?: boolean; connected?: boolean }, now: number): boolean {
  const t = db.tasks.find((x) => x.id === taskId);
  if (!t || t.doneAt || t.skippedAt) return false;
  const e = db.enrollments.find((x) => x.id === t.enrollmentId);
  if (opts.skipped) t.skippedAt = now; else t.doneAt = now;
  if (!e) return true;
  const c = db.campaigns.find((x) => x.id === e.campaignId);
  const s = c && stepOf(c, e.stepId);
  if (!opts.skipped) record(db, e, "task-done", now, t.action);
  if (opts.connected) record(db, e, "connected", now);
  if (c && s && e.status === "waiting-task") { e.stepId = after(c, s); e.status = "active"; e.nextRunAt = now; }
  return true;
}

/** An unsubscribe click, a reply or a bounce: everything for that person stops, and an unsubscribe is remembered for good. */
export function markEvent(db: Db, enrollmentId: string, kind: "reply" | "unsubscribe", now: number): boolean {
  const e = db.enrollments.find((x) => x.id === enrollmentId);
  const p = e && db.prospects.find((x) => x.id === e.prospectId);
  if (!e || !p) return false;
  record(db, e, kind, now);
  if (kind === "unsubscribe") {
    if (p.email && !db.suppressions.some((s) => s.kind === "email" && s.value === p.email)) db.suppressions.push({ kind: "email", value: p.email.toLowerCase(), reason: "unsubscribed", at: now });
    for (const x of db.enrollments) if (x.prospectId === p.id && ["active", "waiting-task"].includes(x.status)) x.status = "unsubscribed";
    e.status = "unsubscribed";
    return true;
  }
  const c = db.campaigns.find((x) => x.id === e.campaignId);
  ensureDeal(db, e, "replied", now);
  if (c?.rules.stopOnReply) e.status = "replied";
  if (c?.rules.stopOnCompanyReply && p.domain) {
    for (const x of db.enrollments) {
      if (x.id === e.id || x.campaignId !== e.campaignId || !["active", "waiting-task"].includes(x.status)) continue;
      const q = db.prospects.find((y) => y.id === x.prospectId);
      if (q && q.domain === p.domain) { x.status = "stopped"; x.note = "Someone at the same company replied."; }
    }
  }
  return true;
}

export interface Stats { liDone: number; enrolled: number; sent: number; opens: number; clicks: number; replies: number; bounces: number; unsubscribes: number; connected: number; tasksOpen: number; hot: number; warm: number; cold: number; skipped: number; byStep: { id: string; sent: number; opens: number; clicks: number; replies: number }[]; variants: { A: number; B: number } }

export function statsFor(db: Db, campaignId: string): Stats {
  const evs = db.events.filter((e) => e.campaignId === campaignId);
  const en = db.enrollments.filter((e) => e.campaignId === campaignId);
  const count = (k: EventKind) => evs.filter((e) => e.kind === k).length;
  const c = db.campaigns.find((x) => x.id === campaignId);
  const sentEvents = evs.filter((e) => e.kind === "sent");
  const stepOfEvent = (e: OutEvent) => e.detail?.split(":")[2] ?? "";
  const byStep = (c?.steps ?? []).filter((s) => s.type === "email").map((s) => ({ id: s.id, sent: sentEvents.filter((e) => stepOfEvent(e) === s.id).length, opens: 0, clicks: 0, replies: 0 }));
  return {
    liDone: evs.filter((x) => x.kind === "task-done" && !x.detail?.startsWith("goal:")).length,
    enrolled: en.length, sent: count("sent"), opens: count("open"), clicks: count("click"), replies: count("reply"), bounces: count("bounce"), unsubscribes: count("unsubscribe"), connected: count("connected"),
    tasksOpen: db.tasks.filter((t) => t.campaignId === campaignId && !t.doneAt && !t.skippedAt).length,
    hot: en.filter((e) => e.goal === "hot").length, warm: en.filter((e) => e.goal === "warm").length, cold: en.filter((e) => e.goal === "cold").length,
    skipped: en.filter((e) => e.status === "skipped").length, byStep,
    variants: { A: sentEvents.filter((e) => e.detail?.split(":")[1] === "A").length, B: sentEvents.filter((e) => e.detail?.split(":")[1] === "B").length },
  };
}

/** Warming mailboxes send each other a few short messages a day (see warmup.ts). Returns how many went out. */
export async function runWarmup(db: Db, now: number, send: (m: Mail) => Promise<MailResult>): Promise<number> {
  const warm = db.senders.filter((s) => s.warmup?.on && !s.paused && isConnected(s));
  if (warm.length < 2) return 0;
  const day = dayKey(now, DEFAULT_TZ);
  const hour = new Date(now + DEFAULT_TZ * 60000).getUTCHours();
  if (hour < 9 || hour >= 19) return 0;
  let sent = 0;
  for (const s of warm) {
    const w = s.warmup!;
    if (w.sent.day !== day) w.sent = { day, n: 0 };
    const target = Math.min(peerTarget(s, now), Math.max(0, allowedToday(s, now) - (s.sentToday.day === day ? s.sentToday.n : 0)));
    if (w.sent.n >= target) continue;
    const peers = warm.filter((p) => p.id !== s.id);
    const to = peers[(warmDay(s, now) + w.sent.n) % peers.length];
    const msg = peerMessage(warmDay(s, now) * 13 + w.sent.n * 5 + s.fromEmail.length, s.fromName);
    const r = await send({ to: to.fromEmail, subject: msg.subject, text: msg.text, html: `<div style="font-family:system-ui,sans-serif;font-size:15px;white-space:pre-wrap">${msg.text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</div>`, messageId: `<w${now}.${s.id}.${w.sent.n}@outreach.local>`, unsubscribeUrl: "", sender: s });
    if (r.ok) { w.sent.n++; s.sentToday = { day, n: (s.sentToday.day === day ? s.sentToday.n : 0) + 1 }; sent++; s.lastError = ""; }
    else { s.lastError = r.error.slice(0, 200); if (/auth|login|credential|535/i.test(r.error)) s.paused = true; }
  }
  return sent;
}
const DEFAULT_TZ = 330;
