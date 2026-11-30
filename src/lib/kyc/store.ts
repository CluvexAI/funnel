// Reseller payout KYC: PAN + a bank account (+ optional document copies in the private store). No Aadhaar is
// collected, by design: see docs/kyc-and-aadhaar.md. PAN and the account number are encrypted at rest (AES-256-GCM,
// KYC_ENC_KEY / TOKEN_ENC_KEY, fail-closed in production); lists and the reseller's own view show only the last
// characters. Reading the full values is an admin-only, audited "reveal" used when a payout is made.
//
// Verification: PAN-name and bank-account name matching need a licensed provider (NSDL/Protean PAN verification,
// a bank "penny drop" API). None is wired up, so records start "unverified" and an admin must confirm both checks
// by hand before approving. The data model and review flow already carry the result a provider would return.

import { createHmac } from "node:crypto";
import { docIO } from "@/lib/insforge/doc-store";
import { makeCipher, sessionSecret } from "@/lib/security/secrets";
import { audit, deletePrivateFile, getRecord } from "@/lib/files/private-store";

export const NOTICE_VERSION = "kyc-2026-11";
export const KYC_RETENTION_DAYS = Number(process.env.KYC_RETENTION_DAYS) > 0 ? Number(process.env.KYC_RETENTION_DAYS) : 2190; // 6 years: confirm with your CA

export type KycStatus = "submitted" | "approved" | "rejected" | "needs_info";
export type VerifyState = "unverified" | "verified" | "mismatch";

export interface KycRecord {
  resellerId: string;
  legalName: string;
  panEnc: string;
  panLast4: string;
  /** Keyed hash of the PAN, to spot the same PAN used on two accounts without decrypting anything. */
  panHash: string;
  duplicatePan: boolean;
  bank: { holderName: string; accountEnc: string; accountLast4: string; ifsc: string };
  documents: { panCard: string | null; bankProof: string | null };
  verification: { pan: VerifyState; bank: VerifyState; method: "manual" | "provider" };
  status: KycStatus;
  consent: { at: number; noticeVersion: string; ip: string };
  submittedAt: number;
  reviewedAt: number | null;
  reviewedBy: string | null;
  reviewNote: string;
  retainUntil: number;
  erasedAt: number | null;
}

interface Db { version: 1; records: KycRecord[] }
const io = docIO("kyc", "KYC_STORE_PATH", "kyc-store.json");
const cipher = makeCipher("cluvex-kyc-v1", ["KYC_ENC_KEY", "TOKEN_ENC_KEY"]);

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, records: Array.isArray(raw?.records) ? raw!.records : [] };
};
const save = (db: Db) => io.write(db);

const hashPan = (pan: string) => createHmac("sha256", sessionSecret(["KYC_ENC_KEY", "TOKEN_ENC_KEY", "SESSION_SECRET"])).update(`pan|${pan}`).digest("hex");

// ─── Validation ─────────────────────────────────────────────────────────────

/** PAN: 5 letters, 4 digits, 1 letter; the 4th letter is the holder type (P person, C company, F firm, ...). */
const PAN_RE = /^[A-Z]{3}[ABCFGHLJPTK][A-Z][0-9]{4}[A-Z]$/;
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const ACCOUNT_RE = /^[0-9]{9,18}$/;

export const normalizePan = (v: string) => v.replace(/\s+/g, "").toUpperCase();
export const isValidPan = (v: string) => PAN_RE.test(normalizePan(v));
export const isValidIfsc = (v: string) => IFSC_RE.test(v.trim().toUpperCase());
export const isValidAccount = (v: string) => ACCOUNT_RE.test(v.replace(/\s+/g, ""));

const clean = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");

export interface KycInput {
  legalName: unknown; pan: unknown; holderName: unknown; accountNumber: unknown; ifsc: unknown;
  consent: unknown; documents?: { panCard?: unknown; bankProof?: unknown };
}

export type SubmitResult = { ok: true; record: KycRecord } | { ok: false; error: string };

export function submitKyc(resellerId: string, input: KycInput, ctx: { ip: string }, now = Date.now()): SubmitResult {
  if (input.consent !== true) return { ok: false, error: "Please tick the box to agree to how your details are used." };
  const legalName = clean(input.legalName, 120);
  const holderName = clean(input.holderName, 120);
  const pan = normalizePan(String(input.pan ?? ""));
  const account = String(input.accountNumber ?? "").replace(/\s+/g, "");
  const ifsc = String(input.ifsc ?? "").trim().toUpperCase();
  if (!legalName) return { ok: false, error: "Enter your name exactly as it appears on your PAN card." };
  if (!PAN_RE.test(pan)) return { ok: false, error: "That PAN doesn't look right. It has 10 characters, like ABCPE1234F." };
  if (!holderName) return { ok: false, error: "Enter the bank account holder's name." };
  if (!ACCOUNT_RE.test(account)) return { ok: false, error: "The account number should be 9 to 18 digits." };
  if (!IFSC_RE.test(ifsc)) return { ok: false, error: "That IFSC code doesn't look right, e.g. HDFC0001234." };

  const docs = { panCard: null as string | null, bankProof: null as string | null };
  for (const [slot, kind] of [["panCard", "pan_card"], ["bankProof", "bank_proof"]] as const) {
    const id = input.documents?.[slot];
    if (id === undefined || id === null || id === "") continue;
    const rec = typeof id === "string" ? getRecord(id) : undefined;
    // A document can only be attached by (and to) the reseller it was uploaded for.
    if (!rec || rec.ownerKind !== "reseller" || rec.ownerId !== resellerId || rec.kind !== kind) return { ok: false, error: "One of the attached documents isn't valid. Upload it again." };
    docs[slot] = rec.id;
  }

  const db = load();
  const panHash = hashPan(pan);
  const duplicatePan = db.records.some((r) => r.resellerId !== resellerId && r.erasedAt === null && r.panHash === panHash);
  const record: KycRecord = {
    resellerId, legalName, panEnc: cipher.encrypt(pan), panLast4: pan.slice(-4), panHash, duplicatePan,
    bank: { holderName, accountEnc: cipher.encrypt(account), accountLast4: account.slice(-4), ifsc },
    documents: docs,
    verification: { pan: "unverified", bank: "unverified", method: "manual" },
    status: "submitted",
    consent: { at: now, noticeVersion: NOTICE_VERSION, ip: ctx.ip },
    submittedAt: now, reviewedAt: null, reviewedBy: null, reviewNote: "",
    retainUntil: now + KYC_RETENTION_DAYS * 86_400_000,
    erasedAt: null,
  };
  db.records = [...db.records.filter((r) => r.resellerId !== resellerId), record];
  save(db);
  return { ok: true, record };
}

