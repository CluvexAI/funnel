// Per-workspace Build Credits: one balance per reseller, an append-only ledger (balance after each entry, one idempotency
// key per charge, admin grants with a reason) and an admin-editable price list. Charge-before-work with refund, so a retry
// never charges twice and a failed action never keeps the credits. The agency (workspace null) is not metered here: its
// balance is the platform pool kept by the portals billing code, shown read-only in the admin screens.
// Single server: a charge is one read-modify-write of this document, as the existing ledger does.

import { randomBytes } from "node:crypto";
import { docIO } from "@/lib/insforge/doc-store";

export type EntryType = "start" | "grant" | "adjustment" | "charge" | "refund" | "topup";
export interface CreditEntry {
  id: string;
  ws: string;
  at: number;
  type: EntryType;
  /** Signed: negative for charges. */
  amount: number;
  balanceAfter: number;
  action?: string;
  reason: string;
  actorId: string;
  key: string;
}
export interface Price { credits: number; since: number }
/** A credit purchase: created before the customer pays, completed once the payment is verified (or the gateway tells us). */
export interface TopupOrder {
  orderId: string; ws: string; credits: number; amountMinor: number; currency: string;
  /** created = waiting for the Razorpay payment; pending_review = the buyer says they paid by UPI/bank and an admin must check. */
  status: "created" | "pending_review" | "paid" | "rejected";
  method?: "razorpay" | "manual";
  /** The buyer's UPI/bank reference (UTR) for a manual payment. */
  reference?: string;
  note?: string;
  createdAt: number; paidAt?: number; paymentId?: string;
}
/** Where a manual payment should be sent; set by the admin. */
export interface Payee { upiId: string; name: string; bank: string }
interface Db { version: 1; balances: Record<string, number>; ledger: CreditEntry[]; prices: Record<string, Price>; priceHistory: { action: string; credits: number; since: number }[]; topups: Record<string, TopupOrder>; payee: Payee }

const io = docIO("credits", "CREDITS_STORE_PATH", "credits-store.json");
export const MAX_LEDGER = 20_000;

