"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { NOTIFICATIONS_CHANGED_EVENT } from "./bell";
import type { ResellerNotification } from "@/lib/notifications/store";

// Reseller-side Notifications: messages the admin team sent them. Opening the page marks them read a moment later
// (the "New" tags stay until the next visit, so nothing disappears while it is being read).

const TONE: Record<string, { icon: string; color: string; label: string }> = {
  info: { icon: "ℹ️", color: "var(--blue-500)", label: "Info" },
  success: { icon: "✅", color: "var(--green-500)", label: "Good news" },
  warning: { icon: "⚠️", color: "var(--amber-500)", label: "Heads up" },
  urgent: { icon: "🚨", color: "var(--red-500)", label: "Urgent" },
};

const when = (t: number) => new Date(t).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export default function NotificationsPage() {
  const [items, setItems] = useState<ResellerNotification[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/notifications", { cache: "no-store" });
      const d = (await r.json()) as { ok?: boolean; items?: ResellerNotification[]; error?: string };
      if (d.ok && d.items) { setItems(d.items); setError(""); return d.items; }
      setError(d.error ?? "Could not load notifications.");
    } catch { setError("Could not reach the server."); }
    return null;
  }, []);

  const markRead = useCallback(async (body: object) => {
    try {
      await fetch("/api/notifications", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "read", ...body }) });
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT));
    } catch { /* the next visit marks them */ }
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    void load().then((list) => { if (list?.some((n) => !n.read)) timer = setTimeout(() => void markRead({ all: true }), 2500); });
    return () => { if (timer) clearTimeout(timer); };
  }, [load, markRead]);

  const unread = items?.filter((n) => !n.read).length ?? 0;
  return (
    <div className="nt-page">
      <style>{CSS}</style>
      <div className="nt-head">
        <span className="nt-ico" aria-hidden="true">🔔</span>
        <h1 className="nt-h1">Notifications</h1>
        {unread > 0 ? <span className="nt-count">{unread} new</span> : null}
      </div>
      {error ? <div className="nt-err" role="alert">{error}</div> : null}
      {items === null && !error ? <p className="nt-muted">Loading…</p> : null}
      {items && items.length === 0 ? (
        <div className="nt-empty">
          <div className="nt-bell" aria-hidden="true">🔕</div>
          <strong>No notifications yet</strong>
          <span>You&apos;ll see updates and alerts here</span>
        </div>
      ) : null}
      <div className="nt-list">
        {items?.map((n) => {
          const t = TONE[n.level] ?? TONE.info;
          const external = /^https:/i.test(n.link);
          return (
            <article key={n.id} className={`nt-card${n.read ? "" : " nt-new"}`} style={{ borderLeftColor: t.color }}>
              <span className="nt-lvl" aria-hidden="true">{t.icon}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="nt-title">{n.title}{!n.read ? <span className="nt-tag">New</span> : null}<span className="nt-kind" style={{ color: t.color }}>{t.label}</span></div>
                <div className="nt-body">{n.body}</div>
                <div className="nt-foot">
                  <span>{when(n.createdAt)}</span>
                  {n.link ? (external
                    ? <a href={n.link} target="_blank" rel="noopener noreferrer" className="nt-link">Open link ↗</a>
                    : <Link href={n.link} className="nt-link">Open →</Link>) : null}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

const CSS = `
.nt-page{padding:1.5rem 2rem;max-width:760px;margin:0 auto}
@media(max-width:700px){.nt-page{padding:1rem}}
.nt-head{display:flex;align-items:center;gap:.8rem;margin-bottom:1.25rem}
.nt-ico{display:inline-flex;align-items:center;justify-content:center;width:2.4rem;height:2.4rem;border-radius:10px;background:rgba(59,130,246,.16);font-size:1.1rem}
.nt-h1{font-size:1.4rem;font-weight:800;color:var(--text-primary);margin:0}
.nt-count{font-size:.7rem;font-weight:700;background:var(--accent);color:#fff;border-radius:99px;padding:.15rem .6rem}
.nt-muted{color:var(--text-muted);font-size:.85rem}
.nt-err{color:var(--red-400);font-size:.85rem;margin-bottom:1rem}
.nt-empty{display:flex;flex-direction:column;align-items:center;gap:.35rem;padding:4rem 0;color:var(--text-muted);font-size:.8rem;text-align:center}
.nt-empty strong{color:var(--text-secondary);font-size:.95rem}
.nt-bell{font-size:2.4rem;opacity:.5}
.nt-list{display:flex;flex-direction:column;gap:.7rem}
.nt-card{display:flex;gap:.8rem;background:var(--bg-panel);border:1px solid var(--border);border-left:3px solid var(--blue-500);border-radius:var(--radius-md);padding:.9rem 1rem}
.nt-new{background:var(--bg-elevated);border-color:var(--border-accent)}
.nt-lvl{font-size:1.1rem;line-height:1.4}
.nt-title{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem;font-weight:700;color:var(--text-primary);font-size:.92rem}
.nt-tag{font-size:.6rem;font-weight:800;background:var(--accent);color:#fff;border-radius:99px;padding:.1rem .45rem}
.nt-kind{font-size:.62rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em;margin-left:auto}
.nt-body{margin-top:.3rem;font-size:.85rem;color:var(--text-secondary);white-space:pre-wrap;overflow-wrap:anywhere}
.nt-foot{display:flex;justify-content:space-between;align-items:center;gap:.5rem;margin-top:.5rem;font-size:.68rem;color:var(--text-muted)}
.nt-link{color:var(--accent-light);font-weight:600;text-decoration:none}
.nt-link:hover{text-decoration:underline}
`;
