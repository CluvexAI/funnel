"use client";

// Evergreen Webinars — list. Create a webinar, jump into the editor, copy links, delete.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Webinar, WebinarStats } from "@/lib/webinars/shared";
import { confirmDialog } from "@/components/ui/dialogs";

type Row = Webinar & { stats: WebinarStats };

export default function WebinarsPage() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/webinars", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error();
      setRows(data.webinars);
    } catch { setError("Couldn't load your webinars."); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    setCreating(true); setError("");
    try {
      const res = await fetch("/api/webinars", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error();
      router.push(`/webinars/${data.webinar.id}`);
    } catch { setError("Couldn't create a webinar. Please try again."); setCreating(false); }
  };

  const remove = async (r: Row) => {
    if (!(await confirmDialog(`Delete "${r.title}"? Its registrations and analytics will be removed too.`))) return;
    const res = await fetch(`/api/webinars/${r.id}`, { method: "DELETE" });
    if (res.ok) setRows((cur) => (cur ? cur.filter((x) => x.id !== r.id) : cur));
    else setError("Couldn't delete that webinar.");
  };

  const copy = async (r: Row) => {
    try { await navigator.clipboard.writeText(`${window.location.origin}/w/${r.slug}`); setCopiedId(r.id); window.setTimeout(() => setCopiedId(""), 1600); } catch { /* blocked */ }
  };

  return (
    <div>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap", marginBottom: "1.5rem" }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: "0.75rem", minWidth: 0 }}>
          <Link
            href="/apps"
            aria-label="Back to Apps"
            title="Back to Apps"
            style={{
              width: "34px",
              height: "34px",
              borderRadius: "50%",
              background: "var(--bg-elevated)",
              border: "1px solid var(--border)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "var(--text-primary)",
              fontSize: "1rem",
              flexShrink: 0,
            }}
          >
            ←
          </Link>
          <div>
            <h1 className="page-title">Evergreen Webinar</h1>
            <p className="page-subtitle">Automated “live” webinars that start for every visitor on their own countdown — with chat, reactions and timed offers.</p>
          </div>
        </div>
        <button className="btn-primary" onClick={create} disabled={creating} id="new-webinar-btn">{creating ? "Creating…" : "+ New webinar"}</button>
      </div>

      {error && <div role="alert" className="badge badge-danger" style={{ marginBottom: "1rem", padding: "0.5rem 0.75rem" }}>{error}</div>}

      {rows === null && !error && <p style={{ color: "var(--text-muted)" }}>Loading…</p>}

      {rows && rows.length === 0 && (
        <div className="card" style={{ textAlign: "center", padding: "3rem 1.5rem" }}>
          <div style={{ fontSize: "2rem" }}>📡</div>
          <h2 style={{ fontSize: "1.05rem", margin: "0.5rem 0 0.25rem" }}>No webinars yet</h2>
          <p style={{ color: "var(--text-secondary)", fontSize: "0.85rem", margin: "0 0 1rem" }}>Paste a YouTube video, pick a theme and go live in a couple of minutes.</p>
          <button className="btn-primary" onClick={create} disabled={creating}>Create your first webinar</button>
        </div>
      )}

      {rows && rows.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: "1rem" }}>
          {rows.map((r) => (
            <div key={r.id} className="card" style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", alignItems: "flex-start" }}>
                <div style={{ minWidth: 0 }}>
                  <Link href={`/webinars/${r.id}`} style={{ color: "var(--text-primary)", fontWeight: 700, textDecoration: "none", fontSize: "0.95rem" }}>{r.title || "Untitled webinar"}</Link>
                  <div style={{ color: "var(--text-muted)", fontSize: "0.72rem", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>/w/{r.slug}</div>
                </div>
                <span className={`badge ${r.status === "live" ? "badge-success" : "badge-neutral"}`}>{r.status === "live" ? "Live" : "Draft"}</span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "0.5rem", fontSize: "0.72rem", color: "var(--text-muted)" }}>
                <div><b style={{ display: "block", color: "var(--text-primary)", fontSize: "1.05rem" }}>{r.stats.views}</b>Views</div>
                <div><b style={{ display: "block", color: "var(--text-primary)", fontSize: "1.05rem" }}>{r.stats.registrations}</b>Registered</div>
                <div><b style={{ display: "block", color: "var(--text-primary)", fontSize: "1.05rem" }}>{r.stats.joins}</b>Joined</div>
              </div>
              <div style={{ display: "flex", gap: "0.5rem", marginTop: "auto", flexWrap: "wrap" }}>
                <Link href={`/webinars/${r.id}`} className="btn-primary" style={{ fontSize: "0.78rem", padding: "0.4rem 0.8rem", textDecoration: "none" }}>Edit</Link>
                <button className="btn-secondary" style={{ fontSize: "0.78rem", padding: "0.4rem 0.8rem" }} onClick={() => copy(r)}>{copiedId === r.id ? "Copied!" : "Copy link"}</button>
                <button className="btn-ghost" style={{ fontSize: "0.78rem", padding: "0.4rem 0.8rem", marginLeft: "auto", color: "var(--red-400)" }} onClick={() => remove(r)}>Delete</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
