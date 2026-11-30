// Approving a signup application gives the applicant a login and tells them by email.
//
// - New email: a passwordless reseller account in the trial state (they sign in with an emailed code).
// - Email that already has a reseller or client account: nothing is duplicated; a reseller account is linked to the
//   reseller record, a client account is left alone (a person can't hold two logins with one email).
// - Admin email: never converted (admins sign in with password + authenticator).
// - Approving again is safe (one account) and re-sends the welcome email, so it doubles as "resend invite".

import { appBaseUrl, escapeHtml, sendAccountEmail } from "@/lib/auth/mail";
import { provisionResellerAccount } from "@/lib/auth/service";
import { findUserByEmail, getAuthDb, mutateAuthDb, normalizeEmail } from "@/lib/auth/store";
import type { Application } from "@/lib/signups/store";

export type ProvisionOutcome =
  | { ok: true; created: boolean; emailed: boolean }
  | { ok: false; reason: "admin_email" | "client_email" | "invalid" };

export async function provisionApprovedApplicant(
  app: Pick<Application, "name" | "email">,
  resellerId: string,
  opts: { trialEndsAt?: number | null; sponsorId?: string | null } = {},
  now = Date.now(),
): Promise<ProvisionOutcome> {
  const email = normalizeEmail(app.email);
  const existing = findUserByEmail(getAuthDb(), email);
  let created = false;
  if (existing) {
    if (existing.kind === "admin") return { ok: false, reason: "admin_email" };
    if (existing.kind === "client") return { ok: false, reason: "client_email" };
    mutateAuthDb((db) => {
      const u = db.users.find((x) => x.id === existing.id)!;
      if (!u.resellerId) u.resellerId = resellerId;
      u.inProgram = true;
    });
  } else {
    const u = provisionResellerAccount({
      email, name: app.name, resellerId, accountState: "trial", trialEndsAt: opts.trialEndsAt ?? null, sponsorId: opts.sponsorId ?? null,
    }, now);
    if (!u) return { ok: false, reason: "invalid" };
    created = true;
  }
  const base = appBaseUrl();
  const link = `${base ?? ""}/reseller/login`;
  const emailed = await sendAccountEmail(
    email,
    "Your Cluvex reseller account is ready",
    `<p>Hi ${escapeHtml(app.name)},</p><p>Your application was approved and your 15-day trial has started.</p>` +
      `<p>To sign in, open the link below, enter this email address, and type the 6-digit code we send you. There is no password.</p>` +
      `<p><a href="${link}">Sign in to your reseller dashboard</a></p>`,
    `Your reseller account is ready. Sign in at ${link} with this email and the 6-digit code we send you.`,
  );
  return { ok: true, created, emailed };
}
