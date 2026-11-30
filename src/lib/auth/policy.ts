// Account policy in one place.
//
// Admins must use two-step sign-in. They can still sign in without it, but only to reach the Account page and set
// it up; every other page and API refuses them until it is on. Set AUTH_REQUIRE_ADMIN_2FA=false to switch the rule
// off (for example while recovering a locked-out sole admin).

import { emailConfigured } from "./mail";
import type { AuthUser } from "./store";

export const adminTwoStepRequired = (): boolean => process.env.AUTH_REQUIRE_ADMIN_2FA?.trim().toLowerCase() !== "false";

/** true while this account must enrol in two-step sign-in before doing anything else. */
export const needsTwoStepSetup = (u: Pick<AuthUser, "kind" | "totp">): boolean =>
  u.kind === "admin" && adminTwoStepRequired() && !u.totp?.enabled;

export const TWO_STEP_REQUIRED_MESSAGE = "Turn on two-step sign-in first (Account page). Admins must use it.";

// Email verification: reseller and client accounts must prove they own their email address before using anything but the
// Account page. Admins are exempt (they are created at setup by someone with server access). It only applies when email
// can actually be sent (SMTP or InsForge), otherwise nobody could ever verify. Set AUTH_REQUIRE_EMAIL_VERIFICATION=false
// to switch it off.
export const emailVerificationRequired = (): boolean =>
  process.env.AUTH_REQUIRE_EMAIL_VERIFICATION?.trim().toLowerCase() !== "false" && emailConfigured();

/** true while this account must verify its email before doing anything else. `undefined` (older accounts) counts as verified. */
export const needsEmailVerification = (u: Pick<AuthUser, "kind" | "emailVerifiedAt">): boolean =>
  u.kind !== "admin" && u.emailVerifiedAt === null && emailVerificationRequired();

/** Who may sign in with an emailed one-time code: active reseller accounts that aren't suspended. Admins never (they keep password + authenticator). */
export const canSignInWithCode = (u: Pick<AuthUser, "kind" | "status" | "accountState">): boolean =>
  u.kind === "reseller" && u.status === "active" && u.accountState !== "suspended";

export const EMAIL_VERIFICATION_REQUIRED_MESSAGE = "Verify your email address first (Account page).";
