// Tracking store: destinations (Admin-managed ad platforms), the event log and per-destination deliveries.
// Platform-level documents (not per reseller): only the admin sees or edits them. Tokens are AES-encrypted and never returned.
import { randomBytes } from "node:crypto";
import { docIO } from "@/lib/insforge/doc-store";
import { makeCipher } from "@/lib/security/secrets";
import { PLATFORMS, type Delivery, type Destination, type Platform, type TrackedEvent } from "./types";

const cipher = makeCipher("cluvex-tracking-token-v1", ["TOKEN_ENC_KEY"]);
export const MAX_EVENTS = 3000;
export const MAX_DELIVERIES = 12_000;
export const KEEP_DAYS = 90;

const destIo = docIO("tracking-destinations", "TRACKING_DESTINATIONS_PATH", "tracking-destinations-store.json");
const evIo = docIO("tracking-events", "TRACKING_EVENTS_PATH", "tracking-events-store.json");

interface EvDb { version: 1; events: TrackedEvent[]; deliveries: Delivery[] }

const loadEv = (): EvDb => {
  const raw = evIo.read() as Partial<EvDb> | null;
  return { version: 1, events: Array.isArray(raw?.events) ? raw!.events : [], deliveries: Array.isArray(raw?.deliveries) ? raw!.deliveries : [] };
};
const saveEv = (db: EvDb) => evIo.write(db);

const loadDest = (): Destination[] => {
  const raw = destIo.read() as { destinations?: Destination[] } | null;
  return Array.isArray(raw?.destinations) ? raw!.destinations : [];
};
const saveDest = (destinations: Destination[]) => destIo.write({ version: 1, destinations });

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
export const newId = (p: string) => `${p}_${randomBytes(8).toString("base64url")}`;

export const DEFAULT_EVENT: Record<Platform, { lead: string; won: string }> = {
  meta: { lead: "Lead", won: "Purchase" }, tiktok: { lead: "SubmitForm", won: "CompletePayment" }, google: { lead: "lead", won: "won" },
  pinterest: { lead: "lead", won: "checkout" }, snapchat: { lead: "SIGN_UP", won: "PURCHASE" },
};

export type PublicDestination = Omit<Destination, "tokenEnc" | "tokenEnc2"> & { hasToken: boolean; hasToken2: boolean };
export const toPublic = (d: Destination): PublicDestination => {
  const { tokenEnc, tokenEnc2, ...rest } = d;
  return { ...rest, hasToken: !!tokenEnc, hasToken2: !!tokenEnc2 };
};

/** The admin's destinations. A funnel's own are kept apart: they belong to its owner. */
export const listDestinations = (): Destination[] => loadDest().filter((d) => !d.funnelId);
export const funnelDestinations = (funnelId: string): Destination[] => loadDest().filter((d) => d.funnelId === funnelId);
export const decryptedSecret = (d: Destination): string => (d.tokenEnc ? safeDecrypt(d.tokenEnc) : "");

/** Adds or replaces a funnel's destination for one platform. A blank secret keeps the saved one. */
export function saveFunnelDestination(d: { funnelId: string; workspaceId: string | null; platform: "meta" | "google"; pixelId: string; secret: string; extra: Record<string, string>; testCode: string }): Destination {
  const all = loadDest();
  const cur = all.find((x) => x.funnelId === d.funnelId && x.platform === d.platform);
  const saved: Destination = {
    id: cur?.id ?? newId("dst"), platform: d.platform, name: `Funnel ${d.platform}`, enabled: true, pixelId: d.pixelId,
    tokenEnc: d.secret ? cipher.encrypt(d.secret) : cur?.tokenEnc ?? "", extra: d.extra, testCode: d.testCode,
    eventName: DEFAULT_EVENT[d.platform].lead, wonEventName: DEFAULT_EVENT[d.platform].won, consentRule: "always", createdAt: cur?.createdAt ?? Date.now(),
    funnelId: d.funnelId, workspaceId: d.workspaceId,
  };
  saveDest(cur ? all.map((x) => (x.id === saved.id ? saved : x)) : [...all, saved]);
  return saved;
}

/** A funnel's Pixel ID changed: its server events follow, and stop while it has none. */
export function setFunnelPixel(funnelId: string, pixelId: string): void {
  const all = loadDest();
  if (!all.some((d) => d.funnelId === funnelId && d.platform === "meta")) return;
  saveDest(all.map((d) => (d.funnelId === funnelId && d.platform === "meta" ? { ...d, pixelId: pixelId || d.pixelId, enabled: !!pixelId } : d)));
}

export function removeFunnelDestinations(funnelId: string, platform?: Platform): void {
  const all = loadDest();
  const left = all.filter((d) => d.funnelId !== funnelId || (platform && d.platform !== platform));
  if (left.length !== all.length) saveDest(left);
}
export const getDestination = (id: string): Destination | undefined => loadDest().find((d) => d.id === id);
export const secretOf = (d: Destination): string => (d.tokenEnc ? safeDecrypt(d.tokenEnc) : "");
export const secret2Of = (d: Destination): string => (d.tokenEnc2 ? safeDecrypt(d.tokenEnc2) : "");
function safeDecrypt(v: string): string { try { return cipher.decrypt(v) ?? ""; } catch { return ""; } }

