// Server side of the CRM (pipelines, lanes, leads, tasks, agent config, ...). The whole CRM database is one
// InsForge document (`app_documents`, key "crm") with a revision counter; the browser store
// (components/pipeline/store.ts) edits a local copy and syncs it here.
//
// Public forms never write the CRM directly. They append to a separate "crm-inbox" document, which the
// signed-in console drains through the normal captureLead logic (dedupe, lanes, consent, agent state) and
// acknowledges in the same save. That keeps one writer for the CRM and means a visitor's lead is stored in
// InsForge the moment it is submitted, even when nobody has the console open.

import { emitAgentEvent } from "@/lib/agents/proactivity/events";
import { randomBytes } from "node:crypto";
import { workspaceOfPage } from "@/lib/sync/store";
import { resellerWorkspaces } from "@/lib/workspace";
import { workspaceDoc } from "@/lib/workspace-doc";
import { trackWonLeads } from "@/lib/tracking/dispatch";
import { sanitizeAttribution } from "@/lib/tracking/touch";
import { sameEvent, sanitizeEvent, type InternalEvent } from "./events";
import { pageKeyFor, recordRecent } from "./recent";

export interface CrmEnvelope { version: 1; rev: number; doc: unknown | null; updatedAt: number }

export interface CaptureItem {
  id: string;
  receivedAt: number;
  /** Sanitised CaptureInput (components/pipeline/store.ts). Empty for an internal event. */
  input: Record<string, unknown>;
  /** Set only by appendInternal(): an event from trusted server code (see ./events.ts). A public form can never produce one. */
  event?: InternalEvent;
}
interface InboxDb { version: 1; items: CaptureItem[] }

// One CRM and one inbox per workspace: the agency (null) keeps the original documents, each reseller has their own.
const crmIo_ = (ws: string | null) => workspaceDoc("crm", "CRM_STORE_PATH", "crm-store.json", ws);
const inboxIo_ = (ws: string | null) => workspaceDoc("crm-inbox", "CRM_INBOX_PATH", "crm-inbox-store.json", ws);

export const MAX_DOC_BYTES = 8_000_000;
export const MAX_INBOX = 5000;

export function readCrm(ws: string | null = null): CrmEnvelope {
  const raw = crmIo_(ws).read() as Partial<CrmEnvelope> | null;
  if (!raw || typeof raw.rev !== "number") return { version: 1, rev: 0, doc: null, updatedAt: 0 };
  return { version: 1, rev: raw.rev, doc: raw.doc ?? null, updatedAt: raw.updatedAt ?? 0 };
}

export const readInbox = (ws: string | null = null): CaptureItem[] => {
  const raw = inboxIo_(ws).read() as Partial<InboxDb> | null;
  return Array.isArray(raw?.items) ? raw!.items : [];
};

const writeInbox = (items: CaptureItem[], ws: string | null = null) => inboxIo_(ws).write({ version: 1, items } satisfies InboxDb);

/** Minimal shape check; the browser store re-sanitises everything on load. */
function looksLikeCrm(doc: unknown): doc is { pipelines: unknown[]; lanes: unknown[]; leads: unknown[] } {
  const d = doc as Record<string, unknown> | null;
  return !!d && typeof d === "object" && Array.isArray(d.pipelines) && Array.isArray(d.lanes) && Array.isArray(d.leads);
}

export type WriteResult =
  | { ok: true; rev: number; inbox: CaptureItem[] }
  | { ok: false; reason: "conflict"; rev: number; doc: unknown | null; inbox: CaptureItem[] }
  | { ok: false; reason: "invalid"; error: string };

/**
 * Save the CRM if `baseRev` is still current (optimistic lock: a stale browser tab can never silently overwrite
 * newer data). `ack` removes drained inbox items in the same step.
 */
export function writeCrm(doc: unknown, baseRev: number | null, ack: string[], now = Date.now(), ws: string | null = null): WriteResult {
  if (!looksLikeCrm(doc)) return { ok: false, reason: "invalid", error: "That is not a CRM database." };
  if (JSON.stringify(doc).length > MAX_DOC_BYTES) return { ok: false, reason: "invalid", error: "The CRM is too large to save." };
  const cur = readCrm(ws);
  // First ever save (rev 0) may come with baseRev null/0; afterwards the caller must hold the current revision.
  if ((baseRev ?? 0) !== cur.rev) return { ok: false, reason: "conflict", rev: cur.rev, doc: cur.doc, inbox: readInbox(ws) };
  const rev = cur.rev + 1;
  crmIo_(ws).write({ version: 1, rev, doc, updatedAt: now } satisfies CrmEnvelope);
  try { trackWonLeads(cur.doc, doc); } catch { /* ad-platform feedback must never block saving the CRM */ }
  const drop = new Set(ack);
  const inbox = drop.size ? readInbox(ws).filter((i) => !drop.has(i.id)) : readInbox(ws);
  if (drop.size) writeInbox(inbox, ws);
  return { ok: true, rev, inbox };
}