// ─── Views ──────────────────────────────────────────────────────────────────

/** What lists and the reseller's own screen get: no full PAN, no full account number, no key material. */
export function maskedView(r: KycRecord) {
  return {
    resellerId: r.resellerId,
    legalName: r.legalName,
    pan: `••••••${r.panLast4}`,
    bank: { holderName: r.bank.holderName, account: `••••${r.bank.accountLast4}`, ifsc: r.bank.ifsc },
    documents: r.documents,
    verification: r.verification,
    status: r.status,
    duplicatePan: r.duplicatePan,
    submittedAt: r.submittedAt,
    reviewedAt: r.reviewedAt,
    reviewNote: r.reviewNote,
    retainUntil: r.retainUntil,
    erased: r.erasedAt !== null,
  };
}

export const getKyc = (resellerId: string): KycRecord | undefined => load().records.find((r) => r.resellerId === resellerId && r.erasedAt === null);
export const listKyc = (status?: KycStatus): KycRecord[] => load().records.filter((r) => r.erasedAt === null && (!status || r.status === status));

// ─── Review ─────────────────────────────────────────────────────────────────

export type ReviewResult = { ok: true } | { ok: false; error: string };

export function reviewKyc(
  resellerId: string,
  decision: { action: "approve" | "reject" | "needs_info"; note?: string; panChecked?: boolean; bankChecked?: boolean },
  reviewer: string,
  now = Date.now(),
): ReviewResult {
  const db = load();
  const rec = db.records.find((r) => r.resellerId === resellerId && r.erasedAt === null);
  if (!rec) return { ok: false, error: "No KYC record for that reseller." };
  if (decision.action === "approve") {
    // No provider is connected, so approval is a person's statement that they checked both against the documents / a penny-drop.
    if (!decision.panChecked || !decision.bankChecked) return { ok: false, error: "Confirm you checked the PAN and the bank account before approving." };
    rec.verification = { pan: "verified", bank: "verified", method: "manual" };
    rec.status = "approved";
  } else {
    rec.status = decision.action === "reject" ? "rejected" : "needs_info";
  }
  rec.reviewedAt = now;
  rec.reviewedBy = reviewer;
  rec.reviewNote = clean(decision.note, 500);
  save(db);
  audit({ fileId: `kyc:${resellerId}`, action: "link", actor: reviewer, detail: `kyc ${decision.action}` }, now);
  return { ok: true };
}

/** Full PAN / account number, for making a payout. Admin only; every call is logged. */
export function revealKyc(resellerId: string, actor: string, now = Date.now()): { pan: string; accountNumber: string; ifsc: string; holderName: string } | null {
  const rec = getKyc(resellerId);
  if (!rec || rec.status !== "approved") return null;
  audit({ fileId: `kyc:${resellerId}`, action: "download", actor, detail: "kyc reveal" }, now);
  return { pan: cipher.decrypt(rec.panEnc), accountNumber: cipher.decrypt(rec.bank.accountEnc), ifsc: rec.bank.ifsc, holderName: rec.bank.holderName };
}

/** Erase everything sensitive: the encrypted values, the document copies, and the identifying details. */
export async function eraseKyc(resellerId: string, actor: string, now = Date.now()): Promise<boolean> {
  const db = load();
  const rec = db.records.find((r) => r.resellerId === resellerId && r.erasedAt === null);
  if (!rec) return false;
  for (const id of [rec.documents.panCard, rec.documents.bankProof]) if (id) await deletePrivateFile(id, actor, "delete", now);
  Object.assign(rec, {
    legalName: "", panEnc: "", panLast4: "", panHash: "", duplicatePan: false,
    bank: { holderName: "", accountEnc: "", accountLast4: "", ifsc: "" },
    documents: { panCard: null, bankProof: null }, erasedAt: now,
  });
  save(db);
  audit({ fileId: `kyc:${resellerId}`, action: "delete", actor, detail: "kyc erased" }, now);
  return true;
}

/** Cron: erase records past their retention date. */
export async function eraseExpiredKyc(now = Date.now()): Promise<number> {
  const due = load().records.filter((r) => r.erasedAt === null && r.retainUntil <= now);
  let n = 0;
  for (const r of due) if (await eraseKyc(r.resellerId, "retention", now)) n++;
  return n;
}
