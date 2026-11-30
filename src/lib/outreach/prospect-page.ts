// A prospect's own page (like Snov.io's): details, tags, a timeline of what happened (added, notes, emails, LinkedIn messages prepared, phone
// lookups), a one-to-one email composer, and a phone number lookup. Server only; every function works inside the caller's workspace.
//
// One-to-one email follows the same rules as a campaign: not on the do-not-contact list, a reason for contact on file, the mailbox's daily
// limit, a business name and address in the footer, and an unsubscribe link that works without an enrollment. Replies are not tracked here.

import { allowedToday } from "./warmup";
import { dayKey, isSuppressed } from "./engine";
import { blanksIn } from "./email-library";
import { sendCampaignMail } from "./mailer";
import { cleanLinkedinProfileInput, cleanText, newId, type Prospect, type ProspectActivity } from "./model";
import { cleanPhone, lookupPhone, phoneConfigured, type PhoneQuery } from "./phone";
import { render, variablesFor, withUnsubscribe } from "./template";
import { trackingLink } from "./tokens";
import { load, mutate } from "./store";

type Fail = { ok: false; status: number; error: string };
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });

const SOURCE: Record<string, string> = { manual: "Add one", csv: "a CSV import", "linkedin-links": "LinkedIn capture", "lead-finder": "Lead Finder" };
const MAX_ACTIVITY = 100;
const note = (p: Prospect, kind: ProspectActivity["kind"], text: string, now: number) => { p.activity = [...(p.activity ?? []), { id: newId("ac"), at: now, kind, text: cleanText(text, 400) }].slice(-MAX_ACTIVITY); };
const live = (db: ReturnType<typeof load>, id: string) => db.prospects.find((x) => x.id === id && !x.trashedAt);

export interface Info {
  ok: true;
  listName: string;
  activity: ProspectActivity[];
  related: { id: string; name: string; title: string; email: string }[];
  mailboxes: { id: string; label: string; fromEmail: string; paused: boolean; left: number }[];
  phoneProvider: boolean;
}

/** Everything the page needs besides the prospect itself (which the list already has): the timeline, people at the same company, mailboxes. */
export function prospectInfo(id: string, now = Date.now()): Info | Fail {
  const db = load();
  const p = live(db, id);
  if (!p) return fail(404, "Prospect not found.");
  const listName = db.lists.find((l) => l.id === p.listId)?.name ?? "";
  const how = p.tags.includes("google-serp") ? "a Google search" : SOURCE[p.source] ?? p.source;
  const added: ProspectActivity = { id: "added", at: p.addedAt, kind: "added", text: `You added this prospect through ${how}${listName ? ` to list ${listName}` : ""}` };
  const day = dayKey(now, 0);
  return {
    ok: true, listName,
    activity: [added, ...(p.activity ?? [])].sort((a, b) => b.at - a.at),
    related: db.prospects.filter((x) => x.id !== p.id && !x.trashedAt && ((p.domain && x.domain === p.domain) || (p.company && x.company.toLowerCase() === p.company.toLowerCase()))).slice(0, 50).map((x) => ({ id: x.id, name: `${x.firstName} ${x.lastName}`.trim() || x.email, title: x.title, email: x.email })),
    mailboxes: db.senders.map((s) => ({ id: s.id, label: s.label, fromEmail: s.fromEmail, paused: s.paused, left: Math.max(0, allowedToday(s, now) - (s.sentToday.day === day ? s.sentToday.n : 0)) })),
    phoneProvider: phoneConfigured(),
  };
}

export function addNote(id: string, textRaw: unknown, now = Date.now()): { ok: true } | Fail {
  const text = cleanText(textRaw, 2000);
  if (!text) return fail(400, "Write the note first.");
  return mutate((db) => { const p = live(db, id); if (!p) return fail(404, "Prospect not found."); note(p, "note", text, now); return { ok: true as const }; });
}

export function setTags(id: string, tagsRaw: unknown): { ok: true; tags: string[] } | Fail {
  const tags = [...new Set((Array.isArray(tagsRaw) ? tagsRaw : []).map((t) => cleanText(t, 30)).filter(Boolean))].slice(0, 12);
  return mutate((db) => { const p = live(db, id); if (!p) return fail(404, "Prospect not found."); p.tags = tags; return { ok: true as const, tags }; });
}

/** Contact details the owner may correct on the page: the LinkedIn link, place, job title, company and website. */
export function saveProspect(id: string, raw: Record<string, unknown>): { ok: true } | Fail {
  return mutate((db) => {
    const p = live(db, id);
    if (!p) return fail(404, "Prospect not found.");
    if (raw.linkedin !== undefined) {
      const v = typeof raw.linkedin === "string" ? raw.linkedin.trim() : "";
      if (v) { const url = cleanLinkedinProfileInput(v); if (!url) return fail(400, "That doesn't look like a LinkedIn profile link. Try linkedin.com/in/your-name."); p.linkedin = url; } else p.linkedin = "";
    }
    if (raw.location !== undefined) p.location = cleanText(raw.location, 100) || undefined;
    if (raw.title !== undefined) p.title = cleanText(raw.title, 100);
    if (raw.company !== undefined) p.company = cleanText(raw.company, 100);
    if (raw.domain !== undefined) p.domain = cleanText(raw.domain, 120).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
    return { ok: true as const };
  });
}

export interface EmailInput { senderId?: unknown; subject?: unknown; body?: unknown }