// ─── Public capture ─────────────────────────────────────────────────────────

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const CHANNELS = new Set(["sms", "call", "email", "whatsapp"]);

/** Whitelist + clamp everything a visitor can send. Returns null when there is nothing usable. */
export function sanitizeCapture(raw: unknown): Record<string, unknown> | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== "object") return null;
  const name = clip(r.name, 120);
  const pipelineId = clip(r.pipelineId, 80);
  if (!name || !pipelineId) return null;
  const meta = (r.sourceMeta ?? {}) as Record<string, unknown>;
  const consent = r.consent as Record<string, unknown> | undefined;
  const snapshot = Array.isArray(r.formSnapshot) ? r.formSnapshot.slice(0, 30) : [];
  return {
    pipelineId,
    name,
    email: clip(r.email, 200),
    phone: clip(r.phone, 40),
    formSnapshot: snapshot.map((f, i) => {
      const x = (f ?? {}) as Record<string, unknown>;
      return { question: clip(x.question, 200), fieldType: clip(x.fieldType, 20) || "text", answer: clip(x.answer, 1000), order: typeof x.order === "number" ? x.order : i };
    }),
    sourcePageId: clip(r.sourcePageId, 200) || null,
    sourceMeta: {
      pageTitle: clip(meta.pageTitle, 200) || undefined,
      referrer: clip(meta.referrer, 500) || undefined,
      url: clip(meta.url, 800) || undefined,
      device: clip(meta.device, 20) || undefined,
      attribution: sanitizeAttribution(meta.attribution),
      eventId: /^[A-Za-z0-9_-]{16,64}$/.test(clip(meta.eventId, 64)) ? clip(meta.eventId, 64) : undefined,
      funnelId: /^fnl_[a-f0-9]{16}$/.test(clip(meta.funnelId, 32)) ? clip(meta.funnelId, 32) : undefined,
    },
    consent: consent
      ? {
          consented: consent.consented === true,
          channels: Array.isArray(consent.channels) ? consent.channels.filter((c): c is string => typeof c === "string" && CHANNELS.has(c)) : [],
          text: clip(consent.text, 1000) || undefined,
        }
      : undefined,
    dedupeWindowHours: typeof r.dedupeWindowHours === "number" ? Math.min(24 * 365, Math.max(0, r.dedupeWindowHours)) : undefined,
  };
}

export type CaptureResult = { ok: true } | { ok: false; status: 400 | 404 | 503; error: string };

export function appendCapture(raw: unknown, now = Date.now()): CaptureResult {
  const input = sanitizeCapture(raw);
  if (!input) return { ok: false, status: 400, error: "Name is required." };
  // The lead goes to the workspace that published the page it came from (a reseller's page -> their own pipeline).
  const meta0 = (input.sourceMeta ?? {}) as { url?: string };
  const ws = workspaceOfPage(pageKeyFor(input.sourcePageId, meta0.url)) ?? null;
  return appendCaptureIn(ws, input, now);
}

/** A lead from a page whose workspace is already known (a published pipeline page): same checks and the same inbox as appendCapture. */
export function appendCaptureTo(ws: string | null, raw: unknown, now = Date.now()): CaptureResult {
  const input = sanitizeCapture(raw);
  if (!input) return { ok: false, status: 400, error: "Name is required." };
  return appendCaptureIn(ws, input, now);
}

