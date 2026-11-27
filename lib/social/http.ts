// Social Media app: small helpers the routes share.
import { done, failure } from "@/lib/auth/http";
import { getBrand, type Result } from "./store";
import { POST_STATUSES, POST_TYPES, isPlatform, effectiveStatus, validityDays, type PostFilters, type PostStatus, type PostType, type SocialAccount } from "./shared";

/** A 404 for a brand that is not in the caller's workspace (the same answer as for one that does not exist). */
export const unknownBrand = (id: string): Response | null => (getBrand(id) ? null : failure({ error: "Brand not found.", code: "not_found", status: 404 }));

export function respond<T>(r: Result<T>, key: string): Response {
  if (r.ok) return done({ ok: true, [key]: r.value });
  return failure({ error: r.error, code: r.status === 404 ? "not_found" : r.status === 409 ? "conflict" : "invalid", status: r.status });
}

/** An account as the browser sees it: the days left on its connection and its real status. */
export const publicAccount = (a: SocialAccount, now = Date.now()) => ({
  id: a.id, brandId: a.brandId, platform: a.platform, name: a.name, handle: a.handle, type: a.type, mode: a.mode, connectedAt: a.connectedAt, expiresAt: a.expiresAt, syncPosts: a.syncPosts,
  healthReason: a.healthReason ?? "", status: effectiveStatus(a, now), validityDays: validityDays(a, now),
});

const csv = (v: string | null): string[] => (v ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 50);
const time = (v: string | null): number | undefined => {
  if (!v) return undefined;
  const t = /^\d+$/.test(v) ? Number(v) : Date.parse(v);
  return Number.isFinite(t) ? t : undefined;
};

/** The planner's filters from a query string. Unknown values are dropped, never trusted. */
export function filtersFromQuery(sp: URLSearchParams): { filters: PostFilters; page: { page: number; pageSize: number } } {
  return {
    filters: {
      from: time(sp.get("from")), to: time(sp.get("to")),
      status: csv(sp.get("status")).filter((s): s is PostStatus => (POST_STATUSES as readonly string[]).includes(s)),
      type: csv(sp.get("type")).filter((s): s is PostType => (POST_TYPES as readonly string[]).includes(s)),
      platform: csv(sp.get("platform")).filter(isPlatform),
      accountIds: csv(sp.get("accounts")),
      q: (sp.get("q") ?? "").slice(0, 200),
    },
    page: { page: Number(sp.get("page")) || 1, pageSize: Number(sp.get("pageSize")) || 10 },
  };
}