/** Defaults for the costly actions; editable by the admin. */
export const DEFAULT_PRICES: Record<string, number> = { "ai-audit": 5, "ai-audit-deep": 15, "lead-finder": 1, "ai-creative": 10, "portal-creation": 20, "app-build": 30, renewal: 50, "website-ai": 40, "website-ai-edit": 2, "logo-ai": 3, "thumbnail-ai": 2, "flyer-ai": 2, "seo-geo-scan": 5, "seo-geo-scan-deep": 15, "seo-geo-fix": 10, "seo-geo-content": 8, "seo-geo-page": 2, "seo-geo-techcheck": 2, "seo-geo-keywords": 5, "seo-geo-rank": 1, "seo-geo-backlinks": 3, "seo-geo-ai-run": 1, "seo-geo-crawl": 10, "outreach-ai": 3, "reactivation-ai": 3, "reactivation-message": 1, "reactivation-reply": 2, "social-ai": 3, "short-reels": 1, "outreach-email-find": 1, "outreach-phone": 5, "outreach-verify": 1, "ai-meeting-minute": 2, "ai-video-image": 2, "ai-video-character-sheet": 4, "ai-video-voice-clip": 14, "ai-video-clip": 10, "vsl-video-minute": 4, "ai-coding": 40, "ideal-persona": 2, "ideal-persona-agent": 1, "ideal-persona-analysis": 5, "ideal-persona-feedback": 3, "ideal-persona-calendar": 3, "ideal-persona-rewrite": 1 };
export const ACTION_LABELS: Record<string, string> = {
  "vsl-video-minute": "Video Sales Letter, per minute of video",
  "ai-coding": "AI Coding Agent (one run; the unused part is returned)",
  "ideal-persona": "Ideal Customer Persona (per persona written)",
  "ideal-persona-agent": "Ideal Customer Persona analyst (per question)",
  "ideal-persona-analysis": "Ideal Customer Persona deep analysis (market, competitors, go-to-market)",
  "ideal-persona-feedback": "Ideal Customer Persona feedback analysis (customer and entrepreneur view)",
  "ideal-persona-calendar": "Ideal Customer Persona social media content calendar (30 days)",
  "ideal-persona-rewrite": "Ideal Customer Persona viral post rewrite (one post, one framework)",
  "wl-client-year": "Tool Library client, 1 year",
  "website-ai": "AI website",
  "website-ai-edit": "AI Design Agent in the website editor (per answered message)",
  "logo-ai": "AI logo ideas",
  "thumbnail-ai": "Thumbnail Generator (AI copy and AI backgrounds)",
  "flyer-ai": "Flyer Studio (one AI picture)",
  "seo-geo-scan": "SEO, AEO & GEO scan", "seo-geo-scan-deep": "Full SEO, AEO & GEO scan", "seo-geo-fix": "SEO, AEO & GEO fixes", "seo-geo-content": "SEO content draft (AI)", "seo-geo-page": "Page Optimizer check", "seo-geo-techcheck": "Technical check (robots.txt, bots)", "seo-geo-keywords": "Keyword data (volumes, cost, difficulty)", "seo-geo-rank": "Google position check (per keyword)", "seo-geo-backlinks": "Backlink lookup", "seo-geo-ai-run": "AI answer check (per answer)", "seo-geo-crawl": "Full site crawl", "outreach-ai": "Outreach AI writing", "reactivation-ai": "Reactivation messages from a website (AI)", "reactivation-message": "Reactivation: one text or email", "reactivation-reply": "Reactivation: one AI answer", "outreach-email-find": "Outreach email reveal", "outreach-phone": "Outreach phone reveal", "outreach-verify": "Outreach email verification (per 100)",
  "social-ai": "Social Media AI Employee (scan, drafts)", "ai-meeting-minute": "AI Meeting (per minute in a call)", "ai-video-image": "AI Video Creation: one AI image", "ai-video-clip": "AI Video Creation: one AI video clip", "ai-video-character-sheet": "AI Video Creation: one Character ID sheet", "ai-video-voice-clip": "AI Video Creation: one voiced talking clip", "short-reels": "Short Video Reels (per credit unit: analysis, renders, checks)", "ai-audit": "AI audit", "ai-audit-deep": "Deep AI audit", "lead-finder": "Lead Finder search", "ai-creative": "AI creative", "portal-creation": "Client portal creation", "app-build": "Mobile app build", renewal: "Renewal",
};

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return {
    version: 1,
    balances: raw?.balances && typeof raw.balances === "object" ? (raw.balances as Record<string, number>) : {},
    ledger: Array.isArray(raw?.ledger) ? raw!.ledger! : [],
    prices: raw?.prices && typeof raw.prices === "object" ? (raw.prices as Record<string, Price>) : {},
    priceHistory: Array.isArray(raw?.priceHistory) ? raw!.priceHistory! : [],
    topups: raw?.topups && typeof raw.topups === "object" ? (raw.topups as Record<string, TopupOrder>) : {},
    payee: { upiId: "", name: "", bank: "", ...(raw?.payee && typeof raw.payee === "object" ? raw.payee : {}) },
  };
};
const save = (db: Db) => {
  if (db.ledger.length > MAX_LEDGER) db.ledger = db.ledger.slice(-MAX_LEDGER);
  io.write(db);
};
const id = () => `cr_${randomBytes(7).toString("base64url")}`;

export function priceOf(action: string): number {
  const p = load().prices[action];
  return p ? p.credits : DEFAULT_PRICES[action] ?? 0;
}
export function allPrices(): { action: string; label: string; credits: number; since: number; isDefault: boolean }[] {
  const db = load();
  return Object.keys({ ...DEFAULT_PRICES, ...db.prices }).map((a) => ({ action: a, label: ACTION_LABELS[a] ?? a, credits: db.prices[a]?.credits ?? DEFAULT_PRICES[a] ?? 0, since: db.prices[a]?.since ?? 0, isDefault: !db.prices[a] }));
}
export function setPrice(action: string, credits: number, now = Date.now()): boolean {
  if (!/^[a-z0-9-]{1,40}$/.test(action) || !Number.isFinite(credits) || credits < 0 || credits > 100_000) return false;
  const db = load();
  db.prices[action] = { credits: Math.floor(credits), since: now };
  db.priceHistory.push({ action, credits: Math.floor(credits), since: now });
  db.priceHistory = db.priceHistory.slice(-500);
  save(db);
  return true;
}

