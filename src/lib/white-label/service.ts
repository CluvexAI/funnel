// Tool Library services: a reseller creates client accounts, picks their tools, and manages them. A client is a sign-in account of its
// own with its own workspace (so its data is separate from the reseller's and from every other client's), limited to the tools it was
// given. The reseller workspace id always comes from the signed-in account, never from a request.

import { appBaseUrl, escapeHtml, sendAccountEmail } from "@/lib/auth/mail";
import { createUser, revokeUserSessions } from "@/lib/auth/service";
import { EMAIL_RE, findUserByEmail, getAuthDb, mutateAuthDb, normalizeEmail } from "@/lib/auth/store";
import { cleanPhone, validPhone } from "@/lib/ai-audit/contact";
import { TOOL_KEYS, listRecords, resolveAccess, updateRecord } from "@/lib/admin/access";
import { DEFAULT_ACCENT } from "@/lib/theme/schemes";
import { clientSchemeById } from "@/lib/theme/client-picker";
import { themeCss } from "@/lib/theme/engine";
import { recordAudit } from "@/lib/admin/audit";
import { balanceOf, charge } from "@/lib/credits/store";
import { safeHex } from "@/lib/dashboard-colour";
import { CATEGORIES, NOT_SELLABLE, accessFor, hrefsFor, isGrantable, toolByKey } from "./tools";
import { WL, loadWl, mutateWl, newWlId, type WlBrand, type WlClient, type WlPayment } from "./store";

type Fail = { ok: false; status: number; code: string; error: string };
const fail = (status: number, code: string, error: string): Fail => ({ ok: false, status, code, error });
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** On for every reseller; an admin can switch it off per reseller (Control Center → Accounts → Tools). */
export const toolLibraryEnabled = (ws: string | null, state?: Parameters<typeof resolveAccess>[1]): boolean => !!ws && resolveAccess(ws, state).tools["tool-library"] !== false;

// ─── Brand ──────────────────────────────────────────────────────────────────

const SLUG_RE = /^[a-z0-9][a-z0-9-]{2,29}$/;
const httpsOrPath = (v: unknown, max: number): string => { const s = text(v, max); return /^https:\/\//i.test(s) || /^\/[^/]/.test(s) ? s : ""; };

export function defaultBrand(ws: string, name: string): WlBrand {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 20) || "partner";
  const suffix = ws.replace(/[^a-z0-9]/gi, "").toLowerCase().slice(-4) || "x1";
  return { slug: `${base}-${suffix}`.slice(0, 30), name, logoUrl: "", accent: "", tagline: "", bullets: [], whatsapp: "", phone: "", email: "", website: "", address: "" };
}

/** The reseller's brand. The first time it is asked for, the default is saved, so the login link a reseller copies always opens their page. */
export function getBrand(ws: string, resellerName: string): WlBrand {
  const d = defaultBrand(ws, resellerName);
  const saved = loadWl().brands[ws];
  if (saved) return { ...d, ...saved };
  return mutateWl((db) => {
    if (!db.brands[ws]) {
      let slug = d.slug;
      for (let i = 2; Object.entries(db.brands).some(([w, b]) => w !== ws && b.slug === slug); i++) slug = `${d.slug.slice(0, 26)}-${i}`;
      db.brands[ws] = { ...d, slug };
    }
    return { ...d, ...db.brands[ws] };
  });
}

export const brandBySlug = (slug: string): { ws: string; brand: WlBrand } | null => {
  const db = loadWl();
  const hit = Object.entries(db.brands).find(([, b]) => b.slug === slug);
  return hit ? { ws: hit[0], brand: hit[1] } : null;
};

export function saveBrand(ws: string, resellerName: string, input: Record<string, unknown>): { ok: true; brand: WlBrand } | Fail {
  const cur = getBrand(ws, resellerName);
  const slug = input.slug === undefined ? cur.slug : text(input.slug, 30).toLowerCase();
  if (!SLUG_RE.test(slug)) return fail(400, "slug", "The login link name needs 3–30 letters, numbers or dashes.");
  const accentIn = input.accent === undefined ? cur.accent : text(input.accent, 7);
  if (accentIn && !safeHex(accentIn)) return fail(400, "accent", "Pick a colour like #EC4899.");
  const next: WlBrand = {
    slug, name: input.name === undefined ? cur.name : text(input.name, 60) || cur.name,
    logoUrl: input.logoUrl === undefined ? cur.logoUrl : httpsOrPath(input.logoUrl, 500),
    accent: accentIn ? safeHex(accentIn) : "",
    tagline: input.tagline === undefined ? cur.tagline : text(input.tagline, 140),
    bullets: Array.isArray(input.bullets) ? input.bullets.map((b) => text(b, 80)).filter(Boolean).slice(0, 3) : cur.bullets,
    address: input.address === undefined ? cur.address : text(input.address, 200),
    whatsapp: input.whatsapp === undefined ? cur.whatsapp : cleanPhone(input.whatsapp),
    phone: input.phone === undefined ? cur.phone : cleanPhone(input.phone),
    email: input.email === undefined ? cur.email : (EMAIL_RE.test(text(input.email, 120)) ? normalizeEmail(text(input.email, 120)) : ""),
    website: input.website === undefined ? cur.website : httpsOrPath(input.website, 200),
  };
  return mutateWl((db) => {
    if (Object.entries(db.brands).some(([w, b]) => w !== ws && b.slug === slug)) return fail(409, "slug_taken", "That login link name is taken. Try another.");
    db.brands[ws] = next;
    return { ok: true as const, brand: next };
  });
}

