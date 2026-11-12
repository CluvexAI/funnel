// AI Ads Portal accounts: the sign-up profile (person + business profile + niche), sign-in and the saved Inserts, stored in
// the InsForge database table `public.ai_ads_accounts` (migrations/009_ai_ads_accounts.sql), one row per account, per
// workspace. The ad builder reads the business type / niche from here. (Without InsForge keys — tests — a memory map stands in.) Sign-in is email + password (scrypt hash, never returned). "Forgot password" emails a new
// temporary password to the account's address — it is never shown on screen, so typing someone else's email gains nothing.

import { randomBytes } from "node:crypto";
import { createAdminClient } from "@insforge/sdk";
import { currentWorkspace } from "@/lib/workspace-context";
import { burnPasswordCheck, hashPassword, verifyPassword } from "@/lib/auth/password";

export interface BusinessProfile {
  name: string;
  niche: string;
  /** ISO code of the business location. */
  location: string;
  street: string;
  suite: string;
  city: string;
  zip: string;
  state: string;
  phoneCountry: string;
  phone: string;
}

/** "Inserts": the business default values that personalise every ad (Business Default Values + Custom Insert). */
export interface AdsInserts {
  businessName: string;
  ownerName: string;
  website: string;
  privacyUrl: string;
  targetArea: string;
  phoneCountry: string;
  phone: string;
  address: string;
  /** Links (http/https) to the best customer testimonials, used when creating an ad set. */
  testimonialLinks: string[];
  customWebsite: string;
}

export interface AdsAccountRecord {
  id: string;
  /** Console user who created it ("local" when sign-in is not active in development). */
  ownerUserId: string;
  firstName: string;
  lastName: string;
  /** Lowercase — the sign-in key within a workspace. */
  email: string;
  phone: string;
  country: string;
  business: BusinessProfile;
  createdAt: number;
  updatedAt: number;
  lastSignInAt: number | null;
  signInCount: number;
  /** scrypt hash. Missing on accounts made before passwords existed (they use Forgot password to set one). */
  passwordHash?: string;
  passwordResetAt?: number | null;
  /** Saved Inserts; until the owner edits them they are derived from the sign-up profile. */
  inserts?: AdsInserts;
}

/** The record without secrets — the only shape that leaves the server. */
export type PublicAdsAccount = Omit<AdsAccountRecord, "passwordHash" | "inserts"> & { hasPassword: boolean; inserts: AdsInserts };

/** Inserts seeded from everything collected at sign-up (business name, owner, phone, address, location). */
export function defaultInserts(a: Pick<AdsAccountRecord, "firstName" | "lastName" | "business">): AdsInserts {
  const b = a.business;
  return {
    businessName: b.name,
    ownerName: [a.firstName, a.lastName].filter(Boolean).join(" "),
    website: "",
    privacyUrl: "",
    targetArea: [b.city, b.state].filter(Boolean).join(", "),
    phoneCountry: b.phoneCountry,
    phone: b.phone,
    address: [b.street, b.suite, b.city, b.state, b.zip].filter(Boolean).join(", "),
    testimonialLinks: [],
    customWebsite: "",
  };
}

export function publicAccount(a: AdsAccountRecord): PublicAdsAccount {
  const { passwordHash, inserts, ...rest } = a;
  const base = inserts ?? defaultInserts(a);
  // Older saves kept free text in `testimonial`: keep only the links that were in it.
  const legacy = (base as unknown as { testimonial?: unknown }).testimonial;
  const links = Array.isArray(base.testimonialLinks) ? base.testimonialLinks : typeof legacy === "string" ? (legacy.match(/https?:\/\/[^\s,]+/gi) ?? []) : [];
  const { testimonial: _drop, ...clean } = base as AdsInserts & { testimonial?: unknown };
  void _drop;
  return { ...rest, hasPassword: !!passwordHash, inserts: { ...clean, testimonialLinks: links } };
}

export const MAX_TESTIMONIAL_LINKS = 10;
export const MIN_PASSWORD = 8;
export const passwordIssue = (p: unknown): string | null =>
  typeof p !== "string" || p.length < MIN_PASSWORD ? `Password must be at least ${MIN_PASSWORD} characters.` : p.length > 200 ? "Password is too long." : null;

const TABLE = "ai_ads_accounts";
const MAX_ACCOUNTS = 2000;

