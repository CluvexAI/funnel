// Social Media AI: small helpers the routes share.
import { done, failure } from "@/lib/auth/http";
import type { Metered } from "@/lib/credits/meter";
import { getBrand } from "@/lib/social/store";
import type { Result } from "./store";

/** A 404 for a brand that is not in the caller's workspace (the same answer as for one that does not exist). */
export const unknownBrandAi = (id: string): Response | null => (getBrand(id) ? null : failure({ error: "Brand not found.", code: "not_found", status: 404 }));

/** A store result as a response: { ok: true, [key]: value } or the error with its status. */
export function reply<T>(r: Result<T>, key: string): Response {
  if (r.ok) return done(key === "ok" ? { ok: true } : { ok: true, [key]: r.value });
  return failure({ error: r.error, code: r.status === 404 ? "not_found" : r.status === 409 ? "conflict" : "invalid", status: r.status });
}

/** A metered call whose work answers with a result: the credits or quota refusal, or the work's own answer. */
export function replyMetered<T>(m: Metered<Result<T>>, key: string): Response {
  if (!m.ok) return failure({ error: m.error, code: m.code, status: m.status });
  return reply(m.value, key);
}
