// The signed note Cluvex sends with every call to the coding runner. It says which workspace, user and project the call is
// for and what the run may use; the runner takes the project folder from it alone and ignores any path in the request.
// The format is the runner's (ruflo/src/coding-agent/tenant.js): base64url(JSON claims) + "." + base64url(HMAC-SHA256).
// __tests__/assertion.test.ts holds a value made by the runner's own signer, so the two stay in step.

import { createHmac } from "node:crypto";

export interface TenantLimits { maxTurns?: number; runSeconds?: number; diskMb?: number; files?: number; budgetUsd?: number; web?: boolean; /** Commands in the runner's sandbox (the runner also needs one), and how long one command may run. */ exec?: boolean; execSeconds?: number }
export interface TenantClaims { ws: string; userId: string; projectId: string; mode?: "plan" | "edit"; limits?: TenantLimits; exp?: number }

/** An assertion is for one request: the runner refuses one that lives longer than 15 minutes. */
export const ASSERTION_TTL_MS = 5 * 60_000;

/** The agency has no workspace id (null); the runner needs a safe name for its folder. */
export const AGENCY_TENANT = "agency";

/** Turn any id into one the runner accepts: letters, digits, "_" and "-", at most 64. */
export const tenantId = (value: string | null | undefined, fallback = "none"): string => {
  const clean = String(value ?? "").replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64);
  return clean || fallback;
};

export function signTenant(claims: TenantClaims, secret: string, now = Date.now()): string {
  if (typeof secret !== "string" || secret.length < 32) throw new Error("the runner secret must be at least 32 characters");
  const body = Buffer.from(JSON.stringify({ ...claims, exp: claims.exp ?? now + ASSERTION_TTL_MS })).toString("base64url");
  return `${body}.${createHmac("sha256", secret).update(body).digest().toString("base64url")}`;
}
