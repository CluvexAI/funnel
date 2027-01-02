"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { BuilderContent, type EditorSite } from "@/components/builder/editor-shell";
import { migrateDoc, type FunnelDoc } from "@/components/builder/model";
import type { BioDomain } from "@/lib/link-in-bio/shared";

interface Loaded { id: string; name: string; slug: string; rev: number; doc: FunnelDoc; liveUrl: string | null; domain: BioDomain | null }
interface SiteReply { id: string; name: string; slug: string; rev: number; doc?: unknown; status: "draft" | "published"; domain?: BioDomain | null; domainLive?: boolean }

/** Where the site is live: its own domain when that is serving, else the platform address, else nowhere yet. */
export const liveUrlOf = (s: Pick<SiteReply, "slug" | "status" | "domain" | "domainLive">, origin: string): string | null =>
  s.domainLive && s.domain ? `https://${s.domain.hostname}` : s.status === "published" ? `${origin}/site/${s.slug}` : null;

/** The website editor (AI Design Agent and sections), opened on a website: it loads the site, autosaves to it (revision-checked) and publishes it. */
export function WebsiteEditor({ id, pageId, funnelId }: { id: string; pageId?: string; funnelId?: string }) {
  const [site, setSite] = useState<Loaded | null | undefined>(undefined);
  const [error, setError] = useState("");
  const rev = useRef(0);
  // Saves run one at a time, in order. An autosave and a Publish click at the same moment used to send two saves on the same revision, and the
  // second was refused as "changed somewhere else".
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    let off = false;
    fetch(`/api/websites/${encodeURIComponent(id)}`, { cache: "no-store" })
      .then(async (r) => ({ ok: r.ok, j: (await r.json().catch(() => ({}))) as { site?: SiteReply; error?: string } }))
      .then(({ ok, j }) => {
        if (off) return;
        const doc = ok && j.site ? migrateDoc(j.site.doc) : null;
        if (!j.site || !doc) { setSite(null); setError(j.error ?? "Website not found."); return; }
        rev.current = j.site.rev;
        setSite({ id: j.site.id, name: j.site.name, slug: j.site.slug, rev: j.site.rev, doc, liveUrl: liveUrlOf(j.site, window.location.origin), domain: j.site.domain ?? null });
      })
      .catch(() => { if (!off) { setSite(null); setError("Could not load this website."); } });
    return () => { off = true; };
  }, [id]);

  const adapter: EditorSite | null = useMemo(() => {
    if (!site) return null;
    const putDoc = (doc: FunnelDoc): Promise<{ ok: boolean; error?: string }> =>
      new Promise((resolve) => {
        queue.current = queue.current.then(async () => {
          try {
            const res = await fetch(`/api/websites/${site.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ doc, baseRev: rev.current }) });
            const j = (await res.json().catch(() => ({}))) as { rev?: number; error?: string };
            if (res.ok && typeof j.rev === "number") { rev.current = j.rev; resolve({ ok: true }); } else resolve({ ok: false, error: j.error });
          } catch { resolve({ ok: false, error: "Could not reach the server." }); }
        });
      });

    return {
      domain: site.domain,
      domainEndpoint: `/api/websites/${site.id}/domain`,
      initialDoc: site.doc,
      liveUrl: site.liveUrl,
      previewUrl: `/website-builder/${site.id}/preview`,
      // Opened from a funnel step: show that page, and go back to the funnel.
      backHref: funnelId && /^fnl_[a-f0-9]+$/.test(funnelId) ? `/website-builder/funnels/${funnelId}` : "/website-builder",
      initialPageId: pageId && site.doc.pages.some((p) => p.id === pageId) ? pageId : undefined,
      // A funnel step's Edit lands on the section library, so the page is built from the designs that already exist
      startInLibrary: Boolean(funnelId && /^fnl_[a-f0-9]+$/.test(funnelId)),
      pathBase: `/site/${site.slug}`,
      save: async (doc) => (await putDoc(doc)).ok,
      publish: async (doc) => {
        // Save what is on screen first, so what goes live is what you see.
        const saved = await putDoc(doc);
        if (!saved.ok) return { ok: false, message: saved.error ?? "Could not save before publishing." };
        try {
          const res = await fetch(`/api/websites/${site.id}/publish`, { method: "POST" });
          const j = (await res.json().catch(() => ({}))) as { site?: SiteReply; error?: string };
          if (!res.ok || !j.site) return { ok: false, message: j.error ?? "Could not publish." };
          const liveUrl = liveUrlOf(j.site, window.location.origin) ?? `${window.location.origin}/site/${j.site.slug}`;
          // Check the public page really answers, so "Published" is never a promise the visitor can't see kept.
          const check = await fetch(`/api/site/${encodeURIComponent(j.site.slug)}`, { cache: "no-store" }).catch(() => null);
          return check?.ok
            ? { ok: true, message: `✓ Published! Live at ${liveUrl}`, liveUrl }
            : { ok: true, message: `Published, but the public page didn't answer yet. Try ${liveUrl} again in a moment.`, liveUrl };
        } catch { return { ok: false, message: "Could not reach the server." }; }
      },
    };
  }, [site, pageId, funnelId]);

  if (site === undefined) return <div style={{ minHeight: "60vh", display: "grid", placeItems: "center", color: "var(--text-muted)" }}>Loading website…</div>;
  if (!site || !adapter) return <div style={{ minHeight: "60vh", display: "grid", placeItems: "center", color: "var(--text-muted)" }}>{error || "Website not found."} <a href="/website-builder" style={{ color: "var(--accent)", marginLeft: 8 }}>Back to My Websites</a></div>;
  return <Suspense fallback={null}><BuilderContent magnetId={site.id} site={adapter} /></Suspense>;
}