// ─── Status ─────────────────────────────────────────────────────────────────

export type WlStatus = "trial" | "paid" | "renewal_soon" | "frozen" | "paused" | "archived" | "blocked";
export interface ClientView extends Omit<WlClient, "userId" | "workspaceId"> {
  status: WlStatus;
  /** Days to the end of the trial or paid year (negative once it has passed). */
  daysLeft: number;
  expired: boolean;
  received: number;
  signedIn: boolean;
}

/**
 * The access end the account really stops at: the end of the paid year plus the grace days, or the end of the free trial (30 days, with NO grace and
 * nothing a reseller can set to make it longer), or the reseller's own earlier date, whichever is first.
 */
export function effectiveEnd(c: Pick<WlClient, "state" | "trialEndsAt" | "termEnd" | "accessExpiresAt"> & { adminUntil?: number }): number {
  const billing = c.state === "paid" && c.termEnd ? c.termEnd + WL.GRACE_DAYS * WL.DAY : c.trialEndsAt;
  const own = c.accessExpiresAt ? Math.min(billing, c.accessExpiresAt) : billing;
  // A platform admin's extension (after non-payment, or an unblock) is the one thing that can run past the trial / term and the reseller's own date.
  return c.adminUntil ? Math.max(own, c.adminUntil) : own;
}

export function statusOf(c: WlClient, now = Date.now()): { status: WlStatus; daysLeft: number; expired: boolean } {
  const end = c.state === "paid" && c.termEnd ? c.termEnd : c.trialEndsAt;
  const daysLeft = Math.ceil((end - now) / WL.DAY);
  const expired = now >= effectiveEnd(c);
  if (c.state === "archived" || c.state === "deleted") return { status: "archived", daysLeft, expired };
  if (c.adminBlocked) return { status: "blocked", daysLeft, expired };
  if (c.state === "paused") return { status: "paused", daysLeft, expired };
  if (expired) return { status: "frozen", daysLeft, expired };
  if (c.state === "paid") return { status: daysLeft <= WL.RENEWAL_SOON_DAYS ? "renewal_soon" : "paid", daysLeft, expired };
  return { status: "trial", daysLeft, expired };
}

function viewOf(c: WlClient, payments: WlPayment[], now: number): ClientView {
  const { userId: _u, workspaceId: _w, ...rest } = c;
  void _u; void _w;
  const s = statusOf(c, now);
  return { ...rest, ...s, received: payments.filter((p) => p.clientId === c.id).reduce((n, p) => n + p.amount, 0), signedIn: !!c.firstSignedInAt };
}

/** The dashboard inside colour a reseller picked for a client: "" (the platform's own look) or the id of one of the colour schemes. */
function cleanInternal(v: unknown): { ok: true; id: string } | Fail {
  const id = text(v, 40);
  if (!id) return { ok: true, id: "" };
  return clientSchemeById(id) ? { ok: true, id } : fail(400, "internal", "Pick one of the dashboard colours.");
}

/** The CSS that gives a client's dashboard its inside colours, with the client's own accent (or its provider's) on top. "" when none was picked. */
export function themeCssFor(c: Pick<WlClient, "internal" | "accent">, brandAccent: string, scheme = clientSchemeById(c.internal)): string {
  if (!scheme) return "";
  const accent = safeHex(c.accent) || safeHex(brandAccent) || DEFAULT_ACCENT;
  return themeCss({ mode: "fixed", scheme, dark: scheme, light: scheme, accent, aurora: "off" }).css;
}

/** Every tool switch for this client: the ones its tools open are on, all the others are off (a switch nobody wrote down is never left to the plan's default). */
const switchesFor = (c: WlClient): Record<string, boolean> => ({ ...Object.fromEntries(TOOL_KEYS.map((k) => [k, false])), ...accessFor(c.tools) });