const remote = (): boolean => !!(process.env.INSFORGE_URL && process.env.INSFORGE_API_KEY) && !process.env.VITEST && process.env.NODE_ENV !== "test";
const client = () => createAdminClient({ baseUrl: process.env.INSFORGE_URL!, apiKey: process.env.INSFORGE_API_KEY! }).database;
const workspace = (): string => currentWorkspace() ?? "agency";
const mem = new Map<string, AdsAccountRecord & { workspace: string }>();

type Row = Record<string, unknown>;
const ms = (v: unknown): number | null => (typeof v === "string" && v ? Date.parse(v) : null);
const iso8601 = (n: number | null | undefined): string | null => (n ? new Date(n).toISOString() : null);

function toRow(a: AdsAccountRecord): Row {
  const b = a.business;
  return {
    id: a.id, workspace: workspace(), owner_user_id: a.ownerUserId, first_name: a.firstName, last_name: a.lastName, email: a.email,
    phone: a.phone, country: a.country, pw_hash: a.passwordHash ?? null, pw_reset_at: iso8601(a.passwordResetAt),
    business_name: b.name, business_niche: b.niche, business_location: b.location, business_street: b.street, business_suite: b.suite,
    business_city: b.city, business_zip: b.zip, business_state: b.state, business_phone_country: b.phoneCountry, business_phone: b.phone,
    inserts: a.inserts ?? null, sign_in_count: a.signInCount, last_sign_in_at: iso8601(a.lastSignInAt),
    created_at: iso8601(a.createdAt), updated_at: iso8601(a.updatedAt),
  };
}

function fromRow(r: Row): AdsAccountRecord {
  const str = (k: string) => (typeof r[k] === "string" ? (r[k] as string) : "");
  return {
    id: str("id"), ownerUserId: str("owner_user_id"), firstName: str("first_name"), lastName: str("last_name"), email: str("email"),
    phone: str("phone"), country: str("country") || "in",
    business: {
      name: str("business_name"), niche: str("business_niche"), location: str("business_location"), street: str("business_street"),
      suite: str("business_suite"), city: str("business_city"), zip: str("business_zip"), state: str("business_state"),
      phoneCountry: str("business_phone_country") || "in", phone: str("business_phone"),
    },
    createdAt: ms(r.created_at) ?? 0, updatedAt: ms(r.updated_at) ?? 0, lastSignInAt: ms(r.last_sign_in_at),
    signInCount: typeof r.sign_in_count === "number" ? r.sign_in_count : 0,
    passwordHash: str("pw_hash") || undefined, passwordResetAt: ms(r.pw_reset_at),
    inserts: r.inserts && typeof r.inserts === "object" ? (r.inserts as AdsInserts) : undefined,
  };
}

function fail(error: { message?: string } | null | undefined): never {
  throw new Error(`ai_ads_accounts: ${error?.message ?? "database error"}`);
}

/** The storage layer: InsForge table when configured, memory otherwise. */
const repo = {
  async byEmail(email: string): Promise<AdsAccountRecord | null> {
    if (!remote()) return [...mem.values()].find((a) => a.workspace === workspace() && a.email === email) ?? null;
    const { data, error } = await client().from(TABLE).select("*").eq("workspace", workspace()).eq("email", email).limit(1);
    if (error) fail(error);
    return data && data[0] ? fromRow(data[0] as Row) : null;
  },
  async byOwner(owner: string): Promise<AdsAccountRecord | null> {
    if (!remote()) return [...mem.values()].filter((a) => a.workspace === workspace() && a.ownerUserId === owner).sort((x, y) => y.createdAt - x.createdAt)[0] ?? null;
    const { data, error } = await client().from(TABLE).select("*").eq("workspace", workspace()).eq("owner_user_id", owner).order("created_at", { ascending: false }).limit(1);
    if (error) fail(error);
    return data && data[0] ? fromRow(data[0] as Row) : null;
  },
  async count(): Promise<number> {
    if (!remote()) return [...mem.values()].filter((a) => a.workspace === workspace()).length;
    const { data, error } = await client().from(TABLE).select("id").eq("workspace", workspace()).limit(MAX_ACCOUNTS + 1);
    if (error) fail(error);
    return data?.length ?? 0;
  },
  /** false when another request created the same email first (unique violation). */
  async insert(a: AdsAccountRecord): Promise<boolean> {
    if (!remote()) {
      if ([...mem.values()].some((x) => x.workspace === workspace() && x.email === a.email)) return false;
      mem.set(a.id, { ...a, workspace: workspace() });
      return true;
    }
    const { error } = await client().from(TABLE).insert([toRow(a)]);
    if (error) {
      if (/duplicate|unique/i.test(error.message ?? "")) return false;
      fail(error);
    }
    return true;
  },
  async update(a: AdsAccountRecord): Promise<void> {
    if (!remote()) { mem.set(a.id, { ...a, workspace: workspace() }); return; }
    const { id: _id, ...row } = toRow(a);
    void _id;
    const { error } = await client().from(TABLE).update(row).eq("id", a.id);
    if (error) fail(error);
  },
};

