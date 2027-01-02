"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { confirmDialog, promptDialog } from "@/components/ui/dialogs";
import { SiteCard } from "../site-card";
import { Modal } from "../modal";

/** One of the two starting choices: a card with an icon, a title and a line of help. */
function Choice({ on, onPick, disabled, title, text, icon }: { on: boolean; onPick: () => void; disabled?: boolean; title: string; text: string; icon: string }) {
  return (
    <button type="button" aria-pressed={on} disabled={disabled} onClick={onPick} style={{ display: "grid", justifyItems: "center", gap: 8, textAlign: "center", padding: "1.1rem 0.9rem", borderRadius: 12, cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.55 : 1, font: "inherit", color: "var(--text-primary)", background: on ? "color-mix(in srgb, var(--accent) 10%, var(--bg-panel))" : "var(--bg-panel)", border: on ? "2px solid var(--accent)" : "1px solid var(--border)" }}>
      <span aria-hidden style={{ display: "grid", placeItems: "center", width: 40, height: 40, borderRadius: 10, color: on ? "var(--accent)" : "var(--text-muted)", background: on ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "color-mix(in srgb, var(--text-primary) 8%, transparent)" }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={icon} /></svg>
      </span>
      <strong style={{ fontSize: "0.92rem" }}>{title}</strong>
      <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>{text}</span>
    </button>
  );
}

interface Row { id: string; name: string; siteName: string; steps: number; updatedAt: number; status: "active" | "draft"; siteSlug: string; link: string; domainHost: string }
interface Data { funnels: Row[]; sites: { id: string; name: string }[] }

const lab: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 600, color: "var(--text-label)", marginBottom: "0.3rem" };
const full: React.CSSProperties = { width: "100%", boxSizing: "border-box" };