/** Writes the client's state onto its sign-in account and its tool switches, so the proxy and every route enforce it. */
export function syncClient(c: WlClient, now = Date.now()): void {
  const end = effectiveEnd(c);
  const paused = c.state === "paused" || c.state === "archived" || c.state === "deleted" || !!c.adminBlocked;
  mutateAuthDb((db) => {
    const u = db.users.find((x) => x.id === c.userId);
    if (!u) return;
    u.clientOf = c.resellerWs;
    u.inProgram = false;
    u.name = c.clientName;
    u.accountState = paused ? "suspended" : c.state === "paid" ? "paid" : "trial";
    u.status = c.state === "deleted" || c.state === "archived" ? "disabled" : "active";
    if (c.state === "paid") { u.paidUntil = end; u.trialEndsAt = null; } else { u.trialEndsAt = end; u.paidUntil = null; }
  });
  if (paused) revokeUserSessions(c.userId, now);
  updateRecord(c.workspaceId, { preset: c.state === "paid" ? "active" : "trial", tools: switchesFor(c) }, c.state === "paid" ? "paid" : "trial", now);
}

// ─── Create / edit ──────────────────────────────────────────────────────────

export interface ClientInput {
  clientName?: unknown; businessName?: unknown; loginEmail?: unknown; phone?: unknown; city?: unknown; category?: unknown;
  pricePerYear?: unknown; accent?: unknown; internal?: unknown; poweredBy?: unknown; notes?: unknown; tools?: unknown; accessExpiresAt?: unknown; linkName?: unknown;
}

function cleanTools(v: unknown): { ok: true; tools: string[] } | Fail {
  const list = [...new Set((Array.isArray(v) ? v : []).filter((x): x is string => typeof x === "string"))];
  if (list.some((k) => NOT_SELLABLE.includes(k))) return fail(422, "tool_not_sellable", "Client Portals and Outreach can't be given to clients.");
  const bad = list.find((k) => !toolByKey(k));
  if (bad) return fail(422, "tool_unknown", `Unknown tool: ${bad}.`);
  const soon = list.find((k) => !isGrantable(k));
  if (soon) return fail(422, "tool_unavailable", `${toolByKey(soon)?.name ?? soon} isn't available yet.`);
  return { ok: true, tools: list };
}

/** Tools the reseller is allowed to hand on: only those switched on for their own account. */
function entitled(ws: string, tools: string[]): string[] {
  const a = resolveAccess(ws).tools;
  return tools.filter((k) => (toolByKey(k)?.access ?? []).every((s) => a[s] !== false));
}

const LINK_RE = /^[a-z0-9][a-z0-9-]{2,29}$/;
const slugify = (v: string): string => v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 20);
/** The part of the client's portal link after the reseller's name: editable, 3–30 letters, numbers or dashes, unique among this reseller's clients. */
function linkNameFor(ws: string, wanted: unknown, businessName: string, selfId = ""): { ok: true; name: string } | Fail {
  const taken = (n: string) => loadWl().clients.some((c) => c.resellerWs === ws && c.publicId === n && c.id !== selfId && c.state !== "deleted");
  const w = typeof wanted === "string" ? wanted.trim().toLowerCase() : "";
  if (w) {
    if (!LINK_RE.test(w)) return fail(400, "link", "The link name needs 3–30 letters, numbers or dashes.");
    return taken(w) ? fail(409, "link_taken", "That link name is used by another client. Try another.") : { ok: true, name: w };
  }
  const base = slugify(businessName) || "client";
  for (let i = 0; i < 20; i++) { const n = `${base}-${Math.random().toString(36).slice(2, 6)}`; if (!taken(n)) return { ok: true, name: n }; }
  return fail(500, "link", "Could not make a link name. Try again.");
}

const TRIAL_LONGER = `A free trial lasts ${WL.TRIAL_DAYS} days and can't be made longer. Pick a date within ${WL.TRIAL_DAYS} days, or leave it empty.`;

const dateOrNull = (v: unknown, now: number): number | null | "bad" => {
  if (v === null || v === "" || v === undefined) return null;
  const t = typeof v === "number" ? v : Date.parse(String(v));
  return Number.isFinite(t) && t > now ? t : "bad";
};

