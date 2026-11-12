// Applications from the public signup funnel (/signup). Stored server-side in InsForge (`app_documents`, key
// "reseller-applications"). The public form can only ADD an application; the console lists them and an admin turns
// an approved one into a reseller (a pending reseller under whoever invited them).

import { createHash, randomBytes } from "node:crypto";
import { docIO } from "@/lib/insforge/doc-store";

export type ApplicationStatus = "new" | "contacted" | "approved" | "rejected";

export interface Application {
  id: string;
  createdAt: number;
  /** Referral code from the invite link (may be empty or unknown). */
  refCode: string;
  name: string;
  /** Normalised Indian mobile: +91XXXXXXXXXX. */
  phone: string;
  email: string;
  answers: { commit: true; budget: true };
  consent: { at: number; text: string };
  status: ApplicationStatus;
  /** Reseller created from this application, once approved. */
  resellerId: string | null;
  /** Hash of the submitter's address (abuse control only; the address itself is not kept). */
  ipHash: string;
}

interface Db { version: 1; applications: Application[] }
const io = docIO("reseller-applications", "RESELLER_APPLICATIONS_PATH", "reseller-applications-store.json");

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, applications: Array.isArray(raw?.applications) ? raw!.applications : [] };
};

export const MAX_APPLICATIONS = 20_000;
export const DUPLICATE_WINDOW_DAYS = 30;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** "98765 43210", "+91-9876543210", "09876543210" -> "+919876543210"; null when it isn't an Indian mobile number. */
export function normalizePhone(raw: string): string | null {
  let d = raw.replace(/[\s().-]/g, "");
  if (d.startsWith("+91")) d = d.slice(3);
  else if (d.startsWith("91") && d.length === 12) d = d.slice(2);
  else if (d.startsWith("0") && d.length === 11) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? `+91${d}` : null;
}

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
const hashIp = (ip: string) => createHash("sha256").update(`signup|${ip}`).digest("hex").slice(0, 24);

export type SubmitResult =
  | { ok: true; duplicate: boolean }
  | { ok: false; code: "invalid" | "not_qualified" | "full"; error: string };

export function submitApplication(raw: unknown, ctx: { ip: string }, now = Date.now()): SubmitResult {
  const r = (raw ?? {}) as Record<string, unknown>;
  // The two eligibility answers are re-checked here: the browser only shows the questions, the server decides.
  if (r.commit !== true || r.budget !== true) return { ok: false, code: "not_qualified", error: "This program needs both commitments." };
  const name = clip(r.name, 100);
  if (name.length < 2 || !/\p{L}/u.test(name)) return { ok: false, code: "invalid", error: "Enter your full name." };
  const phone = normalizePhone(String(r.phone ?? ""));
  if (!phone) return { ok: false, code: "invalid", error: "Enter a valid 10-digit mobile number." };
  if (normalizePhone(String(r.phone2 ?? "")) !== phone) return { ok: false, code: "invalid", error: "The two phone numbers don't match." };
  const email = clip(r.email, 200).toLowerCase();
  if (!EMAIL_RE.test(email)) return { ok: false, code: "invalid", error: "Enter a valid email address." };
  if (r.whatsappConsent !== true) return { ok: false, code: "invalid", error: "Please confirm your WhatsApp number and availability." };

  const db = load();
  const cutoff = now - DUPLICATE_WINDOW_DAYS * 86_400_000;
  // Same phone or email again within 30 days: acknowledge without creating a second application (and without telling anyone which one matched).
  if (db.applications.some((a) => a.createdAt >= cutoff && (a.phone === phone || a.email === email))) return { ok: true, duplicate: true };
  if (db.applications.length >= MAX_APPLICATIONS) return { ok: false, code: "full", error: "We can't take new applications right now. Please try again later." };

  db.applications.unshift({
    id: `app_${randomBytes(9).toString("base64url")}`,
    createdAt: now,
    refCode: clip(r.ref, 60).toLowerCase(),
    name, phone, email,
    answers: { commit: true, budget: true },
    consent: { at: now, text: clip(r.consentText, 400) },
    status: "new", resellerId: null, ipHash: hashIp(ctx.ip),
  });
  io.write(db);
  return { ok: true, duplicate: false };
}

export const listApplications = (status?: ApplicationStatus): Application[] => load().applications.filter((a) => !status || a.status === status);

export function setApplicationStatus(id: string, status: ApplicationStatus, resellerId?: string | null): Application | null {
  const db = load();
  const app = db.applications.find((a) => a.id === id);
  if (!app) return null;
  app.status = status;
  if (resellerId !== undefined) app.resellerId = resellerId;
  io.write(db);
  return app;
}

export function deleteApplication(id: string): boolean {
  const db = load();
  const n = db.applications.length;
  db.applications = db.applications.filter((a) => a.id !== id);
  if (db.applications.length === n) return false;
  io.write(db);
  return true;
}

/** Hash of an address, for the rate limiter in the public route. */
export const ipKey = hashIp;
