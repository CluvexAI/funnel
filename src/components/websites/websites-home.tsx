"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { DomainModal } from "@/components/link-in-bio/domain-modal";
import type { BioDomain } from "@/lib/link-in-bio/shared";
import { CreateWebsiteDialog } from "./create-website-dialog";
import { FunnelsList } from "./funnels/funnels-list";
import { Modal } from "./modal";
import { SiteCard } from "./site-card";
import { promptDialog } from "@/components/ui/dialogs";

interface Site { id: string; name: string; slug: string; source: "blank" | "ai" | "template"; status: "draft" | "published"; pages: number; updatedAt: number; publishedAt: number | null; domain: BioDomain | null; domainLive: boolean }
interface List { sites: Site[]; limit: number | null; canCreate: boolean; blockedReason: string; templates: number }


async function call(url: string, method: string, body?: unknown): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    return { ok: res.ok && j.ok !== false, error: j.error };
  } catch { return { ok: false, error: "Could not reach the server." }; }
}

/** My Websites: every site, with the "Create new website" dialog (blank, AI, templates). */
export function WebsitesHome() {
  const [data, setData] = useState<List | null | undefined>(undefined);
  const [creating, setCreating] = useState(false);
  const [domainFor, setDomainFor] = useState<Site | null>(null);
  const [deleting, setDeleting] = useState<Site | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  const [origin, setOrigin] = useState("");
  const [tab, setTab] = useState<"websites" | "funnels">("websites");
  const [newFunnel, setNewFunnel] = useState(false);
  // Read after mount, so the server and the first browser render match.
  useEffect(() => { if (new URLSearchParams(window.location.search).get("tab") === "funnels") setTab("funnels"); }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/websites", { cache: "no-store" });
      const j = (await res.json().catch(() => ({}))) as Partial<List> & { ok?: boolean };
      setData(res.ok && j.sites ? (j as List) : null);
    } catch { setData(null); }
  }, []);
  useEffect(() => { setOrigin(window.location.origin); void load(); }, [load]);

  const flash = (m: string) => { setMsg(m); window.setTimeout(() => setMsg(""), 4000); };
  const act = async (url: string, method: string, ok: string, body?: unknown) => { const r = await call(url, method, body); flash(r.ok ? ok : r.error ?? "Something went wrong."); if (r.ok) await load(); };

  const shown = (data?.sites ?? []).filter((s) => !q.trim() || s.name.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <>
      <div className="page-header" style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
        <div>
          <Link href="/tool-library" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.82rem", color: "var(--text-secondary)", textDecoration: "none", marginBottom: 8 }}>
            ← Back to Tool Library
          </Link>
          <h1 className="page-title">Website &amp; Funnel Builder</h1>
          <p className="page-subtitle">Build and publish websites for your brand and your business.</p>
        </div>
        {tab === "websites"
          ? <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>+ Create new website</button>
          : <button type="button" className="btn btn-primary" onClick={() => setNewFunnel(true)}>+ New funnel</button>}
      </div>

      <div role="tablist" aria-label="Website & Funnel Builder" style={{ display: "flex", gap: 6, marginBottom: "1rem" }}>
        {([["websites", "My Websites"], ["funnels", "Funnels"]] as const).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "btn btn-primary" : "btn btn-secondary"}
            onClick={() => { setTab(k); window.history.replaceState(null, "", k === "funnels" ? "?tab=funnels" : window.location.pathname); if (k === "websites") void load(); }}>{label}</button>
        ))}
      </div>

      {tab === "funnels" ? <FunnelsList creating={newFunnel} onCreating={setNewFunnel} /> : <>

      {msg ? <p role="status" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 8, padding: "0.5rem 0.8rem", fontSize: "0.82rem" }}>{msg}</p> : null}

      {data === undefined ? <p style={{ color: "var(--text-muted)" }}>Loading…</p> : null}
      {data === null ? <div className="card"><p style={{ margin: 0 }}>Website &amp; Funnel Builder isn&apos;t available for this account. Ask support to switch it on.</p></div> : null}

      {data && data.sites.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: "2.5rem 1rem" }}>
          <div aria-hidden style={{ fontSize: "2rem" }}>🌐</div>
          <h2 style={{ margin: "0.5rem 0 0.25rem", fontSize: "1.1rem" }}>No websites yet</h2>
          <p style={{ color: "var(--text-muted)", margin: "0 0 1rem" }}>Start from blank, let AI write one for you, or pick from {data.templates} templates.</p>
          <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>+ Create new website</button>
        </div>
      ) : null}

      {data && data.sites.length > 0 ? (
        <>
          <input className="input" aria-label="Search websites" placeholder="Search websites" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320, marginBottom: "1rem" }} />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(300px, 100%), 1fr))", gap: "1rem" }}>
            {shown.map((s) => {
              const live = s.status === "published";
              const url = live ? (s.domainLive && s.domain ? `https://${s.domain.hostname}` : `${origin}/site/${s.slug}`) : "";
              return (
                <SiteCard key={s.id} kind="website" name={s.name} href={`/website-builder/${s.id}/editor`} url={url} active={live} statusLabel={live ? "Active" : "Draft"} updatedAt={s.updatedAt}
                  note={s.domain ? `Domain ${s.domain.hostname}: ${s.domainLive ? "live" : s.domain.status === "pending" ? "waiting for DNS" : !live ? "ready, publish the site to put it live" : "securing"}` : undefined}
                  actions={[
                    { label: "Edit", href: `/website-builder/${s.id}/editor` },
                    { label: "Preview", href: `/website-builder/${s.id}/preview` },
                    live
                      ? { label: "Unpublish", onClick: () => void act(`/api/websites/${s.id}/publish`, "DELETE", "Website unpublished.") }
                      : { label: "Publish", onClick: () => void act(`/api/websites/${s.id}/publish`, "POST", `Published at /site/${s.slug}`) },
                    { label: "Rename", onClick: async () => { const n = await promptDialog("Rename website", s.name); if (n && n.trim()) void act(`/api/websites/${s.id}`, "PATCH", "Renamed.", { name: n.trim() }); } },
                    { label: "Duplicate", onClick: () => void act(`/api/websites/${s.id}/duplicate`, "POST", "Website duplicated.") },
                    { label: s.domain ? "Domain" : "Add domain", onClick: () => setDomainFor(s) },
                    { label: live ? "Delete" : "Discard", danger: true, onClick: () => setDeleting(s) },
                  ]} />
              );
            })}
          </div>
        </>
      ) : null}

      </>}

      {deleting ? (
        <Modal title={deleting.status === "published" ? "Delete website?" : "Discard this draft?"} onClose={() => { if (!deleteBusy) setDeleting(null); }} footer={<>
          <button type="button" className="btn btn-secondary" disabled={deleteBusy} onClick={() => setDeleting(null)}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={deleteBusy} style={{ background: "var(--danger, #EF4444)", borderColor: "var(--danger, #EF4444)" }}
            onClick={async () => { setDeleteBusy(true); await act(`/api/websites/${deleting.id}`, "DELETE", deleting.status === "published" ? "Website deleted." : "Draft discarded."); setDeleteBusy(false); setDeleting(null); }}>
            {deleteBusy ? (deleting.status === "published" ? "Deleting…" : "Discarding…") : deleting.status === "published" ? "Delete website" : "Discard draft"}
          </button>
        </>}>
          <div style={{ display: "grid", gap: "0.7rem" }}>
            <p style={{ margin: 0 }}>You are about to {deleting.status === "published" ? "delete" : "discard"} <strong>{deleting.name}</strong>.</p>
            <ul style={{ margin: 0, paddingLeft: "1.1rem", color: "var(--text-muted)", fontSize: "0.85rem", lineHeight: 1.6 }}>
              <li>All {deleting.pages} {deleting.pages === 1 ? "page" : "pages"} and everything on them are removed.</li>
              {deleting.status === "published" ? <li>The live website goes offline right away.</li> : null}
              {deleting.domain ? <li>The connected domain <strong>{deleting.domain.hostname}</strong> is disconnected.</li> : null}
              <li>This can&apos;t be undone.</li>
            </ul>
          </div>
        </Modal>
      ) : null}

      {domainFor ? (
        <DomainModal pageId={domainFor.id} endpoint={`/api/websites/${domainFor.id}/domain`} subtitle="Show this website on your own web address, like yourbrand.com or www.yourbrand.com"
          defaultMethod="nameservers" hideUnavailable cloudflareOption
          unavailableHint="Main-domain connection is switched on by an admin: Control Center → Domains → add the Cloudflare token. Until then, connect a subdomain such as www.yourbrand.com with DNS records."
          initial={domainFor.domain} onChange={() => undefined} onClose={() => { setDomainFor(null); void load(); }} />
      ) : null}

      {creating && data ? <CreateWebsiteDialog onClose={() => { setCreating(false); void load(); }} canCreate={data.canCreate} blockedReason={data.blockedReason} businessName="" /> : null}
      {creating && !data ? <CreateWebsiteDialog onClose={() => setCreating(false)} canCreate={false} blockedReason="Website & Funnel Builder isn't available for this account." businessName="" /> : null}
    </>
  );
}
