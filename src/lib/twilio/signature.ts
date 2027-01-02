// Twilio's request signature: HMAC-SHA1, keyed with the auth token, over the address followed by each field name and value in
// name order. https://www.twilio.com/docs/usage/security#validating-requests

import { createHmac, timingSafeEqual } from "node:crypto";

export const signRequest = (authToken: string, url: string, params: Record<string, string>): string =>
  createHmac("sha1", authToken).update(Object.keys(params).sort().reduce((s, k) => s + k + params[k], url), "utf8").digest("base64");

export function validSignature(authToken: string, url: string, params: Record<string, string>, given: string | null): boolean {
  if (!given) return false;
  const a = Buffer.from(given), b = Buffer.from(signRequest(authToken, url, params));
  return a.length === b.length && timingSafeEqual(a, b);
}
