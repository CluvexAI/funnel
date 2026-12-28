// What the business owner sees when they open the link: the public shape of a finished video sales letter, and the counts of what they did.
// The link is the audit's own public name (`/audit/<slug>/video`), so it needs no new name and is as private as the report link itself.
// Nothing about the sender's workspace, the owner's email or phone, or the script's internals is returned.

import { getAuditBySlug } from "@/lib/ai-audit/store";
import { getProject, listProjects, patchProject, emptyWatch, type VslProject } from "./store";
import { optOut } from "./optout";

export interface PublicVideo {
  business: string;
  videoUrl: string;
  captionsUrl: string;
  presenter: string;
  durationSec: number;
  cta: { text: string; url: string };
  reportUrl: string;
  from: string;
}

/** The newest project of this audit whose video is finished. */
export function projectOfSlug(slug: string): VslProject | undefined {
  const a = getAuditBySlug(slug);
  if (!a || a.status !== "ready") return undefined;
  return listProjects().filter((p) => p.auditId === a.id && p.video?.status === "done" && !!p.video.url).sort((x, y) => (y.video?.finishedAt ?? 0) - (x.video?.finishedAt ?? 0))[0];
}

/** Only an https or relative link may be shown as the button; anything else is dropped. */
const safeUrl = (u: string): string => (/^https:\/\//i.test(u) || /^\/(?!\/)/.test(u) ? u : "");

export function publicVideo(slug: string): PublicVideo | null {
  const p = projectOfSlug(slug);
  const a = getAuditBySlug(slug);
  if (!p?.video?.url || !p.script || !a) return null;
  return {
    business: a.business.name,
    videoUrl: p.video.url,
    captionsUrl: p.video.srtUrl ?? "",
    presenter: p.video.presenterName,
    durationSec: Math.round(p.video.durationSec ?? 0),
    cta: { text: p.script.cta.text || "Get started", url: safeUrl(p.script.cta.url) },
    reportUrl: `/audit/${encodeURIComponent(slug)}`,
    from: a.contact?.company || a.preparedBy || "",
  };
}

export const WATCH_EVENTS = ["view", "play", "p25", "p50", "p75", "end", "cta"] as const;
export type WatchEvent = (typeof WATCH_EVENTS)[number];
export const isWatchEvent = (v: unknown): v is WatchEvent => typeof v === "string" && (WATCH_EVENTS as readonly string[]).includes(v);

const FIELD: Record<WatchEvent, "views" | "plays" | "reached25" | "reached50" | "reached75" | "finished" | "ctaClicks"> = {
  view: "views", play: "plays", p25: "reached25", p50: "reached50", p75: "reached75", end: "finished", cta: "ctaClicks",
};

/** Counts one thing the person did. Returns false when there is no such video. */
export function recordEvent(slug: string, event: WatchEvent, now = Date.now()): boolean {
  const p = projectOfSlug(slug);
  if (!p) return false;
  const w = { ...emptyWatch(), ...(getProject(p.id)?.watch ?? {}) };
  w[FIELD[event]] += 1;
  w.firstAt = w.firstAt ?? now;
  w.lastAt = now;
  patchProject(p.id, { watch: w });
  return true;
}

/** "Don't send me more": remembers the person so nothing else is sent to them, and cancels the reminder. */
export function stopMessages(slug: string, now = Date.now()): boolean {
  const p = projectOfSlug(slug);
  if (!p) return false;
  const d = p.delivery;
  if (d) {
    optOut({ email: d.email, phone: d.phone });
    patchProject(p.id, { delivery: { ...d, optedOutAt: now } });
  }
  return true;
}

// A simple per-address limit for the public routes, kept in memory: enough to stop a script hammering the counters.
const hits = new Map<string, number[]>();
export function allowed(key: string, max: number, windowMs = 60_000, now = Date.now()): boolean {
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) { hits.set(key, list); return false; }
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
    // Still too many (someone is sending a new made-up address each time): forget the oldest, so memory stays bounded.
    while (hits.size > 5000) { const first = hits.keys().next().value; if (first === undefined) break; hits.delete(first); }
  }
  return true;
}
/** A limit per video as well as per address: the address header can be made up by a caller, the slug cannot. */
export const allowedForVideo = (slug: string, kind: string, max: number, now = Date.now()): boolean => allowed(`slug:${kind}:${slug.slice(0, 120)}`, max, 60_000, now);
export const clientKey = (headers: Headers): string => (headers.get("x-forwarded-for") ?? "").split(",")[0].trim().slice(0, 64) || "unknown";