export async function createClient(ws: string, resellerName: string, resellerEmail: string, input: ClientInput, baseUrl: string | null, now = Date.now()): Promise<{ ok: true; client: ClientView; emailed: boolean } | Fail> {
  const clientName = text(input.clientName, 80), businessName = text(input.businessName, 120);
  if (clientName.length < 2) return fail(400, "client_name", "Enter the client's name.");
  if (businessName.length < 2) return fail(400, "business_name", "Enter the business name.");
  const email = normalizeEmail(text(input.loginEmail, 120));
  if (!EMAIL_RE.test(email)) return fail(400, "email", "Enter a valid login email.");
  const phone = cleanPhone(input.phone);
  if (!validPhone(phone)) return fail(400, "phone", "Enter a valid phone number.");
  const city = text(input.city, 60);
  if (!city) return fail(400, "city", "Enter the city.");
  const category = text(input.category, 60);
  if (!category || !(CATEGORIES as readonly string[]).includes(category)) return fail(400, "category", "Pick a business category.");
  const accent = input.accent ? safeHex(input.accent) : "";
  if (input.accent && !accent) return fail(400, "accent", "Pick a colour like #EC4899.");
  const internal = cleanInternal(input.internal);
  if (!internal.ok) return internal;
  const price = input.pricePerYear === undefined || input.pricePerYear === null || input.pricePerYear === "" ? null : Number(input.pricePerYear);
  if (price !== null && (!Number.isFinite(price) || price < 0)) return fail(400, "price", "The price must be 0 or more.");
  const exp = dateOrNull(input.accessExpiresAt, now);
  if (typeof exp === "number" && exp > now + WL.TRIAL_DAYS * WL.DAY) return fail(400, "expiry", TRIAL_LONGER); // a new client is on its free trial
  if (exp === "bad") return fail(400, "expiry", "The expiry date must be in the future.");
  const t = cleanTools(input.tools);
  if (!t.ok) return t;
  const tools = entitled(ws, t.tools);
  if (tools.length !== t.tools.length) return fail(422, "tool_not_entitled", "One of those tools isn't included in your account.");
  if (findUserByEmail(getAuthDb(), email)) return fail(409, "email_in_use", "That email already has an account. Use a different login email.");

  const link = linkNameFor(ws, input.linkName, businessName);
  if (!link.ok) return link;
  const id = newWlId("wlc");
  const workspaceId = `wlc-${id.slice(4).toLowerCase().replace(/[^a-z0-9]/g, "")}`;
  const made = await createUser({ kind: "reseller", email, name: clientName, resellerId: workspaceId, passwordless: true, accountState: "trial", trialEndsAt: now + WL.TRIAL_DAYS * WL.DAY, inProgram: false });
  if (!made.ok) return fail(made.status === 409 ? 409 : 400, made.status === 409 ? "email_in_use" : made.code, made.error);

  const client: WlClient = {
    id, publicId: link.name, resellerWs: ws, workspaceId, userId: made.user.id, clientName, businessName, loginEmail: email, phone, city, category,
    pricePerYear: price, accent, internal: internal.id, poweredBy: input.poweredBy === undefined ? true : input.poweredBy === true, notes: text(input.notes, 1000), tools, state: "trial", trialEndsAt: now + WL.TRIAL_DAYS * WL.DAY, termStart: null, termEnd: null,
    accessExpiresAt: exp, createdAt: now, firstSignedInAt: null, welcomeSentAt: null,
  };
  mutateWl((db) => { db.clients.push(client); });
  syncClient(client, now);
  recordAudit({ actorId: ws, actorEmail: resellerEmail, action: "wl.client.create", targetType: "wl-client", targetId: id, reason: `Client ${businessName}`, details: { tools } });
  const emailed = await sendWelcome(client, getBrand(ws, resellerName), baseUrl, now);
  return { ok: true, client: viewOf(client, [], now), emailed };
}

export const loginLink = (slug: string, baseUrl: string | null, publicId?: string): string =>
  `${(baseUrl ?? appBaseUrl() ?? "").replace(/\/+$/, "")}/login/${slug}${publicId ? `/${publicId}` : ""}`;

export async function sendWelcome(c: WlClient, brand: WlBrand, baseUrl: string | null, now = Date.now()): Promise<boolean> {
  const link = loginLink(brand.slug, baseUrl, c.publicId);
  const ok = await sendAccountEmail(
    c.loginEmail,
    `Your ${brand.name} account is ready`,
    `<p>Hi ${escapeHtml(c.clientName)},</p><p>${escapeHtml(brand.name)} has set up your account for ${escapeHtml(c.businessName)}.</p>` +
      `<p><a href="${escapeHtml(link)}">Sign in here</a>. Use this email address (${escapeHtml(c.loginEmail)}) and we will email you a code.</p>`,
    `Your ${brand.name} account is ready. Sign in at ${link} with ${c.loginEmail}.`,
  ).catch(() => false);
  if (ok) mutateWl((db) => { const x = db.clients.find((y) => y.id === c.id); if (x) x.welcomeSentAt = now; });
  return ok;
}

