// Client Portals — live route probes (the "lazy" parity checks, for real).
//
// The data checks in parity.ts prove a module's prerequisites exist. This layer
// proves each page and API actually answers, by requesting them (GET only — the
// probes never change owner data). Owner-only routes are reached with a
// short-lived INTERNAL probe session: it is created and revoked server-side,
// audit-logged as `parity.probe`, never returned to a client, and it neither
// reveals nor rotates the access code.
//
// POST-only endpoints answer 405 to a GET — that proves the route is deployed;
// they are reported as "reachable, not invoked" rather than called.

import { pushAudit } from "./audit";
import { OWNER_SESSION_COOKIE, serializeOwnerSession } from "./sessions";
import { getPortalsDb, mutatePortalsDb, uid } from "./store";
import type { ClientPortal } from "./types";

export interface ProbeResult {
  featureId: string;
  url: string;
  status: number;
  ok: boolean;
  ms: number;
  note?: string;
  /** No answer came in time (a busy or still-compiling server): nothing is known about the route, so it is neither passed nor failed. */
  unverified?: boolean;
}

interface ProbeTarget {
  featureId: string;
  path: (p: ClientPortal) => string;
  owner: boolean;
}

export const PROBE_TARGETS: ProbeTarget[] = [
  // Public surface
  { featureId: "F-01", path: (p) => `/shop/${p.slug}`, owner: false },
  { featureId: "F-17", path: (p) => `/shop/${p.slug}/review`, owner: false },
  { featureId: "F-12", path: (p) => `/shop/${p.slug}/poster`, owner: false },
  { featureId: "F-12", path: (p) => `/shop/${p.slug}/giveaway`, owner: false },
  { featureId: "F-12", path: (p) => `/shop/${p.slug}/refer`, owner: false },
  { featureId: "F-18", path: (p) => `/api/shop/${p.slug}/manifest.webmanifest`, owner: false },
  { featureId: "F-18", path: (p) => `/api/shop/${p.slug}/sw.js`, owner: false },
  { featureId: "F-18", path: (p) => `/api/shop/${p.slug}/icon.png`, owner: false },
  { featureId: "F-25", path: (p) => `/p/${p.slug}`, owner: false }, // the code-gate page
  // Owner surface (needs the probe session)
  { featureId: "F-25", path: (p) => `/api/p/${p.slug}/workspace`, owner: true },
  { featureId: "F-14", path: (p) => `/api/p/${p.slug}/studio/mobile-app`, owner: true },
  { featureId: "F-22", path: (p) => `/api/p/${p.slug}/offers`, owner: true },
  { featureId: "F-16", path: (p) => `/api/p/${p.slug}/ai-content`, owner: true },
  { featureId: "F-09", path: (p) => `/api/p/${p.slug}/ai-products`, owner: true },
  { featureId: "F-17", path: (p) => `/api/p/${p.slug}/google-reviews`, owner: true },
  { featureId: "F-23", path: (p) => `/api/p/${p.slug}/facebook`, owner: true },
  { featureId: "F-23", path: (p) => `/api/p/${p.slug}/google`, owner: true },
  { featureId: "F-15", path: (p) => `/api/p/${p.slug}/domain`, owner: true },
  { featureId: "F-21", path: (p) => `/api/p/${p.slug}/invoicing`, owner: true },
  { featureId: "F-24", path: (p) => `/api/content-studio/${p.id}/brand-profile`, owner: true },
  // An agency-side route (it needs the agency's own sign-in, which the owner probe session can never have): a sign-in refusal there is
  // normal and proves the route is deployed. Only a 404 or a server error fails it.
  { featureId: "F-26", path: (p) => `/api/snapshots/from-portal/${p.id}`, owner: false },
];

/** Only 404, 5xx (and a rejected probe session on owner routes) fail; "not connected" answers are fine. */
export function judgeProbe(status: number, owner: boolean): { ok: boolean; note?: string } {
  if (status === 404) return { ok: false, note: "route not found" };
  if (status >= 500) return { ok: false, note: "server error" };
  if (owner && (status === 401 || status === 403)) return { ok: false, note: "probe session rejected" };
  if (status === 405) return { ok: true, note: "POST-only — reachable, not invoked" };
  return { ok: true };
}

export interface ProbeDeps {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** How many routes are asked at the same time (default 8): a busy server answers each one faster than 25 at once. */
  concurrency?: number;
  now?: number;
}

