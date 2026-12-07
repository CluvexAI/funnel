// Admin view of reseller workspaces: one record per reseller (derived from the logins and the reselling data, so there is
// nothing to keep in sync), and the single Pause / Block / Release action that changes the reseller status, the login and
// the sessions together so the Reselling page and the Account page can never disagree.

import { escapeHtml, sendAccountEmail } from "@/lib/auth/mail";
import { revokeUserSessions } from "@/lib/auth/service";
import { effectiveAccountState } from "@/lib/auth/account-state";
import { getAuthDb, mutateAuthDb, type AccountState, type AuthUser } from "@/lib/auth/store";
import { readReselling, writeReselling } from "@/lib/reselling/store";
import { balanceOf, hasBalanceRecord } from "@/lib/credits/store";
import { resolveAccess, updateRecord, type Hold } from "./access";
import { recordAudit } from "./audit";
import { usageSummary } from "@/lib/workspace-quota";

/** The Company's own reseller record: never held or blocked. */
export const ROOT_RESELLER_ID = "rs-root";
const DAY = 86_400_000;

interface ResellerRow { id: string; name?: string; contact?: string; status?: string; sponsorId?: string | null; trialEndsAt?: number | null; expiresAt?: number | null; suspendedFrom?: string | null; code?: string; createdAt?: number }

function resellerRows(): ResellerRow[] {
  const rows = readReselling().doc?.resellers;
  return Array.isArray(rows) ? (rows as ResellerRow[]).filter((r) => r && typeof r.id === "string") : [];
}

/** Change one reseller's record in the reselling data (retries once if the browser saved at the same moment). */
export function mutateResellerRow(resellerId: string, fn: (r: ResellerRow) => void): boolean {
  for (let attempt = 0; attempt < 2; attempt++) {
    const env = readReselling();
    const doc = env.doc as { resellers?: ResellerRow[] } | null;
    const row = doc?.resellers?.find((r) => r?.id === resellerId);
    if (!doc || !row) return false;
    fn(row);
    if (writeReselling(JSON.stringify(doc), env.rev).ok) return true;
  }
  return false;
}

export interface AccountRow {
  resellerId: string;
  userId: string | null;
  name: string;
  email: string;
  contact: string;
  accountState: AccountState | null;
  resellerStatus: string | null;
  loginStatus: "active" | "disabled" | "none";
  hold: Hold | null;
  preset: "trial" | "active";
  trialEndsAt: number | null;
  paidUntil: number | null;
  /** The host reseller whose signup link this account joined through: name and email ("" when top level). */
  sponsor: string;
  sponsorEmail: string;
  credits: number;
  lastLoginAt: number | null;
  createdAt: number;
  usageToday: Record<string, number>;
}

function rowFor(u: AuthUser, rows: ResellerRow[]): AccountRow {
  const rr = rows.find((r) => r.id === u.resellerId);
  const sponsorId = rr?.sponsorId ?? u.sponsorId ?? null;
  const host = sponsorId ? rows.find((r) => r.id === sponsorId) : undefined;
  const sponsor = host?.name ?? "";
  // The host's sign-in email; failing that, the email written in their contact line.
  const hostLogin = sponsorId ? getAuthDb().users.find((x) => x.kind === "reseller" && x.resellerId === sponsorId) : undefined;
  const sponsorEmail = hostLogin?.email ?? (typeof host?.contact === "string" ? host.contact.match(/[^\s@·,;<>]+@[^\s@·,;<>]+\.[^\s@·,;<>]{2,}/)?.[0]?.toLowerCase() ?? "" : "");
  const ws = u.resellerId as string;
  const access = resolveAccess(ws, u.accountState);
  const usage = usageSummary(ws);
  return {
    resellerId: ws, userId: u.id, name: u.name, email: u.email, contact: rr?.contact ?? "",
    // What the app really acts on: a trial or paid year that has run out is "expired" (blocked) without anybody flipping a switch.
    accountState: effectiveAccountState(u) ?? null, resellerStatus: rr?.status ?? null, loginStatus: u.status,
    hold: access.hold, preset: access.preset,
    trialEndsAt: u.trialEndsAt ?? rr?.trialEndsAt ?? null, paidUntil: u.paidUntil ?? rr?.expiresAt ?? null,
    sponsor, sponsorEmail, credits: hasBalanceRecord(ws) ? balanceOf(ws) : access.startingCredits,
    lastLoginAt: u.lastLoginAt, createdAt: u.createdAt,
    usageToday: Object.fromEntries(Object.entries(usage).map(([t, v]) => [t, v.day]).filter(([, n]) => (n as number) > 0)),
  };
}