function mine(ws: string, id: string): WlClient | null {
  return loadWl().clients.find((c) => c.id === id && c.resellerWs === ws && c.state !== "deleted") ?? null;
}

export function getClient(ws: string, id: string, now = Date.now()): ClientView | null {
  const c = mine(ws, id);
  return c ? viewOf(c, loadWl().payments, now) : null;
}

export function updateClient(ws: string, actorEmail: string, id: string, input: ClientInput, now = Date.now()): { ok: true; client: ClientView } | Fail {
  const c = mine(ws, id);
  if (!c) return fail(404, "not_found", "Client not found.");
  const next: WlClient = { ...c };
  if (input.clientName !== undefined) { next.clientName = text(input.clientName, 80); if (next.clientName.length < 2) return fail(400, "client_name", "Enter the client's name."); }
  if (input.businessName !== undefined) { next.businessName = text(input.businessName, 120); if (next.businessName.length < 2) return fail(400, "business_name", "Enter the business name."); }
  if (input.phone !== undefined) { next.phone = cleanPhone(input.phone); if (!validPhone(next.phone)) return fail(400, "phone", "Enter a valid phone number."); }
  if (input.city !== undefined) { next.city = text(input.city, 60); if (!next.city) return fail(400, "city", "Enter the city."); }
  if (input.category !== undefined) { next.category = text(input.category, 60); if (!(CATEGORIES as readonly string[]).includes(next.category)) return fail(400, "category", "Pick a business category."); }
  if (input.poweredBy !== undefined) next.poweredBy = input.poweredBy === true;
  if (input.internal !== undefined) { const i = cleanInternal(input.internal); if (!i.ok) return i; next.internal = i.id; }
  if (input.accent !== undefined) { next.accent = input.accent ? safeHex(input.accent) : ""; if (input.accent && !next.accent) return fail(400, "accent", "Pick a colour like #EC4899."); }
  if (input.pricePerYear !== undefined) { const p = input.pricePerYear === null || input.pricePerYear === "" ? null : Number(input.pricePerYear); if (p !== null && (!Number.isFinite(p) || p < 0)) return fail(400, "price", "The price must be 0 or more."); next.pricePerYear = p; }
  if (input.notes !== undefined) next.notes = text(input.notes, 1000);
  if (input.linkName !== undefined && String(input.linkName).trim().toLowerCase() !== c.publicId) { const l = linkNameFor(ws, input.linkName, next.businessName, c.id); if (!l.ok) return l; next.publicId = l.name; }
  if (input.accessExpiresAt !== undefined) { const e = dateOrNull(input.accessExpiresAt, now); if (e === "bad") return fail(400, "expiry", "The expiry date must be in the future.");
    // A client that has never paid is on its free trial: its end date can't go past the 30 days (a paid year may be given any date).
    if (typeof e === "number" && !(c.termEnd && c.termStart) && e > c.trialEndsAt) return fail(400, "expiry", TRIAL_LONGER);
    next.accessExpiresAt = e;
  }
  if (input.tools !== undefined) {
    const t = cleanTools(input.tools);
    if (!t.ok) return t;
    const tools = entitled(ws, t.tools);
    if (tools.length !== t.tools.length) return fail(422, "tool_not_entitled", "One of those tools isn't included in your account.");
    next.tools = tools; // removed tools are hidden, not erased: the client's own data stays and returns when a tool is given again
  }
  mutateWl((db) => { const i = db.clients.findIndex((x) => x.id === id); if (i >= 0) db.clients[i] = next; });
  syncClient(next, now);
  recordAudit({ actorId: ws, actorEmail, action: "wl.client.edit", targetType: "wl-client", targetId: id, reason: "Client edited", details: { tools: next.tools } });
  return { ok: true, client: viewOf(next, loadWl().payments, now) };
}