/** Balance of a workspace; the first read gives it its starting credits (from the preset) as a "start" ledger entry. */
export function balanceOf(ws: string, startingCredits = 0, now = Date.now()): number {
  const db = load();
  if (Object.prototype.hasOwnProperty.call(db.balances, ws)) return db.balances[ws];
  db.balances[ws] = startingCredits;
  if (startingCredits > 0) db.ledger.push({ id: id(), ws, at: now, type: "start", amount: startingCredits, balanceAfter: startingCredits, reason: "Starting credits", actorId: "system", key: `start:${ws}` });
  save(db);
  return startingCredits;
}
export const hasBalanceRecord = (ws: string): boolean => Object.prototype.hasOwnProperty.call(load().balances, ws);
export const allBalances = (): Record<string, number> => load().balances;

export type ChargeResult = { ok: true; balanceAfter: number; entryId: string; existing?: boolean } | { ok: false; reason: "insufficient" | "invalid"; balance: number; needed: number };

/** Charge `credits` before the work. The same key never charges twice. Never takes a balance below zero. */
export function charge(ws: string, action: string, key: string, opts: { credits?: number; startingCredits?: number; actorId?: string; reason?: string; now?: number } = {}): ChargeResult {
  const now = opts.now ?? Date.now();
  const cost = opts.credits ?? priceOf(action);
  const db0 = load();
  const prior = db0.ledger.find((e) => e.ws === ws && e.type === "charge" && e.key === key);
  if (prior) return { ok: true, balanceAfter: prior.balanceAfter, entryId: prior.id, existing: true };
  if (!Number.isFinite(cost) || cost < 0 || !key) return { ok: false, reason: "invalid", balance: 0, needed: cost };
  const balance = balanceOf(ws, opts.startingCredits ?? 0, now);
  const db = load();
  if (cost > balance) return { ok: false, reason: "insufficient", balance, needed: cost };
  const after = balance - cost;
  db.balances[ws] = after;
  const entry: CreditEntry = { id: id(), ws, at: now, type: "charge", amount: -cost, balanceAfter: after, action, reason: opts.reason ?? ACTION_LABELS[action] ?? action, actorId: opts.actorId ?? "system", key };
  db.ledger.push(entry);
  save(db);
  return { ok: true, balanceAfter: after, entryId: entry.id };
}

/** Give a charge back (the action failed). Refunds once per key; refunding an unknown or already refunded key does nothing. */
export function refund(ws: string, key: string, now = Date.now()): boolean {
  const db = load();
  const c = db.ledger.find((e) => e.ws === ws && e.type === "charge" && e.key === key);
  if (!c || db.ledger.some((e) => e.ws === ws && e.type === "refund" && e.key === key)) return false;
  const after = (db.balances[ws] ?? 0) - c.amount;
  db.balances[ws] = after;
  db.ledger.push({ id: id(), ws, at: now, type: "refund", amount: -c.amount, balanceAfter: after, action: c.action, reason: `Refund: ${c.reason}`, actorId: "system", key });
  save(db);
  return true;
}

/** Admin grant (positive) or adjustment (either sign, never below zero). An optional key makes calls idempotent. */
export function adjust(
  ws: string,
  amount: number,
  reason: string,
  actorId: string,
  type: "grant" | "adjustment" | "topup" = "adjustment",
  startingCredits = 0,
  now = Date.now(),
  key?: string,
): { ok: true; balanceAfter: number } | { ok: false; error: string } {
  if (key) {
    const current = load();
    const existing = current.ledger.find((e) => e.key === key);
    if (existing) {
      return { ok: true, balanceAfter: balanceOf(ws, startingCredits, now) };
    }
  }
  if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 1_000_000) return { ok: false, error: "Enter a non-zero amount." };
  if (!reason.trim()) return { ok: false, error: "A reason is required." };
  const balance = balanceOf(ws, startingCredits, now);
  if (balance + amount < 0) return { ok: false, error: "That would take the balance below zero." };
  const db = load();
  const after = balance + Math.floor(amount);
  db.balances[ws] = after;
  db.ledger.push({ id: id(), ws, at: now, type, amount: Math.floor(amount), balanceAfter: after, reason: reason.trim().slice(0, 300), actorId, key: key || `adj:${id()}` });
  save(db);
  return { ok: true, balanceAfter: after };
}

export function ledgerOf(ws?: string, limit = 300): CreditEntry[] {
  return load().ledger.filter((e) => !ws || e.ws === ws).reverse().slice(0, limit);
}
export const priceHistory = () => load().priceHistory.slice().reverse();

// ─── Buying credits ──────────────────────────────────────────────────────────

const MAX_TOPUPS = 5_000;

