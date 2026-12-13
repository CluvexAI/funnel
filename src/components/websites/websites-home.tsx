"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { DomainModal } from "@/components/link-in-bio/domain-modal";
import type { BioDomain } from "@/lib/link-in-bio/shared";
import { CreateWebsiteDialog } from "./create-website-dialog";
import { Modal } from "./modal";
import { promptDialog } from "@/components/ui/dialogs";

interface Site { id: string; name: string; slug: string; source: "blank" | "ai" | "template"; status: "draft" | "published"; pages: number; updatedAt: number; publishedAt: number | null; domain: BioDomain | null; domainLive: boolean }
interface List { sites: Site[]; limit: number | null; canCreate: boolean; blockedReason: string; templates: number }

const SOURCE: Record<Site["source"], string> = { blank: "Blank", ai: "AI", template: "Template" };
const when = (t: number) => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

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
          <h1 className="page-title">Website Builder</h1>
          <p className="page-subtitle">Build and publish websites for your brand and your business.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>+ Create new website</button>
      </div>

      {msg ? <p role="status" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 8, padding: "0.5rem 0.8rem", fontSize: "0.82rem" }}>{msg}</p> : null}

      {data === undefined ? <p style={{ color: "var(--text-muted)" }}>Loading…</p> : null}
      {data === null ? <div className="card"><p style={{ margin: 0 }}>Website Builder isn&apos;t available for this account. Ask support to switch it on.</p></div> : null}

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
            {shown.map((s) => (
              <div key={s.id} className="card" style={{ display: "grid", gap: "0.5rem", alignContent: "start" }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <strong style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.name}</strong>
                  <span className="badge badge-neutral" style={{ fontSize: "0.62rem", color: s.status === "published" ? "var(--emerald-400, #34D399)" : undefined }}>{s.status === "published" ? "Published" : "Draft"}</span>
                </div>
                <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>{SOURCE[s.source]} · {s.pages} {s.pages === 1 ? "page" : "pages"} · edited {when(s.updatedAt)}</div>
                {s.status === "published" ? <code style={{ fontSize: "0.72rem", wordBreak: "break-all" }}>{s.domainLive && s.domain ? `https://${s.domain.hostname}` : `${origin}/site/${s.slug}`}</code> : null}
                {s.domain ? <div style={{ fontSize: "0.72rem", color: s.domainLive ? "var(--emerald-400, #34D399)" : "var(--text-muted)" }}>Domain {s.domain.hostname}: {s.domainLive ? "live" : s.domain.status === "pending" ? "waiting for DNS" : s.status !== "published" ? "ready, publish the site to put it live" : "securing"}</div> : null}
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <Link className="btn btn-primary" href={`/website-builder/${s.id}/editor`}>Edit</Link>
                  <Link className="btn btn-secondary" href={`/website-builder/${s.id}/preview`}>Preview</Link>
                  {s.status === "published" ? <a className="btn btn-secondary" href={s.domainLive && s.domain ? `https://${s.domain.hostname}` : `/site/${s.slug}`} target="_blank" rel="noreferrer">Open live</a> : null}
                  <button type="button" className="btn btn-secondary" onClick={() => setDomainFor(s)}>{s.domain ? "Domain" : "Add domain"}</button>
                  <button type="button" className="btn btn-secondary" aria-label={`${s.status === "published" ? "Delete" : "Discard"} ${s.name}`} title={s.status === "published" ? "Delete this website" : "Discard this draft"} onClick={() => setDeleting(s)} style={{ color: "var(--danger, #EF4444)" }}>{s.status === "published" ? "Delete" : "Discard"}</button>
                  <details style={{ position: "relative" }}>
                    <summary className="btn btn-ghost" style={{ listStyle: "none", cursor: "pointer" }} aria-label="More actions">⋯</summary>
                    <div style={{ position: "absolute", right: 0, zIndex: 5, background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 8, padding: 4, display: "grid", minWidth: 160 }}>
                      {s.status === "published"
                        ? <button type="button" className="btn btn-ghost" onClick={() => act(`/api/websites/${s.id}/publish`, "DELETE", "Website unpublished.")}>Unpublish</button>
                        : <button type="button" className="btn btn-ghost" onClick={() => act(`/api/websites/${s.id}/publish`, "POST", `Published at /site/${s.slug}`)}>Publish</button>}
                      <button type="button" className="btn btn-ghost" onClick={async () => { const n = (await promptDialog("Rename website", s.name)); if (n && n.trim()) void act(`/api/websites/${s.id}`, "PATCH", "Renamed.", { name: n.trim() }); }}>Rename</button>
                      <button type="button" className="btn btn-ghost" onClick={() => act(`/api/websites/${s.id}/duplicate`, "POST", "Website duplicated.")}>Duplicate</button>
                    </div>
                  </details>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : null}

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
      {creating && !data ? <CreateWebsiteDialog onClose={() => setCreating(false)} canCreate={false} blockedReason="Website Builder isn't available for this account." businessName="" /> : null}
    </>
  );
}