/** Create or update a destination. A blank token keeps the stored one. */
export function saveDestination(input: Record<string, unknown>): { ok: true; destination: Destination } | { ok: false; error: string } {
  const platform = input.platform as Platform;
  if (!PLATFORMS.includes(platform)) return { ok: false, error: "Choose a platform." };
  const list = loadDest();
  const id = clip(input.id, 40);
  const cur = id ? list.find((d) => d.id === id) : undefined;
  if (id && !cur) return { ok: false, error: "Destination not found." };
  const pixelId = clip(input.pixelId, 120);
  if (!pixelId) return { ok: false, error: platform === "pinterest" ? "Enter the ad account ID." : platform === "google" ? "Enter the conversion action (customers/…/conversionActions/…)." : "Enter the pixel / dataset ID." };
  const token = clip(input.token, 2000);
  const token2 = clip(input.token2, 2000);
  if (!cur && !token) return { ok: false, error: "Enter the access token." };
  const extraIn = (input.extra ?? {}) as Record<string, unknown>;
  const extra: Record<string, string> = {};
  for (const k of ["customerId", "loginCustomerId"]) { const v = clip(extraIn[k], 40).replace(/-/g, ""); if (v) extra[k] = v; }
  const d: Destination = {
    id: cur?.id ?? newId("dst"), platform, name: clip(input.name, 80) || `${platform} destination`, enabled: input.enabled !== false, pixelId,
    tokenEnc: token ? cipher.encrypt(token) : cur?.tokenEnc ?? "", tokenEnc2: token2 ? cipher.encrypt(token2) : cur?.tokenEnc2,
    extra, testCode: clip(input.testCode, 60),
    eventName: clip(input.eventName, 60) || DEFAULT_EVENT[platform].lead, wonEventName: clip(input.wonEventName, 60) || DEFAULT_EVENT[platform].won,
    consentRule: input.consentRule === "consent" ? "consent" : "always", loadPixel: platform === "meta" && input.loadPixel === true, createdAt: cur?.createdAt ?? Date.now(),
  };
  saveDest(cur ? list.map((x) => (x.id === d.id ? d : x)) : [...list, d]);
  return { ok: true, destination: d };
}

export function removeDestination(id: string): boolean {
  const list = loadDest();
  if (!list.some((d) => d.id === id)) return false;
  saveDest(list.filter((d) => d.id !== id));
  return true;
}

// ─── events ─────────────────────────────────────────────────────────────────
export const getEvent = (id: string): TrackedEvent | undefined => loadEv().events.find((e) => e.id === id);

/** Idempotent on the event id: a second call with the same id returns the existing event and creates nothing. */
export function addEvent(e: TrackedEvent): { created: boolean; event: TrackedEvent } {
  const db = loadEv();
  const dup = db.events.find((x) => x.id === e.id);
  if (dup) return { created: false, event: dup };
  db.events.push(e);
  // Over the limit, page activity goes first: a lead's record is needed later, when it is won.
  while (db.events.length > MAX_EVENTS) {
    const i = db.events.findIndex((x) => x.name !== "lead" && x.name !== "won");
    db.events.splice(i < 0 ? 0 : i, 1);
  }
  saveEv(db);
  return { created: true, event: e };
}

export const deliveriesOf = (eventId: string): Delivery[] => loadEv().deliveries.filter((d) => d.eventId === eventId);
export function upsertDelivery(d: Delivery): void {
  const db = loadEv();
  const i = db.deliveries.findIndex((x) => x.eventId === d.eventId && x.destinationId === d.destinationId);
  if (i >= 0) db.deliveries[i] = d; else db.deliveries.push(d);
  if (db.deliveries.length > MAX_DELIVERIES) db.deliveries = db.deliveries.slice(-MAX_DELIVERIES);
  saveEv(db);
}
export const allEvents = (): TrackedEvent[] => loadEv().events;
export const allDeliveries = (): Delivery[] => loadEv().deliveries;
export const dueDeliveries = (now: number, max = 5): Delivery[] =>
  loadEv().deliveries.filter((d) => d.status === "pending" && d.nextAttemptAt <= now && !d.test).slice(0, max);

/** Drop events and deliveries older than the retention window. */
export function pruneTracking(now = Date.now()): { events: number; deliveries: number } {
  const db = loadEv();
  const cut = now - KEEP_DAYS * 86_400_000;
  const events = db.events.filter((e) => e.at >= cut);
  const ids = new Set(events.map((e) => e.id));
  const deliveries = db.deliveries.filter((d) => ids.has(d.eventId) || d.test && d.at >= cut);
  const out = { events: db.events.length - events.length, deliveries: db.deliveries.length - deliveries.length };
  if (out.events || out.deliveries) saveEv({ version: 1, events, deliveries });
  return out;
}
