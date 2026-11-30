// Signed links for the public routes (unsubscribe, open pixel, click redirect). The token carries only the enrollment id, so the
// route can find the right workspace; the click URL is looked up on the server, never taken from the link, so it can't be used
// as an open redirect.
import { createHmac, timingSafeEqual } from "node:crypto";
import { sessionSecret } from "@/lib/security/secrets";

const secret = () => sessionSecret(["SESSION_SECRET", "TOKEN_ENC_KEY"]);
const sig = (kind: string, id: string) => createHmac("sha256", secret()).update(`outreach:${kind}:${id}`).digest("base64url").slice(0, 24);

export const makeToken = (kind: "u" | "o" | "c", enrollmentId: string): string => `${enrollmentId}.${sig(kind, enrollmentId)}`;

export function readToken(kind: "u" | "o" | "c", token: string): string | null {
  const i = token.lastIndexOf(".");
  if (i < 1) return null;
  const id = token.slice(0, i), given = token.slice(i + 1), want = sig(kind, id);
  const a = Buffer.from(given), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b) ? id : null;
}

export const originOf = (): string => (process.env.APP_ORIGIN || process.env.NEXT_PUBLIC_APP_ORIGIN || "http://localhost:3000").replace(/\/$/, "");
export const trackingLink = (kind: "u" | "o" | "c", enrollmentId: string): string => `${originOf()}/api/outreach/${kind}/${encodeURIComponent(makeToken(kind, enrollmentId))}`;