/** Remember an order before the customer pays, so what they pay for is decided here and never by the browser. */
export function recordTopupOrder(o: Omit<TopupOrder, "status" | "createdAt"> & { status?: TopupOrder["status"] }, now = Date.now()): void {
  const db = load();
  db.topups[o.orderId] = { method: "razorpay", status: "created", ...o, createdAt: now };
  const ids = Object.keys(db.topups);
  if (ids.length > MAX_TOPUPS) { // forget the oldest unpaid ones first; paid ones stay as the receipt trail
    for (const k of ids.filter((x) => db.topups[x].status === "created").sort((a, b) => db.topups[a].createdAt - db.topups[b].createdAt).slice(0, ids.length - MAX_TOPUPS)) delete db.topups[k];
  }
  save(db);
}

export const getTopupOrder = (orderId: string): TopupOrder | null => load().topups[orderId] ?? null;

export type TopupResult = { ok: true; credits: number; balanceAfter: number; already: boolean } | { ok: false; error: string };

/** Add the credits for a paid order. Safe to call twice (the browser and the gateway's webhook both do): the second call adds nothing. */
export function completeTopup(orderId: string, paymentId: string, startingCredits = 0, now = Date.now()): TopupResult {
  const db = load();
  const order = db.topups[orderId];
  if (!order) return { ok: false, error: "That payment is not one of ours." };
  if (order.status === "paid") return { ok: true, credits: order.credits, balanceAfter: balanceOf(order.ws, startingCredits, now), already: true };
  if (order.status === "rejected") return { ok: false, error: "That request was declined." };
  const before = balanceOf(order.ws, startingCredits, now);
  const fresh = load(); // balanceOf may have written the starting balance
  const o = fresh.topups[orderId];
  const after = before + order.credits;
  fresh.balances[order.ws] = after;
  fresh.ledger.push({ id: id(), ws: order.ws, at: now, type: "topup", amount: order.credits, balanceAfter: after, reason: `Bought ${order.credits} credits (payment ${paymentId.slice(0, 40)})`, actorId: "system", key: `topup:${orderId}` });
  o.status = "paid";
  o.paidAt = now;
  o.paymentId = paymentId.slice(0, 60);
  save(fresh);
  return { ok: true, credits: order.credits, balanceAfter: after, already: false };
}

// ─── Manual payments (UPI / bank transfer) ───────────────────────────────────

export const getPayee = (): Payee => load().payee;

export function setPayee(p: Partial<Payee>): Payee {
  const db = load();
  const clean = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : undefined);
  const next: Payee = { ...db.payee };
  const upi = clean(p.upiId, 80), name = clean(p.name, 80), bank = clean(p.bank, 600);
  if (upi !== undefined) next.upiId = upi;
  if (name !== undefined) next.name = name;
  if (bank !== undefined) next.bank = bank;
  db.payee = next;
  save(db);
  return next;
}

export const listTopups = (filter: { ws?: string; status?: TopupOrder["status"] } = {}, limit = 100): TopupOrder[] =>
  Object.values(load().topups).filter((t) => (!filter.ws || t.ws === filter.ws) && (!filter.status || t.status === filter.status) && (t.method === "manual" || t.status === "paid"))
    .sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);

/** The buyer says they paid by UPI/bank. Nothing is credited until an admin approves. A reference can only be used once. */
export function requestManualTopup(ws: string, credits: number, amountMinor: number, reference: string, now = Date.now()): { ok: true; orderId: string } | { ok: false; error: string } {
  const ref = reference.trim().toUpperCase();
  if (!/^[A-Z0-9-]{6,40}$/.test(ref)) return { ok: false, error: "Enter the UPI / bank reference number (UTR) from your payment, 6 to 40 letters and numbers." };
  const all = Object.values(load().topups);
  if (all.some((t) => t.method === "manual" && t.reference === ref && t.status !== "rejected")) return { ok: false, error: "That reference number has already been submitted." };
  if (all.filter((t) => t.ws === ws && t.status === "pending_review").length >= 5) return { ok: false, error: "You already have 5 payments waiting to be checked. Wait for them to be approved." };
  const orderId = `man_${randomBytes(8).toString("hex")}`;
  recordTopupOrder({ orderId, ws, credits, amountMinor, currency: "INR", method: "manual", status: "pending_review", reference: ref }, now);
  return { ok: true, orderId };
}

export function rejectTopup(orderId: string, note: string): TopupOrder | null {
  const db = load();
  const o = db.topups[orderId];
  if (!o || o.status !== "pending_review") return null;
  o.status = "rejected";
  o.note = note.trim().slice(0, 300);
  save(db);
  return o;
}