export function listAccounts(): AccountRow[] {
  const rows = resellerRows();
  return getAuthDb().users.filter((u) => u.kind === "reseller" && u.resellerId).map((u) => rowFor(u, rows)).sort((a, b) => b.createdAt - a.createdAt);
}

export function getAccount(resellerId: string): AccountRow | null {
  const u = getAuthDb().users.find((x) => x.kind === "reseller" && x.resellerId === resellerId);
  return u ? rowFor(u, resellerRows()) : null;
}

export const userOfReseller = (resellerId: string): AuthUser | undefined => getAuthDb().users.find((u) => u.kind === "reseller" && u.resellerId === resellerId);

export interface Actor { id: string; email: string }
export type ActionResult = { ok: true; account: AccountRow } | { ok: false; status: number; error: string };
const refuse = (status: number, error: string): ActionResult => ({ ok: false, status, error });

function notify(u: AuthUser, subject: string, lines: string[], reason: string): Promise<boolean> {
  const extra = reason ? `<p>Reason: ${escapeHtml(reason)}</p>` : "";
  return sendAccountEmail(u.email, subject, `<p>Hi ${escapeHtml(u.name)},</p>${lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("")}${extra}`, `${lines.join(" ")}${reason ? ` Reason: ${reason}` : ""}`);
}

/**
 * Pause (tools locked, clients' public pages stay live) or Block (tools locked, public pages switched off). Both end sign-in at once
 * and revoke open sessions. The reseller status, the login state and the access record are changed together.
 */
export async function holdAccount(resellerId: string, kind: "paused" | "blocked", reason: string, actor: Actor, now = Date.now()): Promise<ActionResult> {
  if (resellerId === ROOT_RESELLER_ID) return refuse(400, "The Company's own workspace can't be paused or blocked.");
  const u = userOfReseller(resellerId);
  if (!u) return refuse(404, "That reseller has no login yet.");
  if (!reason.trim()) return refuse(400, "A reason is required.");
  const rec = resolveAccess(resellerId, u.accountState);
  const prevState = rec.hold ? rec.hold.prevAccountState : u.accountState ?? null;
  let prevStatus: string | null = rec.hold ? rec.hold.prevResellerStatus : null;
  mutateResellerRow(resellerId, (r) => {
    if (!rec.hold) { prevStatus = r.status ?? null; r.suspendedFrom = r.status === "suspended" ? r.suspendedFrom ?? null : r.status ?? null; }
    r.status = "suspended";
  });
  mutateAuthDb((db) => {
    const x = db.users.find((y) => y.id === u.id)!;
    x.status = "disabled";
    x.accountState = "suspended";
  });
  revokeUserSessions(u.id, now);
  updateRecord(resellerId, { hold: { kind, reason: reason.trim().slice(0, 300), at: now, by: actor.email, prevAccountState: prevState, prevResellerStatus: prevStatus } }, u.accountState, now);
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: kind === "blocked" ? "account.block" : "account.pause", targetType: "reseller", targetId: resellerId, reason, details: { email: u.email } });
  void notify(u, kind === "blocked" ? "Your Cluvex account has been blocked" : "Your Cluvex account has been paused",
    [kind === "blocked" ? "Your account was blocked. Sign-in and your tools are off, and your clients' pages show an unavailable notice." : "Your account was paused. Sign-in and your tools are off. Your clients' pages stay live.", "Contact support to have it restored."], reason);
  return { ok: true, account: getAccount(resellerId)! };
}

/** Release: sign-in allowed again, tools back to the saved switches and quotas, public pages back on. Credits are untouched. */
export async function releaseAccount(resellerId: string, reason: string, actor: Actor, now = Date.now()): Promise<ActionResult> {
  const u = userOfReseller(resellerId);
  if (!u) return refuse(404, "That reseller has no login yet.");
  const hold = resolveAccess(resellerId, u.accountState).hold;
  if (!hold) return refuse(409, "This account isn't paused or blocked.");
  mutateResellerRow(resellerId, (r) => {
    r.status = hold.prevResellerStatus && hold.prevResellerStatus !== "suspended" ? hold.prevResellerStatus : r.suspendedFrom ?? "active";
    r.suspendedFrom = null;
  });
  mutateAuthDb((db) => {
    const x = db.users.find((y) => y.id === u.id)!;
    x.status = "active";
    x.accountState = hold.prevAccountState && hold.prevAccountState !== "suspended" ? hold.prevAccountState : "trial";
  });
  updateRecord(resellerId, { hold: null }, u.accountState, now);
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "account.release", targetType: "reseller", targetId: resellerId, reason: reason || "Released", details: { email: u.email, was: hold.kind } });
  void notify(u, "Your Cluvex account is active again", ["Your account has been restored. Sign in with your email and the code we send you; your tools, settings and credits are as you left them."], reason);
  return { ok: true, account: getAccount(resellerId)! };
}

