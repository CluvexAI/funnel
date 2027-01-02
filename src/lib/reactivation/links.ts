// Signed addresses for the public routes: tracked links and the SMS webhook.

import { createHmac, timingSafeEqual } from "node:crypto";
import { originOf } from "@/lib/outreach/tokens";
import { sessionSecret } from "@/lib/security/secrets";
import { mutate } from "./store";
import { LIMITS } from "./types";

const sig = (kind: string, value: string) => createHmac("sha256", sessionSecret(["SESSION_SECRET", "TOKEN_ENC_KEY"])).update(`reactivation:${kind}:${value}`).digest("base64url").slice(0, 16);
const same = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

function read(kind: string, token: string): string | null {
  const i = token.lastIndexOf(".");
  if (i < 1) return null;
  const value = token.slice(0, i);
  return same(token.slice(i + 1), sig(kind, value)) ? value : null;
}

export const linkToken = (enrollmentId: string, n: number): string => `${enrollmentId}.${n}.${sig("l", `${enrollmentId}.${n}`)}`;
export function readLinkToken(token: string): { enrollmentId: string; link: number } | null {
  const value = read("l", token);
  const m = value ? /^(.+)\.(\d+)$/.exec(value) : null;
  return m ? { enrollmentId: m[1], link: Number(m[2]) } : null;
}

const AGENCY = "agency";
export const webhookToken = (ws: string | null): string => `${ws ?? AGENCY}.${sig("w", ws ?? AGENCY)}`;
/** The workspace a webhook address belongs to (null is the agency), or undefined for a token we did not make. */
export function readWebhookToken(token: string): string | null | undefined {
  const value = read("w", token);
  return value === null ? undefined : value === AGENCY ? null : value;
}
export const smsWebhookUrl = (ws: string | null): string => `${originOf()}/api/webhooks/twilio/${encodeURIComponent(webhookToken(ws))}`;

/** Replaces each web address in a message with a tracked one, remembering where it leads. */
export function trackLinks(enrollmentId: string, body: string): string {
  return mutate((db) => {
    const e = db.enrollments.find((x) => x.id === enrollmentId);
    if (!e) return body; // a test send: nothing to track
    const links = (e.links ??= []);
    return body.replace(/https?:\/\/[^\s<>"]+/g, (raw) => {
      const url = raw.replace(/[.,!?;:)\]]+$/, ""); // punctuation after an address is not part of it
      let n = links.indexOf(url);
      if (n < 0) { if (links.length >= LIMITS.links) return raw; n = links.push(url) - 1; }
      return `${originOf()}/api/rl/${linkToken(enrollmentId, n)}${raw.slice(url.length)}`;
    });
  });
}
