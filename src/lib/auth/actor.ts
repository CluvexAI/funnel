// Who is acting? Reads the signed-in account from the session cookie for server code that has no `request`
// in hand (route handlers and server libraries). Never trusts anything sent by the browser except the signed cookie.
//
// Before the first admin exists (development only) the console is open and acts as the legacy "u_admin" /
// "agency_demo" identities, so a fresh install still works. In production there is no such fallback.

import { cookies } from "next/headers";
import { EMAIL_VERIFICATION_REQUIRED_MESSAGE, needsEmailVerification } from "./policy";
import { resolveSession, SESSION_COOKIE } from "./session";
import { authActive, getAuthDb, type UserKind } from "./store";

export const LEGACY_USER_ID = "u_admin";
export const LEGACY_AGENCY_ID = "agency_demo";

export interface Actor {
  userId: string;
  /** The agency whose portals/credits this actor works on: admins use the platform's own agency; resellers their own. */
  agencyId: string;
  kind: UserKind;
  /** true only for the pre-sign-in development fallback. */
  legacyOpen: boolean;
}

export class AuthRequiredError extends Error {
  readonly status = 401;
  constructor(message = "Sign in required.") {
    super(message);
    this.name = "AuthRequiredError";
  }
}

export function legacyOpenAllowed(): boolean {
  return !authActive() && process.env.NODE_ENV !== "production";
}

export async function currentActor(): Promise<Actor> {
  if (legacyOpenAllowed()) return { userId: LEGACY_USER_ID, agencyId: LEGACY_AGENCY_ID, kind: "admin", legacyOpen: true };
  const jar = await cookies();
  const r = resolveSession(jar.get(SESSION_COOKIE)?.value, getAuthDb());
  if (!r) throw new AuthRequiredError();
  const { user } = r;
  if (user.mustChangePassword) throw new AuthRequiredError("Choose a new password first.");
  if (needsEmailVerification(user)) throw new AuthRequiredError(EMAIL_VERIFICATION_REQUIRED_MESSAGE);
  if (user.kind === "client") throw new AuthRequiredError("Client accounts can't use the agency console.");
  if (user.kind === "reseller" && !user.resellerId) throw new AuthRequiredError("This account isn't linked to a reseller.");
  return {
    userId: user.id,
    agencyId: user.kind === "reseller" ? user.resellerId! : LEGACY_AGENCY_ID,
    kind: user.kind,
    legacyOpen: false,
  };
}

/** The oldest active admin. The pre-auth "u_admin" connections (Facebook/Google) are handed to this person. */
export function isPrimaryAdmin(userId: string): boolean {
  const admins = getAuthDb().users.filter((u) => u.kind === "admin" && u.status === "active").sort((a, b) => a.createdAt - b.createdAt);
  return admins[0]?.id === userId;
}
