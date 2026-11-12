// Server side of the CRM (pipelines, lanes, leads, tasks, agent config, ...). The whole CRM database is one
// InsForge document (`app_documents`, key "crm") with a revision counter; the browser store
// (components/pipeline/store.ts) edits a local copy and syncs it here.
//
// Public forms never write the CRM directly. They append to a separate "crm-inbox" document, which the
// signed-in console drains through the normal captureLead logic (dedupe, lanes, consent, agent state) and
// acknowledges in the same save. That keeps one writer for the CRM and means a visitor's lead is stored in
// InsForge the moment it is submitted, even when nobody has the console open.

import { randomBytes } from "node:crypto";
import { workspaceOfPage } from "@/lib/sync/store";
import { workspaceDoc } from "@/lib/workspace-doc";
import { pageKeyFor, recordRecent } from "./recent";

export interface CrmEnvelope { version: 1; rev: number; doc: unknown | null; updatedAt: number }

export interface CaptureItem {
  id: string;
  receivedAt: number;
  /** Sanitised CaptureInput (components/pipeline/store.ts). */
  input: Record<string, unknown>;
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
  return { ok: true };
}