/** Sends one email to one prospect from one of the owner's mailboxes. The draft's {{variables}} are filled in and an unsubscribe footer is added. */
export async function sendProspectEmail(id: string, input: EmailInput, now = Date.now(), send: typeof sendCampaignMail = sendCampaignMail): Promise<{ ok: true; left: number } | Fail> {
  const db0 = load();
  const p0 = live(db0, id);
  if (!p0) return fail(404, "Prospect not found.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(p0.email)) return fail(400, "This prospect has no email address yet. Add one, or use Find emails.");
  if (isSuppressed(db0, { email: p0.email, linkedin: p0.linkedin, domain: p0.domain })) return fail(409, "This person is on your do-not-contact list, so no email can be sent.");
  if (p0.basis === "unknown") return fail(409, "Set the reason you may contact this person first (list view, ⋯, Set reason).");
  const s0 = db0.senders.find((x) => x.id === input.senderId);
  if (!s0) return fail(400, "Choose the mailbox to send from.");
  if (s0.paused) return fail(409, "That mailbox is paused.");
  const day = dayKey(now, 0);
  const left = allowedToday(s0, now) - (s0.sentToday.day === day ? s0.sentToday.n : 0);
  if (left <= 0) return fail(429, "That mailbox has reached its daily limit. Try another mailbox, or wait until tomorrow.");
  const postal = [db0.identity.company, db0.identity.address].filter(Boolean).join(", ");
  if (!postal) return fail(409, "Add your business name and address first (Mailboxes, sender details): every email must carry them.");

  const subjectRaw = cleanText(input.subject, 200);
  const bodyRaw = typeof input.body === "string" ? input.body.slice(0, 8000).trim() : "";
  if (!subjectRaw) return fail(400, "Add a subject.");
  if (!bodyRaw) return fail(400, "Write the email first.");
  const blanks = blanksIn(`${subjectRaw}\n${bodyRaw}`);
  if (blanks.length) return fail(400, `Fill in ${blanks.slice(0, 3).join(", ")}${blanks.length > 3 ? " and more" : ""} before sending.`);

  const vars = variablesFor(p0, s0.fromName);
  const subject = render(subjectRaw, vars).text.replace(/\s+/g, " ").trim(); // one line, no stray space where a variable is empty
  const text = withUnsubscribe(render(bodyRaw, vars).text, trackingLink("u", p0.id), postal);
  const html = `<div style="font-family:system-ui,sans-serif;font-size:15px;white-space:pre-wrap">${text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')}</div>`;
  const r = await send({ to: p0.email, subject, text, html, messageId: `<${p0.id}.${Math.floor(now / 1000)}@outreach.local>`, unsubscribeUrl: trackingLink("u", p0.id), sender: s0 });
  if (!r.ok) return fail(502, r.error);
  return mutate((db) => {
    const p = db.prospects.find((x) => x.id === id);
    const s = db.senders.find((x) => x.id === s0.id);
    if (s) s.sentToday = { day, n: (s.sentToday.day === day ? s.sentToday.n : 0) + 1 };
    if (p) note(p, "email", `You sent an email: ${subject}`, now);
    return { ok: true as const, left: left - 1 };
  });
}

/** A LinkedIn message or InMail the owner wrote and is about to paste into LinkedIn: only the activity is recorded; nothing is sent from here. */
export function logLinkedin(id: string, kindRaw: unknown, textRaw: unknown, now = Date.now()): { ok: true } | Fail {
  const kind = kindRaw === "inmail" ? "inmail" : "linkedin";
  const text = cleanText(textRaw, 300);
  if (!text) return fail(400, "Write the message first.");
  return mutate((db) => { const p = live(db, id); if (!p) return fail(404, "Prospect not found."); note(p, kind, `${kind === "inmail" ? "InMail" : "LinkedIn message"} prepared: ${text}`, now); return { ok: true as const }; });
}

export type PhoneMeter = (tool: string, fn: () => Promise<unknown>) => Promise<{ ok: true } | { ok: false; status: number; error: string }>;

/** Looks the prospect's number up with the licensed phone provider. Charged only when a number is found; "Not found" is remembered. */
export async function revealProspectPhone(id: string, meter: PhoneMeter, deps: { lookup?: (q: PhoneQuery) => Promise<{ phone: string | null; why: string }>; now?: number } = {}): Promise<{ ok: true; found: boolean; phone: string; note: string } | Fail> {
  const now = deps.now ?? Date.now();
  const p0 = live(load(), id);
  if (!p0) return fail(404, "Prospect not found.");
  if (p0.phone) return { ok: true, found: true, phone: p0.phone, note: "Already revealed." };
  if (!deps.lookup && !phoneConfigured()) return fail(422, "No phone data provider is set up on this server (PHONE_PROVIDER_URL and PHONE_PROVIDER_KEY).");
  const got = await (deps.lookup ?? ((q) => lookupPhone(q)))({ linkedin_url: p0.linkedin, email: p0.email, full_name: `${p0.firstName} ${p0.lastName}`.trim(), company: p0.company });
  const phone = cleanPhone(got.phone);
  if (!phone) {
    mutate((db) => { const p = db.prospects.find((x) => x.id === id); if (p) { p.phoneTried = true; note(p, "phone", "Phone number not found", now); } });
    return { ok: true, found: false, phone: "", note: got.why || "No phone number found." };
  }
  const paid = await meter("outreach-phone", async () => phone);
  if (!paid.ok) return fail(paid.status, paid.error);
  mutate((db) => { const p = db.prospects.find((x) => x.id === id); if (p) { p.phone = phone; p.phoneTried = false; note(p, "phone", "Phone number found", now); } });
  return { ok: true, found: true, phone, note: "" };
}
