// The SEO, AEO & GEO workspace frame: a project switcher and a grouped side menu around every page of the tool. The pages inside are unchanged; this only
// organises them, and carries the chosen project (a website) to the pages that work on one site.

"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Modal } from "@/components/websites/modal";

export interface RankEntry { id: string; keyword: string; position: number | null; date: string; page: string }
export interface RankRow { keyword: string; latest: number | null; previous: number | null | undefined; change: number | null; date: string; history: { date: string; position: number | null }[] }
export interface ProjectView { id: string; name: string; host: string; createdAt: number; ranks: RankEntry[]; rankRows: RankRow[] }
interface Ctx { projects: ProjectView[] | null; active: ProjectView | null; setActive: (id: string) => void; reload: () => Promise<void>; add: (url: string, name: string) => Promise<string> }

const SeoProjectCtx = createContext<Ctx | null>(null);
export const useSeoProject = (): Ctx => { const c = useContext(SeoProjectCtx); if (!c) throw new Error("useSeoProject needs the SEO workspace"); return c; };
const KEY = "seo-geo:project";

interface NavItem { label: string; href: string; tab?: string; withHost?: boolean; icon: string }
const GROUPS: { title: string; items: NavItem[] }[] = [
  { title: "Overview", items: [{ label: "Dashboard", href: "/seo-geo", icon: "▦" }] },
  { title: "Research", items: [
    { label: "Keyword Research", href: "/seo-geo/keywords", icon: "⌕" },
    { label: "Keywords & ranking copy", href: "/seo-geo/generate", icon: "🔑" },
    { label: "Saved Keywords", href: "/seo-geo/toolkit", tab: "keywords", withHost: true, icon: "★" },
    { label: "Money Keywords", href: "/seo-geo/toolkit", tab: "money", withHost: true, icon: "$" },
    { label: "Links", href: "/seo-geo/toolkit", tab: "links", withHost: true, icon: "🔗" },
    { label: "Backlinks", href: "/seo-geo/backlinks", icon: "⇆" },
  ] },
  { title: "AI Visibility", items: [
    { label: "Prompt Tracking", href: "/seo-geo/toolkit", tab: "visibility", withHost: true, icon: "◔" },
    { label: "Brand & Experts", href: "/seo-geo/toolkit", tab: "brand", withHost: true, icon: "◉" },
  ] },
  { title: "My Site", items: [
    { label: "Site Audit", href: "/seo-geo/audit", icon: "✓" },
    { label: "Site Crawl", href: "/seo-geo/crawl", icon: "☷" },
    { label: "Rank Tracking", href: "/seo-geo/ranking", icon: "↗" },
    { label: "Page Optimizer", href: "/seo-geo/pages", icon: "🎯" },
    { label: "Technical workbench", href: "/seo-geo/technical", withHost: true, icon: "⚙" },
  ] },
  { title: "Create & Learn", items: [
    { label: "Content Creation", href: "/seo-geo/content", icon: "✍" },
    { label: "Optimization Guide", href: "/seo-geo/guide", withHost: true, icon: "☰" },
    { label: "Learn", href: "/seo-geo/learn", icon: "📘" },
  ] },
];
const RESERVED = new Set(["", "audit", "ranking", "keywords", "backlinks", "crawl", "generate", "content", "pages", "technical", "toolkit", "learn", "guide"]);

/** What a page that works on one website shows when there is no project yet: the same "add your website" step as the dashboard, right here, so the page opens and works after one step. */
export function NeedProject({ what }: { what: string }) {
  const { add } = useSeoProject();
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const submit = async () => {
    setBusy(true); setErr("");
    const e = await add(address.trim(), "");
    setBusy(false);
    if (e) setErr(e);
  };
  return (
    <div className="card" style={{ display: "grid", gap: 10, maxWidth: 560 }}>
      <div><strong>Add your website to use {what}</strong><div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>A project is one website. Everything on this page is kept for it. Add it once and this page fills in.</div></div>
      <form onSubmit={(ev) => { ev.preventDefault(); if (address.trim() && !busy) void submit(); }} style={{ display: "grid", gap: 8 }}>
        <label htmlFor="np-url" style={{ fontSize: "0.78rem", fontWeight: 700 }}>Website address</label>
        <input id="np-url" className="input" style={{ width: "100%", boxSizing: "border-box" }} placeholder="www.example.com" value={address} onChange={(e) => setAddress(e.target.value)} />
        {err ? <p role="alert" style={{ margin: 0, color: "var(--danger, #EF4444)", fontSize: "0.82rem" }}>{err}</p> : null}
        <div><button type="submit" className="btn btn-primary" disabled={busy || !address.trim()}>{busy ? "Adding…" : "Create project"}</button></div>
      </form>
    </div>
  );
}