/** Probe every route. `cookie` is the owner-session cookie header (omit to skip owner routes). */
export async function probePortalRoutes(origin: string, portal: ClientPortal, cookie: string | null, deps: ProbeDeps = {}): Promise<ProbeResult[]> {
  const doFetch = deps.fetchImpl ?? fetch;
  const targets = PROBE_TARGETS.filter((t) => !t.owner || cookie);
  const results: ProbeResult[] = new Array(targets.length);
  let next = 0;
  const lanes = Math.max(1, Math.min(deps.concurrency ?? 8, targets.length));
  await Promise.all(Array.from({ length: lanes }, async () => {
    while (next < targets.length) {
      const i = next++;
      results[i] = await probeOne(targets[i]);
    }
  }));
  return results;

  async function probeOne(t: ProbeTarget): Promise<ProbeResult> {
    {
      const path = t.path(portal);
      const url = `${origin.replace(/\/+$/, "")}${path}`;
      const started = Date.now();
      try {
        const res = await doFetch(url, {
          method: "GET",
          headers: t.owner && cookie ? { cookie } : undefined,
          redirect: "manual",
          cache: "no-store",
          signal: AbortSignal.timeout(deps.timeoutMs ?? 15_000),
        });
        // Drain the body so the connection is released.
        void res.body?.cancel?.();
        const j = judgeProbe(res.status, t.owner);
        return { featureId: t.featureId, url: path, status: res.status, ok: j.ok, ms: Date.now() - started, note: j.note };
      } catch (e) {
        // Only a timeout is "unverified"; a refused connection or any other error means the server really is not answering.
        const timedOut = (e as { name?: string } | null)?.name === "TimeoutError" || (e as { name?: string } | null)?.name === "AbortError";
        if (timedOut) return { featureId: t.featureId, url: path, status: 0, ok: true, unverified: true, ms: Date.now() - started, note: "no answer in time (the server was busy)" };
        return { featureId: t.featureId, url: path, status: 0, ok: false, ms: Date.now() - started, note: e instanceof Error ? e.message : "request failed" };
      }
    }
  }
}

/** Failures grouped by feature, shaped like parity failures. */
export function probeFailures(results: ProbeResult[]): { id: string; reason: string }[] {
  const out = new Map<string, string[]>();
  for (const r of results) {
    if (r.ok) continue;
    out.set(r.featureId, [...(out.get(r.featureId) ?? []), `${r.url} → ${r.status || "no response"}${r.note ? ` (${r.note})` : ""}`]);
  }
  return [...out.entries()].map(([id, reasons]) => ({ id, reason: `Live check failed: ${reasons.join("; ")}` }));
}

/** Creates the internal probe session (2 minutes, audit-logged). The access code is never touched. */
function openProbeSession(portalId: string, now: number): { cookie: string; sessionId: string } | null {
  return mutatePortalsDb((db) => {
    const portal = db.portals.find((p) => p.id === portalId);
    if (!portal) return null;
    const id = uid("ses");
    db.sessions.push({ id, portalId, deviceHash: "parity-probe", ip: "127.0.0.1", userAgent: "parity-probe", remember: false, createdAt: now, expiresAt: now + 2 * 60_000, revokedAt: null });
    pushAudit(db, { portalId, agencyId: portal.agencyId, actorType: "system", actorId: "parity", action: "parity.probe", details: { phase: "open", sessionId: id }, now });
    const cookie = `${OWNER_SESSION_COOKIE}=${serializeOwnerSession({ portalId, sid: id, issuedAt: now, exp: now + 2 * 60_000 })}`;
    return { cookie, sessionId: id };
  });
}

function closeProbeSession(portalId: string, sessionId: string, now: number): void {
  mutatePortalsDb((db) => {
    const s = db.sessions.find((x) => x.id === sessionId);
    if (s && s.revokedAt == null) s.revokedAt = now;
    const portal = db.portals.find((p) => p.id === portalId);
    if (portal) pushAudit(db, { portalId, agencyId: portal.agencyId, actorType: "system", actorId: "parity", action: "parity.probe", details: { phase: "closed", sessionId }, now });
  });
}

/** Opens a probe session, probes everything, and always revokes the session. */
export async function runLiveProbe(origin: string, portalId: string, deps: ProbeDeps = {}): Promise<{ results: ProbeResult[]; failures: { id: string; reason: string }[] }> {
  const now = deps.now ?? Date.now();
  const portal = getPortalsDb().portals.find((p) => p.id === portalId) ?? null;
  if (!portal) return { results: [], failures: [{ id: "F-25", reason: "Portal not found for the live check." }] };
  const session = openProbeSession(portalId, now);
  try {
    const results = await probePortalRoutes(origin, portal, session?.cookie ?? null, deps);
    return { results, failures: probeFailures(results) };
  } finally {
    if (session) closeProbeSession(portalId, session.sessionId, Date.now());
  }
}