/** Moves the client's login to a new email. Their work stays (the workspace is unchanged); old sessions end. */
export async function changeEmail(ws: string, actorEmail: string, id: string, emailRaw: string, baseUrl: string | null, resellerName: string, now = Date.now()): Promise<{ ok: true; client: ClientView } | Fail> {
  const c = mine(ws, id);
  if (!c) return fail(404, "not_found", "Client not found.");
  const email = normalizeEmail(emailRaw);
  if (!EMAIL_RE.test(email)) return fail(400, "email", "Enter a valid login email.");
  if (email === c.loginEmail) return { ok: true, client: viewOf(c, loadWl().payments, now) };
  const taken = mutateAuthDb((db) => {
    if (findUserByEmail(db, email)) return true;
    const u = db.users.find((x) => x.id === c.userId);
    if (!u) return true;
    u.email = email; u.emailVerifiedAt = null;
    return false;
  });
  if (taken) return fail(409, "email_in_use", "That email already has an account. Use a different login email.");
  revokeUserSessions(c.userId, now);
  const old = c.loginEmail;
  const next = { ...c, loginEmail: email };
  mutateWl((db) => { const x = db.clients.find((y) => y.id === id); if (x) x.loginEmail = email; });
  const brand = getBrand(ws, resellerName);
  void sendAccountEmail(old, `Your ${brand.name} login email was changed`, `<p>Your login email for ${escapeHtml(brand.name)} was changed to ${escapeHtml(email)}. Contact ${escapeHtml(brand.name)} if this wasn't you.</p>`, `Login email changed to ${email}.`).catch(() => false);
  await sendWelcome(next, brand, baseUrl, now);
  recordAudit({ actorId: ws, actorEmail, action: "wl.client.email_change", targetType: "wl-client", targetId: id, reason: "Login email changed", details: {} });
  return { ok: true, client: viewOf(next, loadWl().payments, now) };
}

export type ClientAction = "pause" | "resume" | "archive" | "delete" | "resend-welcome";

export async function actOnClient(ws: string, actorEmail: string, resellerName: string, id: string, action: ClientAction, baseUrl: string | null, now = Date.now()): Promise<{ ok: true; client: ClientView | null; emailed?: boolean } | Fail> {
  const c = mine(ws, id);
  if (!c) return fail(404, "not_found", "Client not found.");
  if (action === "resend-welcome") return { ok: true, client: viewOf(c, loadWl().payments, now), emailed: await sendWelcome(c, getBrand(ws, resellerName), baseUrl, now) };
  if (c.adminBlocked && action === "resume") return fail(403, "blocked", "This account is blocked by the platform. Contact support.");
  const next: WlClient = { ...c };
  if (action === "pause") next.state = "paused";
  else if (action === "resume") next.state = c.termEnd && c.termEnd > 0 && c.termStart ? "paid" : "trial";
  else if (action === "archive") next.state = "archived";
  else next.state = "deleted";
  mutateWl((db) => { const i = db.clients.findIndex((x) => x.id === id); if (i >= 0) db.clients[i] = next; });
  syncClient(next, now);
  recordAudit({ actorId: ws, actorEmail, action: `wl.client.${action}`, targetType: "wl-client", targetId: id, reason: `Client ${action}`, details: {} });
  return { ok: true, client: next.state === "deleted" ? null : viewOf(next, loadWl().payments, now) };
}

/** "Pay now": the reseller pays the platform 1,500 credits to keep this client live for a year. Safe to repeat (idempotent per client and term). */
export function payNow(ws: string, actorEmail: string, id: string, now = Date.now()): { ok: true; client: ClientView; balanceAfter: number } | (Fail & { balance?: number; needed?: number }) {
  const c = mine(ws, id);
  if (!c) return fail(404, "not_found", "Client not found.");
  if (c.adminBlocked) return fail(403, "blocked", "This account is blocked by the platform. Contact support.");
  if (c.state === "archived" || c.state === "paused") return fail(409, "not_active", "Switch the account on first.");
  const renewing = c.state === "paid" && !!c.termEnd;
  const from = renewing && (c.termEnd as number) > now ? (c.termEnd as number) : now;
  const key = `wl:${id}:${new Date(from).toISOString().slice(0, 10)}`;
  const r = charge(ws, "wl-client-year", key, { credits: WL.YEAR_CREDITS, actorId: ws, reason: `Tool Library: ${c.businessName}, 1 year`, now });
  if (!r.ok) return { ...fail(402, "insufficient_credits", `You need ${WL.YEAR_CREDITS.toLocaleString("en-IN")} credits. You have ${r.balance.toLocaleString("en-IN")}.`), balance: r.balance, needed: r.needed };
  const next: WlClient = { ...c, state: "paid", termStart: from, termEnd: from + 365 * WL.DAY };
  if (!(r.existing && c.state === "paid")) mutateWl((db) => { const i = db.clients.findIndex((x) => x.id === id); if (i >= 0) db.clients[i] = next; });
  const fresh = r.existing && c.state === "paid" ? c : next;
  syncClient(fresh, now);
  recordAudit({ actorId: ws, actorEmail, action: "wl.client.pay", targetType: "wl-client", targetId: id, reason: `Paid ${WL.YEAR_CREDITS} credits`, details: { termEnd: fresh.termEnd } });
  return { ok: true, client: viewOf(fresh, loadWl().payments, now), balanceAfter: r.balanceAfter };
}