const t = (v: unknown, n: number): string => (typeof v === "string" ? v.trim().slice(0, n) : "");
const digits = (v: unknown): string => (typeof v === "string" ? v.replace(/\D/g, "").slice(0, 15) : "");
const iso = (v: unknown, fallback: string): string => {
  const s = t(v, 2).toLowerCase();
  return /^[a-z]{2}$/.test(s) ? s : fallback;
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const phoneOk = (country: string, phone: string): boolean => (country === "in" ? phone.length === 10 : phone.length >= 6 && phone.length <= 15);

export interface SignUpInput {
  firstName?: unknown; lastName?: unknown; email?: unknown; phone?: unknown; country?: unknown; business?: unknown; password?: unknown;
}

/** Validate a sign-up payload (also used to double-check the client). Returns the clean record fields or an error. */
export function cleanSignUp(body: SignUpInput): { ok: true; value: Omit<AdsAccountRecord, "id" | "ownerUserId" | "createdAt" | "updatedAt" | "lastSignInAt" | "signInCount"> } | { ok: false; error: string } {
  const firstName = t(body.firstName, 80);
  const lastName = t(body.lastName, 80);
  const email = t(body.email, 200).toLowerCase();
  const country = iso(body.country, "in");
  const phone = digits(body.phone);
  if (!firstName) return { ok: false, error: "Please enter your first name." };
  if (!EMAIL_RE.test(email)) return { ok: false, error: "Please enter a valid email address." };
  if (!phoneOk(country, phone)) return { ok: false, error: country === "in" ? "Please enter your 10-digit phone number." : "Please enter a valid phone number." };
  const b = (body.business && typeof body.business === "object" ? body.business : {}) as Record<string, unknown>;
  const phoneCountry = iso(b.phoneCountry, country);
  const business: BusinessProfile = {
    name: t(b.name, 160), niche: t(b.niche, 120), location: iso(b.location, ""), street: t(b.street, 200), suite: t(b.suite, 60),
    city: t(b.city, 100), zip: t(b.zip, 20), state: t(b.state, 100), phoneCountry, phone: digits(b.phone),
  };
  if (!business.name) return { ok: false, error: "Please enter your business name." };
  if (!business.niche) return { ok: false, error: "Please select your business niche." };
  if (!business.location) return { ok: false, error: "Please select your business location." };
  if (!business.street) return { ok: false, error: "Please enter your street address." };
  if (!business.city) return { ok: false, error: "Please enter your city." };
  if (!business.zip) return { ok: false, error: "Please enter your zip / postal code." };
  if (!phoneOk(business.phoneCountry, business.phone)) return { ok: false, error: "Please enter a valid business phone number." };
  return { ok: true, value: { firstName, lastName, email, phone, country, business } };
}

export async function signUp(body: SignUpInput, ownerUserId: string, now = Date.now()): Promise<{ ok: true; account: AdsAccountRecord } | { ok: false; error: string; code: string }> {
  const clean = cleanSignUp(body);
  if (!clean.ok) return { ok: false, error: clean.error, code: "invalid" };
  const pwIssue = passwordIssue(body.password);
  if (pwIssue) return { ok: false, error: pwIssue, code: "invalid" };
  const exists = { ok: false as const, error: "An Ad Portal account with this email already exists — please sign in.", code: "exists" };
  if (await repo.byEmail(clean.value.email)) return exists;
  if ((await repo.count()) >= MAX_ACCOUNTS) return { ok: false, error: "Account limit reached.", code: "limit" };
  const account: AdsAccountRecord = {
    id: `aa_${randomBytes(6).toString("hex")}`, ownerUserId, ...clean.value,
    createdAt: now, updatedAt: now, lastSignInAt: now, signInCount: 1, passwordHash: await hashPassword(body.password as string),
  };
  account.inserts = defaultInserts(account); // everything from sign-up is saved under Inserts from day one
  if (!(await repo.insert(account))) return exists;
  return { ok: true, account };
}

export async function signIn(emailRaw: unknown, passwordRaw: unknown, now = Date.now()): Promise<{ ok: true; account: AdsAccountRecord } | { ok: false; error: string; code: string }> {
  const email = t(emailRaw, 200).toLowerCase();
  const password = typeof passwordRaw === "string" ? passwordRaw.slice(0, 200) : "";
  const account = await repo.byEmail(email);
  // One message for "no such account" and "wrong password": don't reveal which emails exist.
  const bad = { ok: false as const, error: "Incorrect email or password.", code: "mismatch" };
  if (!account) { await burnPasswordCheck(password); return bad; }
  if (!account.passwordHash) {
    return { ok: false, error: "This account has no password yet. Use “Forgot password?” to get one by email.", code: "no_password" };
  }
  if (!(await verifyPassword(password, account.passwordHash))) return bad;
  account.lastSignInAt = now;
  account.signInCount += 1;
  await repo.update(account);
  return { ok: true, account };
}

/**
 * Forgot password: sets a new random temporary password and returns it so the ROUTE can email it. Returns null when no
 * account has this email. The caller must never put the password in an HTTP response.
 */
export async function resetPassword(emailRaw: unknown, now = Date.now()): Promise<{ account: AdsAccountRecord; temporary: string } | null> {
  const email = t(emailRaw, 200).toLowerCase();
  const account = await repo.byEmail(email);
  if (!account) return null;
  const temporary = randomBytes(9).toString("base64url"); // 12 URL-safe characters
  account.passwordHash = await hashPassword(temporary);
  account.passwordResetAt = now;
  account.updatedAt = now;
  await repo.update(account);
  return { account, temporary };
}

/**
 * Bring an account that so far only exists in the browser (signed up before accounts were stored in the database) into
 * the database. It has no password yet — signing in again needs "Forgot password" (the reset goes to the account's email).
 * Does nothing when this console user already has a row.
 */
export async function adoptProfile(ownerUserId: string, body: object, now = Date.now()): Promise<{ ok: true; account: AdsAccountRecord } | { ok: false; error: string; code: string }> {
  const mine = await repo.byOwner(ownerUserId);
  if (mine) return { ok: true, account: mine };
  const b = body as Record<string, unknown>;
  const biz = (b.business && typeof b.business === "object" ? b.business : {}) as Record<string, unknown>;
  const email = t(b.email, 200).toLowerCase();
  const firstName = t(b.firstName, 80);
  const country = iso(b.country, "in");
  if (!EMAIL_RE.test(email)) return { ok: false, error: "Your profile has no valid email address.", code: "invalid" };
  if (await repo.byEmail(email)) return { ok: false, error: "An Ad Portal account with this email already exists — sign in to it.", code: "exists" };
  const account: AdsAccountRecord = {
    id: `aa_${randomBytes(6).toString("hex")}`, ownerUserId, firstName: firstName || "Owner", lastName: t(b.lastName, 80), email,
    phone: digits(b.phone), country,
    business: {
      name: t(biz.name, 160) || `${firstName || "My"}'s Business`, niche: t(biz.niche, 120) || "Other / Not listed", location: iso(biz.location, country),
      street: t(biz.street, 200), suite: t(biz.suite, 60), city: t(biz.city, 100), zip: t(biz.zip, 20), state: t(biz.state, 100),
      phoneCountry: iso(biz.phoneCountry, country), phone: digits(biz.phone) || digits(b.phone),
    },
    createdAt: now, updatedAt: now, lastSignInAt: now, signInCount: 1,
  };
  account.inserts = defaultInserts(account);
  if (!(await repo.insert(account))) return { ok: false, error: "An Ad Portal account with this email already exists — sign in to it.", code: "exists" };
  return { ok: true, account };
}

/**
 * Set or change the password of this console user's account. An account that has none yet (adopted from the browser)
 * can simply set one; otherwise the current password must be given.
 */
export async function changePassword(ownerUserId: string, currentRaw: unknown, nextRaw: unknown, now = Date.now()): Promise<{ ok: true } | { ok: false; error: string; code: string }> {
  const account = await repo.byOwner(ownerUserId);
  if (!account) return { ok: false, error: "No Ad Portal account found. Sign up first.", code: "not_found" };
  const issue = passwordIssue(nextRaw);
  if (issue) return { ok: false, error: issue, code: "invalid" };
  if (account.passwordHash) {
    const current = typeof currentRaw === "string" ? currentRaw.slice(0, 200) : "";
    if (!(await verifyPassword(current, account.passwordHash))) return { ok: false, error: "Your current password is incorrect.", code: "mismatch" };
  }
  account.passwordHash = await hashPassword(nextRaw as string);
  account.updatedAt = now;
  await repo.update(account);
  return { ok: true };
}

/** The account created by this console user (most recent), if any. */
export const accountOf = (ownerUserId: string): Promise<AdsAccountRecord | null> => repo.byOwner(ownerUserId);

export const accountByEmail = (emailRaw: unknown): Promise<AdsAccountRecord | null> => repo.byEmail(t(emailRaw, 200).toLowerCase());

const url = (v: unknown, n = 300): string => {
  const x = t(v, n);
  if (!x) return "";
  try {
    const u = new URL(/^https?:\/\//i.test(x) ? x : `https://${x}`);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : "";
  } catch {
    return "";
  }
};

/** Save the Inserts form. Links must be http(s); text is trimmed and length-limited. */
export async function saveInserts(ownerUserId: string, body: object, now = Date.now()): Promise<{ ok: true; account: AdsAccountRecord } | { ok: false; error: string; code: string }> {
  const b = body as Record<string, unknown>;
  const account = await repo.byOwner(ownerUserId);
  if (!account) return { ok: false, error: "No Ad Portal account found. Sign up first.", code: "not_found" };
  const website = url(b.website);
  const privacyUrl = url(b.privacyUrl);
  const customWebsite = url(b.customWebsite);
  if (t(b.website, 300) && !website) return { ok: false, error: "Business website must be a valid web address.", code: "invalid" };
  if (t(b.privacyUrl, 300) && !privacyUrl) return { ok: false, error: "Privacy policy URL must be a valid web address.", code: "invalid" };
  if (t(b.customWebsite, 300) && !customWebsite) return { ok: false, error: "Website must be a valid web address.", code: "invalid" };
  const phoneCountry = iso(b.phoneCountry, account.business.phoneCountry);
  const phone = digits(b.phone);
  if (phone && !phoneOk(phoneCountry, phone)) return { ok: false, error: "Please enter a valid business phone number.", code: "invalid" };
  // Customer testimonials are links only: one per line / comma / space, each a real http(s) address.
  const rawLinks = Array.isArray(b.testimonialLinks) ? b.testimonialLinks.map((x) => String(x)) : typeof b.testimonialLinks === "string" ? [b.testimonialLinks] : [];
  const entries = rawLinks.flatMap((x) => x.split(/[\s,]+/)).map((x) => x.trim()).filter(Boolean);
  if (entries.length > MAX_TESTIMONIAL_LINKS) return { ok: false, error: `You can add up to ${MAX_TESTIMONIAL_LINKS} testimonial links.`, code: "invalid" };
  const testimonialLinks: string[] = [];
  for (const e of entries) {
    const link = url(e, 500);
    if (!link || !/^https?:\/\/[^/]+\.[^/]+/i.test(link)) return { ok: false, error: `“${e.slice(0, 60)}” is not a valid link. Customer testimonials must be web links (https://…).`, code: "invalid" };
    if (!testimonialLinks.includes(link)) testimonialLinks.push(link);
  }
  const businessName = t(b.businessName, 160);
  if (!businessName) return { ok: false, error: "Business name is required.", code: "invalid" };
  account.inserts = {
    businessName, ownerName: t(b.ownerName, 160), website, privacyUrl, targetArea: t(b.targetArea, 160),
    phoneCountry, phone, address: t(b.address, 300), testimonialLinks, customWebsite,
  };
  account.updatedAt = now;
  await repo.update(account);
  return { ok: true, account };
}