function appendCaptureIn(ws: string | null, input: Record<string, unknown>, now: number): CaptureResult {
  const crm = readCrm(ws);
  // Once the CRM exists on the server, only real pipelines can receive leads. Before the first sync we can't tell,
  // so the lead waits in the inbox and the console validates it when it drains.
  if (crm.doc && looksLikeCrm(crm.doc) && !(crm.doc.pipelines as { id?: string }[]).some((p) => p?.id === input.pipelineId)) {
    return { ok: false, status: 404, error: "That form is not connected to a pipeline." };
  }
  const items = readInbox(ws);
  if (items.length >= MAX_INBOX) return { ok: false, status: 503, error: "Too many leads are waiting. Try again shortly." };
  items.push({ id: `cap_${randomBytes(9).toString("base64url")}`, receivedAt: now, input });
  writeInbox(items, ws);
  // Real, masked social proof for the page this came from ("Asha K. just signed up").
  const meta = (input.sourceMeta ?? {}) as { url?: string };
  recordRecent(pageKeyFor(input.sourcePageId, meta.url), String(input.name), now);
  // Agents that asked to be woken for new leads are told (a short, cleaned pointer; never the phone or email).
  emitAgentEvent("lead.captured", { name: input.name, city: input.city, category: input.category, source: meta.url }, ws, now);
  return { ok: true };
}

// ─── Internal events (server code only) ─────────────────────────────────────

export type AppendResult = { ok: true; deduped: boolean } | { ok: false; status: 400 | 503; error: string };

/**
 * Puts an event in a workspace's CRM inbox for the console to file (the CRM still has ONE writer, the browser store). Not reachable
 * from /api/crm/capture: that route only ever calls appendCapture(). The event is cleaned here, an identical one that is still
 * waiting is dropped (so a retried request never files twice), and the inbox cap applies.
 */
export function appendInternal(ws: string | null, raw: unknown, now = Date.now()): AppendResult {
  const event = sanitizeEvent(raw);
  if (!event) return { ok: false, status: 400, error: "That is not a usable event." };
  const items = readInbox(ws);
  if (items.some((i) => i.event && sameEvent(i.event, event))) return { ok: true, deduped: true };
  if (items.length >= MAX_INBOX) return { ok: false, status: 503, error: "Too many items are waiting. Try again shortly." };
  items.push({ id: `evt_${randomBytes(9).toString("base64url")}`, receivedAt: now, input: {}, event });
  writeInbox(items, ws);
  const biz = (event as { business?: { name?: string; city?: string; category?: string } }).business ?? {};
  if (event.kind === "audit_lead") emitAgentEvent("audit.completed", { name: biz.name, city: biz.city, category: biz.category, score: (event as { score?: number | null }).score }, ws, now);
  else if (event.kind === "lead_won") emitAgentEvent("client.won", { name: biz.name, city: biz.city }, ws, now);
  return { ok: true, deduped: false };
}

/**
 * A client portal was created: its business has converted. Queues a "lead_won" event for the workspace that owns the portal, so the
 * console moves the matching Sales Pipeline lead to Won. The portal's agency id is the reseller's workspace; anything else is the agency's.
 */
export function queuePortalWon(portal: { id: string; agencyId: string; businessName: string; phone?: string; email?: string; website?: string; city?: string; googlePlaceId?: string | null }, now = Date.now()): AppendResult {
  const ws = resellerWorkspaces().includes(portal.agencyId) ? portal.agencyId : null;
  return appendInternal(ws, {
    kind: "lead_won", system: "sales", portalId: portal.id,
    business: { name: portal.businessName, phone: portal.phone ?? "", email: portal.email ?? "", website: portal.website ?? "", city: portal.city ?? "", placeId: portal.googlePlaceId ?? "" },
  }, now);
}

/** Move waiting form submissions from one workspace's inbox to another's (a lapsed reseller's leads go to their host). `remap` turns the old
 *  pipeline id into the one the receiving CRM uses, or undefined to leave that item where it is. Returns how many moved. */
export function moveInbox(fromWs: string | null, toWs: string | null, remap: (pipelineId: string) => string | undefined): number {
  const from = readInbox(fromWs);
  if (!from.length) return 0;
  const keep: CaptureItem[] = [];
  const move: CaptureItem[] = [];
  for (const item of from) {
    const to = typeof item.input.pipelineId === "string" ? remap(item.input.pipelineId) : undefined;
    if (to) move.push({ ...item, input: { ...item.input, pipelineId: to } }); else keep.push(item);
  }
  if (!move.length) return 0;
  const target = readInbox(toWs);
  if (target.length + move.length > MAX_INBOX) return 0;
  writeInbox([...target, ...move], toWs); // receiver first: a crash in between duplicates (the console dedupes) instead of losing leads
  writeInbox(keep, fromWs);
  return move.length;
}