/** The Funnels tab: every funnel, with New funnel (a blank funnel on a fresh website) or Existing funnel (a copy of a funnel you already have). */
export function FunnelsList({ creating, onCreating }: { creating: boolean; onCreating: (v: boolean) => void }) {
  const router = useRouter();
  const [data, setData] = useState<Data | null | undefined>(undefined);
  const [name, setName] = useState("");
  const [where, setWhere] = useState<"new" | "existing">("new");
  const [fromId, setFromId] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/websites/funnels", { cache: "no-store" });
      const j = (await res.json().catch(() => ({}))) as Partial<Data>;
      setData(res.ok && j.funnels ? (j as Data) : null);
    } catch { setData(null); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const close = useCallback(() => { onCreating(false); setErr(""); setName(""); setWhere("new"); setFromId(""); }, [onCreating]);

  const create = async () => {
    const n = name.trim();
    if (n.length < 2 || n.length > 60) { setErr("Enter a funnel name (2–60 characters)."); return; }
    const from = fromId || data?.funnels[0]?.id;
    if (where === "existing" && !from) { setErr("Choose the funnel to copy."); return; }
    setBusy(true); setErr("");
    try {
      const res = await fetch("/api/websites/funnels", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(where === "existing" ? { name: n, fromFunnelId: from } : { name: n }) });
      const j = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (res.ok && j.id) { router.push(`/website-builder/funnels/${j.id}`); return; }
      setErr(j.error ?? "Could not create the funnel.");
    } catch { setErr("Could not reach the server."); }
    setBusy(false);
  };

  const remove = async (f: Row) => {
    if (!(await confirmDialog(`Delete the funnel "${f.name}"? Its website and pages are kept.`))) return;
    await fetch(`/api/websites/funnels/${f.id}`, { method: "DELETE" }).catch(() => undefined);
    await load();
  };

  const rename = async (f: Row) => {
    const n = (await promptDialog("Rename funnel", f.name))?.trim();
    if (!n || n === f.name) return;
    await fetch(`/api/websites/funnels/${f.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: n }) }).catch(() => undefined);
    await load();
  };
  const duplicate = async (f: Row) => {
    await fetch("/api/websites/funnels", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: `${f.name} copy`.slice(0, 60), fromFunnelId: f.id }) }).catch(() => undefined);
    await load();
  };

  return (
    <>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "0.75rem" }}>
        <Link className="btn btn-secondary" href={`/assistant?ask=${encodeURIComponent("Build a funnel for ")}`}>✦ Build with Cluvex AI Assistant</Link>
      </div>
      {data === undefined ? <p style={{ color: "var(--text-muted)" }}>Loading…</p> : null}
      {data === null ? <div className="card"><p style={{ margin: 0 }}>Funnels couldn&apos;t be loaded. Reload the page to try again.</p></div> : null}
      {data && data.funnels.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: "2.5rem 1rem" }}>
          <h2 style={{ margin: "0 0 0.25rem", fontSize: "1.1rem" }}>No funnels yet</h2>
          <p style={{ color: "var(--text-muted)", margin: "0 0 1rem" }}>Map your visitor journey from landing page to checkout.</p>
          <button type="button" className="btn btn-primary" onClick={() => onCreating(true)}>+ New funnel</button>
        </div>
      ) : null}
      {data && data.funnels.length > 0 ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(300px, 100%), 1fr))", gap: "1rem" }}>
          {data.funnels.map((f) => {
            const live = f.status === "active" && Boolean(f.siteSlug);
            // The funnel's own link opens its first step; the website's address would open the website's home page.
            const base = f.domainHost ? `https://${f.domainHost}` : origin;
            const url = !live ? "" : f.link ? `${base}/go/${f.link}` : f.domainHost ? base : `${origin}/site/${f.siteSlug}`;
            return (
              <SiteCard key={f.id} kind="funnel" name={f.name} href={`/website-builder/funnels/${f.id}`} url={url} active={f.status === "active"} statusLabel={f.status === "active" ? "Active" : "Draft"} updatedAt={f.updatedAt}
                note={`${f.siteName} · ${f.steps} ${f.steps === 1 ? "step" : "steps"}`}
                actions={[
                  { label: "Edit funnel", href: `/website-builder/funnels/${f.id}` },
                  { label: "Rename", onClick: () => void rename(f) },
                  { label: "Duplicate", onClick: () => void duplicate(f) },
                  { label: "Delete", danger: true, onClick: () => void remove(f) },
                ]} />
            );
          })}
        </div>
      ) : null}

      {creating ? (
        <Modal title="Create a funnel" onClose={close} footer={<>
          {err ? <span role="alert" style={{ color: "var(--danger, #EF4444)", fontSize: "0.78rem", marginRight: "auto" }}>{err}</span> : null}
          <button type="button" className="btn btn-secondary" onClick={close}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={busy || name.trim().length < 2} onClick={() => void create()}>{busy ? "Creating…" : "+ Create funnel"}</button>
        </>}>
          <div style={{ display: "grid", gap: "1rem" }}>
            <p style={{ margin: "-0.25rem 0 0", color: "var(--text-muted)", fontSize: "0.85rem" }}>Name your funnel and choose how it starts.</p>
            <div>
              <label style={lab} htmlFor="fnl-name">Funnel name</label>
              <input id="fnl-name" autoFocus className="input" style={full} maxLength={60} placeholder="My funnel" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && name.trim().length >= 2) void create(); }} />
            </div>
            <div role="group" aria-label="How should this funnel start?" style={{ display: "grid", gap: 8 }}>
              <span style={lab}>How should this funnel start?</span>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(210px, 100%), 1fr))", gap: 12 }}>
                <Choice on={where === "new"} onPick={() => setWhere("new")} title="New funnel" text="Create a fresh funnel on a new website." icon="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
                <Choice on={where === "existing"} onPick={() => setWhere("existing")} disabled={!data?.funnels.length} title="Existing funnel" text={data?.funnels.length ? "Start from a copy of a funnel you already have." : "You have no funnels to copy yet."} icon="M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5" />
              </div>
              {where === "existing" ? (
                <div>
                  <label style={lab} htmlFor="fnl-from">Funnel to copy</label>
                  <select id="fnl-from" className="input" style={full} value={fromId || data?.funnels[0]?.id} onChange={(e) => setFromId(e.target.value)}>
                    {data?.funnels.map((f) => <option key={f.id} value={f.id}>{f.name} · {f.steps} {f.steps === 1 ? "step" : "steps"}</option>)}
                  </select>
                  <p style={{ margin: "0.4rem 0 0", color: "var(--text-muted)", fontSize: "0.75rem" }}>Its steps and pages are copied onto a new website. The original stays as it is, and the link name is not copied.</p>
                </div>
              ) : null}
            </div>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