export function extendTrial(resellerId: string, days: number, reason: string, actor: Actor, now = Date.now()): ActionResult {
  const u = userOfReseller(resellerId);
  if (!u) return refuse(404, "That reseller has no login yet.");
  if (!Number.isFinite(days) || days < 1 || days > 365) return refuse(400, "Enter between 1 and 365 days.");
  const base = Math.max(now, u.trialEndsAt ?? now);
  const end = base + Math.floor(days) * DAY;
  mutateAuthDb((db) => { const x = db.users.find((y) => y.id === u.id)!; x.trialEndsAt = end; if (x.accountState === "expired" || (x.accountState === "paid" && (x.paidUntil ?? 0) <= now)) { x.accountState = "trial"; x.paidUntil = null; } });
  mutateResellerRow(resellerId, (r) => { r.status = "trial"; r.trialEndsAt = end; r.expiresAt = null; });
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "account.extend-trial", targetType: "reseller", targetId: resellerId, reason: reason || `Extended by ${days} days`, details: { days, until: end } });
  return { ok: true, account: getAccount(resellerId)! };
}

export function markPaid(resellerId: string, days: number, reason: string, actor: Actor, now = Date.now()): ActionResult {
  const u = userOfReseller(resellerId);
  if (!u) return refuse(404, "That reseller has no login yet.");
  if (!Number.isFinite(days) || days < 1 || days > 1500) return refuse(400, "Enter between 1 and 1500 days.");
  const until = now + Math.floor(days) * DAY;
  mutateAuthDb((db) => { const x = db.users.find((y) => y.id === u.id)!; x.accountState = "paid"; x.paidUntil = until; x.trialEndsAt = null; });
  mutateResellerRow(resellerId, (r) => { r.status = "active"; r.expiresAt = until; r.trialEndsAt = null; });
  updateRecord(resellerId, { preset: "active" }, "paid", now);
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "account.mark-paid", targetType: "reseller", targetId: resellerId, reason: reason || "Marked as paid", details: { days, until } });
  return { ok: true, account: getAccount(resellerId)! };
}

/** Ends every open session and turns off two-step, so the person signs in fresh with an emailed code. */
export function resetSignIn(resellerId: string, reason: string, actor: Actor, now = Date.now()): ActionResult {
  const u = userOfReseller(resellerId);
  if (!u) return refuse(404, "That reseller has no login yet.");
  mutateAuthDb((db) => { const x = db.users.find((y) => y.id === u.id)!; x.totp = null; x.recoveryHashes = []; x.codeFailedAttempts = 0; x.codeLockedUntil = null; });
  revokeUserSessions(u.id, now);
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "account.reset-signin", targetType: "reseller", targetId: resellerId, reason: reason || "Reset sign-in" });
  return { ok: true, account: getAccount(resellerId)! };
}

export async function resendInvite(resellerId: string, actor: Actor): Promise<ActionResult & { emailed?: boolean }> {
  const u = userOfReseller(resellerId);
  if (!u) return refuse(404, "That reseller has no login yet.");
  const base = (process.env.APP_BASE_URL || "").replace(/\/+$/, "");
  const link = `${base}/reseller/login`;
  const emailed = await sendAccountEmail(u.email, "Sign in to your Cluvex reseller dashboard", `<p>Hi ${escapeHtml(u.name)},</p><p>Sign in at <a href="${link}">${link}</a> with this email and the 6-digit code we send you.</p>`, `Sign in at ${link} with this email and the 6-digit code we send you.`);
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "account.resend-invite", targetType: "reseller", targetId: resellerId, reason: emailed ? "Invite sent" : "Invite failed to send" });
  return { ok: true, account: getAccount(resellerId)!, emailed };
}
