import { connection } from "next/server";
import { done } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { getSite, listSites } from "@/lib/websites/store";

// The reseller's Website Builder sites and their pages, for "Apply to my website" in the Page Optimizer. Nothing here is scanned or changed.
export const GET = ownerRoute(async () => {
  await connection();
  const sites = listSites().map((s) => {
    const full = getSite(s.id);
    return { id: s.id, name: s.name, slug: s.slug, status: s.status, host: s.domainLive && s.domain ? s.domain.hostname : "", pages: (full?.doc.pages ?? []).map((p) => ({ id: p.id, name: p.name, slug: p.slug, start: p.id === full?.doc.startPageId })) };
  });
  return done({ sites });
}, ["admin", "reseller"]);