/** The reseller notes what the client paid them. Bookkeeping only: no platform money moves. */
export function recordPayment(ws: string, id: string, input: { amount?: unknown; paidOn?: unknown; method?: unknown; note?: unknown }, now = Date.now()): { ok: true; client: ClientView } | Fail {
  const c = mine(ws, id);
  if (!c) return fail(404, "not_found", "Client not found.");
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) return fail(400, "amount", "Enter the amount received.");
  const paidOn = /^\d{4}-\d{2}-\d{2}$/.test(String(input.paidOn ?? "")) ? String(input.paidOn) : new Date(now).toISOString().slice(0, 10);
  mutateWl((db) => { db.payments.push({ id: newWlId("wlp"), clientId: id, resellerWs: ws, amount, paidOn, method: text(input.method, 30), note: text(input.note, 200), createdAt: now }); });
  return { ok: true, client: viewOf(c, loadWl().payments, now) };
}

// ─── Lists ──────────────────────────────────────────────────────────────────

export interface ClientQuery { q?: string; tool?: string; category?: string; city?: string; status?: string }

export function listClients(ws: string, f: ClientQuery = {}, now = Date.now()): ClientView[] {
  const db = loadWl();
  const q = (f.q ?? "").trim().toLowerCase();
  return db.clients
    .filter((c) => c.resellerWs === ws && c.state !== "deleted")
    .map((c) => viewOf(c, db.payments, now))
    .filter((c) => (!q || [c.businessName, c.clientName, c.loginEmail, c.phone].some((x) => x.toLowerCase().includes(q)))
      && (!f.tool || c.tools.includes(f.tool)) && (!f.category || c.category === f.category) && (!f.city || c.city.toLowerCase() === f.city.toLowerCase())
      && (!f.status || f.status === "all" || c.status === f.status || (f.status === "live" && ["paid", "trial", "renewal_soon"].includes(c.status))))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function overview(ws: string, now = Date.now()) {
  const all = listClients(ws, {}, now).filter((c) => c.status !== "archived");
  const n = (...s: WlStatus[]) => all.filter((c) => s.includes(c.status)).length;
  return {
    total: all.length, live: n("paid", "trial", "renewal_soon"), trial: n("trial"), renewalSoon: n("renewal_soon"), frozen: n("frozen"), paused: n("paused"), paid: n("paid", "renewal_soon"),
    credits: balanceOf(ws), yearCredits: WL.YEAR_CREDITS, trialDays: WL.TRIAL_DAYS,
    cities: [...new Set(all.map((c) => c.city))].sort(), categories: [...new Set(all.map((c) => c.category))].sort(),
  };
}

/** What a signed-in client account needs to draw its own dashboard: its tools and its reseller's brand. Nothing about the reseller's other clients. */
export function clientBootstrap(userId: string, now = Date.now()) {
  const db = loadWl();
  const c = db.clients.find((x) => x.userId === userId && x.state !== "deleted");
  if (!c) return null;
  // A client whose switches don't match what it was given (an older account, or one changed by hand) is put right the first time it opens its dashboard.
  const saved = listRecords()[c.workspaceId]?.tools ?? {};
  const want = switchesFor(c);
  if (TOOL_KEYS.some((k) => saved[k] !== want[k])) syncClient(c, now);
  const brand = db.brands[c.resellerWs] ?? defaultBrand(c.resellerWs, "Your provider");
  const s = statusOf(c, now);
  return {
    /** This client's own sign-in page, where it lands after signing out (never the provider's dashboard). */
    loginPath: `/login/${brand.slug}/${c.publicId}`,
    internal: c.internal ?? "", themeCss: themeCssFor(c, brand.accent),
    businessName: c.businessName, clientName: c.clientName, tools: c.tools, appKeys: appKeysOf(c.tools), hrefs: hrefsFor(c.tools), accent: c.accent || brand.accent,
    frozen: s.status === "frozen" || s.status === "paused" || s.status === "blocked", brand: { name: brand.name, logoUrl: brand.logoUrl, whatsapp: brand.whatsapp, phone: brand.phone, email: brand.email, website: brand.website, address: c.poweredBy === false ? "" : brand.address },
    /** Show "Powered by" with the provider's name, address and contact details. The address is only sent when it is shown. */
    poweredBy: c.poweredBy !== false,
    clientId: c.id,
  };
}
const appKeysOf = (tools: string[]): string[] => tools.flatMap((k) => { const a = toolByKey(k)?.appKey; return a ? [a] : []; });

export function markSignedIn(userId: string, now = Date.now()): void {
  const c = loadWl().clients.find((x) => x.userId === userId);
  if (c && !c.firstSignedInAt) mutateWl((db) => { const x = db.clients.find((y) => y.id === c.id); if (x) x.firstSignedInAt = now; });
}

/** Public: what the branded login page may show. Nothing about any client. */
export function loginMeta(slug: string, publicId = "") {
  const hit = brandBySlug(slug);
  if (!hit) return null;
  const { brand } = hit;
  // A client's own link (?c=) opens the page in the client's business name. The id is a random hint; it shows the business and owner name only.
  const c = publicId ? loadWl().clients.find((x) => x.publicId === publicId && x.resellerWs === hit.ws && x.state !== "deleted" && x.state !== "archived") : undefined;
  // On a client's link the provider's "Powered by" block is shown only when the provider switched it on for that client; the address is sent only then.
  const poweredBy = c ? c.poweredBy !== false : true;
  return { client: c ? { businessName: c.businessName, clientName: c.clientName, accent: c.accent } : null, slug: brand.slug, name: brand.name, logoUrl: brand.logoUrl, accent: brand.accent, tagline: brand.tagline, bullets: brand.bullets, whatsapp: brand.whatsapp, phone: brand.phone, email: brand.email, website: brand.website, address: poweredBy ? brand.address : "", poweredBy, themeCss: c ? themeCssFor(c, brand.accent) : "" };
}

// ─── Platform admin: every client, blocked or due, and what the admin may do about it ────────────────────────────────

export interface AdminClientRow extends ClientView {
  /** The moment access really stops (paid year or trial, the reseller's own date, or an admin's extension). */
  endsAt: number;
}

/** Every white-label client of every reseller, with the date its access ends. For the Control Center only. */
export function adminListClients(now = Date.now()): AdminClientRow[] {
  const db = loadWl();
  return db.clients.filter((c) => c.state !== "deleted").map((c) => ({ ...viewOf(c, db.payments, now), endsAt: effectiveEnd(c) })).sort((a, b) => b.createdAt - a.createdAt);
}

export type AdminClientAction = "extend" | "unblock" | "block" | "mark-paid";
export const ADMIN_EXTEND_MAX_DAYS = 365;

/**
 * What a platform admin can do about a client the reseller did not pay for (it blocks itself when the trial or paid year ends):
 *   extend     more days from now (or from the end, if that is later): also unblocks. This is how a trial is extended after it has ended.
 *   unblock    lifts an admin block; if the account has also run out, it gets `days` (default 7) so it really works again.
 *   block      switches it off whatever its dates say; the reseller cannot lift it.
 *   mark-paid  a paid year from now without taking credits.
 * Everything is written to the admin audit log with the reason.
 */
export function adminClientAction(id: string, action: AdminClientAction, input: { days?: unknown; reason?: unknown }, actor: { id: string; email: string }, now = Date.now()): { ok: true; client: AdminClientRow } | Fail {
  const c = loadWl().clients.find((x) => x.id === id && x.state !== "deleted");
  if (!c) return fail(404, "not_found", "Client not found.");
  const reason = text(input.reason, 300);
  const days = Number(input.days);
  const needDays = action === "extend" || (action === "unblock" && effectiveEnd(c) <= now);
  const gift = input.days === undefined || input.days === null || input.days === "" ? 7 : days;
  if (needDays && (!Number.isFinite(gift) || gift < 1 || gift > ADMIN_EXTEND_MAX_DAYS)) return fail(400, "days", `Enter between 1 and ${ADMIN_EXTEND_MAX_DAYS} days.`);
  const next: WlClient = { ...c };
  if (action === "block") next.adminBlocked = true;
  else if (action === "mark-paid") { next.state = "paid"; next.termStart = now; next.termEnd = now + 365 * WL.DAY; next.trialEndsAt = Math.max(next.trialEndsAt, now); next.adminBlocked = false; if (next.accessExpiresAt && next.accessExpiresAt < next.termEnd) next.accessExpiresAt = null; }
  else {
    next.adminBlocked = false;
    if (needDays) next.adminUntil = Math.max(now, effectiveEnd(c), c.adminUntil ?? 0) + Math.floor(gift) * WL.DAY;
    if (c.state === "paused" || c.state === "archived") next.state = c.termEnd && c.termStart ? "paid" : "trial"; // an unblock brings a switched-off account back too
  }
  mutateWl((db) => { const i = db.clients.findIndex((x) => x.id === id); if (i >= 0) db.clients[i] = next; });
  syncClient(next, now);
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: `wl.admin.${action}`, targetType: "wl-client", targetId: id, reason: reason || `Admin ${action}`, details: { business: c.businessName, reseller: c.resellerWs, ...(needDays ? { days: Math.floor(gift), until: next.adminUntil } : {}) } });
  const db = loadWl();
  return { ok: true, client: { ...viewOf(next, db.payments, now), endsAt: effectiveEnd(next) } };
}

