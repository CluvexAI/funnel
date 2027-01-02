// Which workspace a lead from a published website belongs to, worked out from the address the form was sent from: the site's own domain, or
// /site/<name> on the platform address.

import { ensureHostIndex } from "@/lib/link-in-bio/domain";
import { lookupHost } from "@/lib/link-in-bio/hosts";
import { findPublished } from "./serve";

/** Null when the address is not a published website, so the caller falls back to its usual lookup. */
export function websiteLeadOwner(pageUrl: unknown): { ws: string | null } | null {
  if (typeof pageUrl !== "string" || !pageUrl) return null;
  let url: URL;
  try { url = new URL(pageUrl); } catch { return null; }
  ensureHostIndex();
  const domain = lookupHost(url.host);
  if (domain?.kind === "site") return { ws: domain.ws || null };
  const slug = /^\/site\/([^/]+)/.exec(url.pathname)?.[1];
  const hit = slug ? findPublished(slug) : null;
  return hit ? { ws: hit.ws } : null;
}
