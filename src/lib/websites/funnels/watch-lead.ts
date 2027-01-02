// Which lead a browser's video watching belongs to: the one whose form it sent, or the one whose personal link it opened.

import { createHash, randomBytes } from "node:crypto";
import { readCrm, readInbox } from "@/lib/crm/store";
import { currentWorkspace, runInWorkspace } from "@/lib/workspace-context";
import { getFunnel } from "./store";
import { VISITOR_ID_RE } from "./watch-page";
import { linkVisitor } from "./watch-store";

/**
 * Returns the visitor id to remember in a cookie when this browser has none yet and the funnel tracks video: someone who sends the form
 * before watching anything must still be recognised when they watch afterwards. Never throws and never waits: the lead comes first.
 */
export function linkLeadToViewer(ws: string | null, eventId: string, cookie: string | undefined, funnelId: unknown): string | null {
  try {
    return runInWorkspace(ws, () => {
      const known = cookie && VISITOR_ID_RE.test(cookie) ? cookie : null;
      const fresh = !known && typeof funnelId === "string" && getFunnel(funnelId)?.trackVideo ? randomBytes(16).toString("base64url") : null;
      const visitorId = known ?? fresh;
      if (visitorId) void linkVisitor(visitorId, eventId).catch((e) => console.error("[watch] could not link a lead:", e instanceof Error ? e.message : e));
      return fresh;
    });
  } catch (e) {
    console.error("[watch] could not link a lead:", e instanceof Error ? e.message : e);
    return null;
  }
}

type Tagged = { sourceMeta?: { eventId?: unknown } | null };

/** True when this tag is a lead of the current workspace. A binned or deleted lead's link no longer counts. */
export function isLeadTag(tag: string): boolean {
  const ws = currentWorkspace();
  const filed = (readCrm(ws).doc as { leads?: Tagged[] } | null)?.leads ?? [];
  return filed.some((l) => l.sourceMeta?.eventId === tag) || readInbox(ws).some((i) => (i.input as Tagged).sourceMeta?.eventId === tag);
}

/**
 * The id watching from a personal link is stored under: this browser and this lead only. So one browser that opens several leads' links
 * (yours, when testing) never mixes their watching, and what it watched before is not handed to the lead.
 */
export const taggedVisitorId = (browserId: string, tag: string): string => createHash("sha256").update(`${browserId}|${tag}`).digest("base64url").slice(0, 22);