export function SeoShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const params = useSearchParams();
  const [projects, setProjects] = useState<ProjectView[] | null>(null);
  const [activeId, setActiveId] = useState("");
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    try {
      const r = await fetch("/api/seo-geo/projects", { cache: "no-store" });
      const j = (await r.json().catch(() => ({}))) as { projects?: ProjectView[] };
      setProjects(r.ok && j.projects ? j.projects : []);
    } catch { setProjects([]); }
  }, []);
  // The chosen project is remembered in this browser. It is read after the first paint, so the first render matches the server's.
  useEffect(() => { void reload(); try { setActiveId(window.localStorage.getItem(KEY) ?? ""); } catch { /* private mode */ } }, [reload]);

  const active = useMemo(() => projects?.find((p) => p.id === activeId) ?? projects?.[0] ?? null, [projects, activeId]);
  const setActive = useCallback((id: string) => { setActiveId(id); try { window.localStorage.setItem(KEY, id); } catch { /* private mode */ } }, []);
  const add = useCallback(async (address: string, label: string): Promise<string> => {
    const r = await fetch("/api/seo-geo/projects", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: address, name: label }) });
    const j = (await r.json().catch(() => ({}))) as { project?: ProjectView; error?: string };
    if (!r.ok || !j.project) return j.error ?? "Could not add the project.";
    await reload(); setActive(j.project.id);
    return "";
  }, [reload, setActive]);

  const submit = async () => {
    setBusy(true); setErr("");
    const e = await add(url.trim(), name.trim());
    setBusy(false);
    if (e) { setErr(e); return; }
    setAdding(false); setUrl(""); setName("");
  };

  const sub = path.split("/")[2] ?? "";
  const isActive = (i: NavItem): boolean => {
    if (i.href === "/seo-geo") return path === "/seo-geo";
    if (i.href === "/seo-geo/audit") return path === i.href || (!RESERVED.has(sub) && path.startsWith("/seo-geo/"));
    if (path !== i.href) return false;
    return i.tab ? (params.get("tab") ?? "money") === i.tab : true;
  };
  const hrefOf = (i: NavItem): string => {
    const q = new URLSearchParams();
    if (i.tab) q.set("tab", i.tab);
    if (i.withHost && active) q.set("host", active.host);
    const s = q.toString();
    return s ? `${i.href}?${s}` : i.href;
  };

  return (
    <SeoProjectCtx.Provider value={{ projects, active, setActive, reload, add }}>
      <div className="seo-shell" style={{ display: "grid", gridTemplateColumns: "minmax(190px, 230px) minmax(0, 1fr)", gap: 16, alignItems: "start" }}>
        <style>{`@media (max-width: 860px){ .seo-shell{ grid-template-columns: minmax(0,1fr) !important; } .seo-side{ position: static !important; } }`}</style>
        <aside className="seo-side card" style={{ position: "sticky", top: 68, padding: 10, display: "grid", gap: 10, maxHeight: "calc(100vh - 100px)", overflowY: "auto", alignContent: "start" }} aria-label="SEO workspace menu">
          <div style={{ display: "grid", gap: 6 }}>
            <label htmlFor="seo-project" style={{ fontSize: "0.7rem", fontWeight: 700, textTransform: "uppercase", color: "var(--text-muted)" }}>Project</label>
            <select id="seo-project" className="input" value={active?.id ?? ""} disabled={!projects?.length} onChange={(e) => setActive(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }}>
              {!projects ? <option value="">Loading…</option> : projects.length === 0 ? <option value="">No projects yet</option> : projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button type="button" className="btn btn-secondary" onClick={() => { setErr(""); setAdding(true); }}>＋ New project</button>
          </div>
          <nav style={{ display: "grid", gap: 10 }}>
            {GROUPS.map((g) => (
              <div key={g.title} style={{ display: "grid", gap: 2 }}>
                <div style={{ fontSize: "0.68rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--text-muted)", padding: "0 6px" }}>{g.title}</div>
                {g.items.map((i) => {
                  const on = isActive(i);
                  return (
                    <Link key={i.label} href={hrefOf(i)} aria-current={on ? "page" : undefined}
                      style={{ display: "flex", gap: 8, alignItems: "center", padding: "6px 8px", borderRadius: 8, fontSize: "0.84rem", textDecoration: "none", color: on ? "var(--text-primary, inherit)" : "var(--text-secondary)", background: on ? "var(--bg-elevated, rgba(127,127,127,.14))" : "transparent", fontWeight: on ? 700 : 500 }}>
                      <span aria-hidden style={{ width: 16, textAlign: "center", opacity: 0.8 }}>{i.icon}</span>{i.label}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>
        </aside>
        <div style={{ minWidth: 0 }}>{children}</div>
      </div>
      {adding ? (
        <Modal title="New project" onClose={() => setAdding(false)} footer={<>
          <button type="button" className="btn btn-secondary" onClick={() => setAdding(false)}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={busy || !url.trim()} onClick={() => void submit()}>{busy ? "Adding…" : "Add project"}</button>
        </>}>
          <div style={{ display: "grid", gap: 10 }}>
            <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Website address<input className="input" style={{ width: "100%", boxSizing: "border-box", marginTop: 4 }} placeholder="www.example.com" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void submit(); }} /></label>
            <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Name (optional)<input className="input" style={{ width: "100%", boxSizing: "border-box", marginTop: 4 }} placeholder="My bakery" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></label>
            <p style={{ margin: 0, fontSize: "0.76rem", color: "var(--text-muted)" }}>A project is one website. Its audits, keywords, AI prompts and rankings are kept together.</p>
            {err ? <p role="alert" style={{ margin: 0, color: "var(--danger, #EF4444)", fontSize: "0.82rem" }}>{err}</p> : null}
          </div>
        </Modal>
      ) : null}
    </SeoProjectCtx.Provider>
  );
}
