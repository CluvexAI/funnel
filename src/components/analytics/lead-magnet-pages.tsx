"use client";

// Live traffic for the workspace's Lead Magnet pages: views from the public page beacon (server), leads from the pipeline (the lead's source page).
// Refreshes every 10 seconds while the tab is visible. Nothing here is a placeholder: a page with no visits shows zeros.

import { useEffect, useMemo, useState } from "react";
import { getFunnelsRaw, readMagnetList, subscribeFunnels } from "@/components/funnel/storage";
import { useCrm } from "@/components/pipeline/store";

interface ServerPage { slug: string; views: number; today: number; last7: number; last30: number; live: number; lastViewAt: number; daily: number[] }

const REFRESH_MS = 10_000;
const num = (n: number): string => n.toLocaleString("en-IN");

function ago(t: number, now: number): string {
  if (!t) return "No visits yet";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "Just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86_400)} d ago`;
}

function Trend({ daily }: { daily: number[] }) {
  const max = Math.max(1, ...daily);
  const w = 84, h = 24, step = w / (daily.length - 1 || 1);
  const pts = daily.map((v, i) => `${(i * step).toFixed(1)},${(h - 2 - (v / max) * (h - 4)).toFixed(1)}`).join(" ");
  const total = daily.reduce((a, b) => a + b, 0);
  return (
    <svg width={w} height={h} role="img" aria-label={`${total} views in the last 14 days`} style={{ display: "block" }}>
      <polyline points={pts} fill="none" stroke={total ? "var(--accent-light)" : "var(--border)"} strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function LeadMagnetPagesAnalytics() {
  const crm = useCrm();
  const [mounted, setMounted] = useState(false);
  const [data, setData] = useState<{ pages: ServerPage[]; now: number } | null>(null);
  const [error, setError] = useState("");
  const [names, setNames] = useState<Record<string, string>>({});

  // Browser-only data is read after mount so the first render matches the server's.
  useEffect(() => {
    const read = () => {
      const out: Record<string, string> = {};
      try {
        const map = JSON.parse(getFunnelsRaw() ?? "{}") as Record<string, { headline?: unknown } | null>;
        for (const [slug, st] of Object.entries(map && typeof map === "object" ? map : {})) out[slug] = typeof st?.headline === "string" && st.headline.trim() ? st.headline.trim() : slug;
      } catch { /* no saved pages */ }
      for (const m of readMagnetList().created) if (m.slug) out[m.slug] = m.title || out[m.slug] || m.slug;
      setNames(out);
    };
    read();
    setMounted(true);
    return subscribeFunnels(read);
  }, []);

  useEffect(() => {
    let stop = false;
    const pull = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const res = await fetch("/api/lead-magnets/analytics", { cache: "no-store" });
        const j = (await res.json().catch(() => null)) as { ok?: boolean; now?: number; pages?: ServerPage[]; error?: string } | null;
        if (stop) return;
        if (res.ok && j?.ok && Array.isArray(j.pages)) { setData({ pages: j.pages, now: j.now ?? Date.now() }); setError(""); }
        else setError(j?.error || "Live numbers are unavailable right now.");
      } catch { if (!stop) setError("Live numbers are unavailable right now."); }
    };
    void pull();
    const t = window.setInterval(pull, REFRESH_MS);
    const onVisible = () => { if (document.visibilityState === "visible") void pull(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { stop = true; window.clearInterval(t); document.removeEventListener("visibilitychange", onVisible); };
  }, []);

  const rows = useMemo(() => {
    const leadsBy = new Map<string, { all: number; last7: number }>();
    const weekAgo = (data?.now ?? 0) - 7 * 86_400_000;
    for (const l of crm.leads) {
      const m = /^\/?f\/([^/?#]+)/.exec(l.sourcePageId ?? "");
      if (!m) continue;
      const cur = leadsBy.get(m[1]) ?? { all: 0, last7: 0 };
      cur.all += 1;
      if (l.createdAt >= weekAgo) cur.last7 += 1;
      leadsBy.set(m[1], cur);
    }
    const server = new Map((data?.pages ?? []).map((p) => [p.slug, p]));
    const slugs = new Set<string>([...Object.keys(names), ...server.keys(), ...leadsBy.keys()]);
    return [...slugs].map((slug) => {
      const s = server.get(slug);
      const leads = leadsBy.get(slug) ?? { all: 0, last7: 0 };
      const views = s?.views ?? 0;
      return { slug, title: names[slug] ?? slug, views, today: s?.today ?? 0, last7: s?.last7 ?? 0, live: s?.live ?? 0, lastViewAt: s?.lastViewAt ?? 0, daily: s?.daily ?? new Array<number>(14).fill(0), leads: leads.all, leads7: leads.last7, cvr: views > 0 ? Math.min(100, (leads.all / views) * 100) : null };
    }).sort((a, b) => b.live - a.live || b.lastViewAt - a.lastViewAt || b.leads - a.leads || a.title.localeCompare(b.title));
  }, [crm.leads, data, names]);

  const totals = useMemo(() => rows.reduce((t, r) => ({ views: t.views + r.views, today: t.today + r.today, live: t.live + r.live, leads: t.leads + r.leads }), { views: 0, today: 0, live: 0, leads: 0 }), [rows]);
  const now = data?.now ?? 0;
  const th = { textAlign: "left" as const, padding: "0.625rem", color: "var(--text-muted)", fontWeight: 600, fontSize: "0.72rem", textTransform: "uppercase" as const, letterSpacing: "0.06em" };
  const td = { padding: "0.625rem" };

  return (
    <div className="card animate-fade-up animate-delay-300" style={{ marginTop: "1.25rem" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap", marginBottom: "1rem" }}>
        <div>
          <h2 style={{ fontSize: "0.9375rem", fontWeight: 700 }}>Lead Magnet pages — live</h2>
          <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: "0.15rem" }}>
            Views are counted when a visitor opens a published page (once per visitor every 30 minutes; your own previews don&apos;t count). Leads come from your pipeline. Updates every 10 seconds.
          </p>
        </div>
        <span style={{ fontSize: "0.75rem", fontWeight: 600, color: totals.live ? "var(--success, #22c55e)" : "var(--text-muted)" }} aria-live="polite">
          ● {mounted ? `${num(totals.live)} viewing now` : "…"}
        </span>
      </div>

      {error ? <p role="status" style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: "0.75rem" }}>{error}</p> : null}

      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8125rem" }}>
          <thead>
            <tr style={{ borderBottom: "1px solid var(--border)" }}>
              {["Page", "Live", "Today", "7 days", "Total views", "Leads", "CVR", "14-day trend", "Last visit"].map((h) => <th key={h} style={th}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {mounted && rows.length === 0 ? (
              <tr><td colSpan={9} style={{ ...td, color: "var(--text-muted)" }}>No Lead Magnet pages yet. Publish one from Lead Magnets and its visits will show here.</td></tr>
            ) : null}
            {rows.map((r) => (
              <tr key={r.slug} style={{ borderBottom: "1px solid var(--border)" }}>
                <td style={td}>
                  <div style={{ fontWeight: 600 }}>{r.title}</div>
                  <a href={`/f/${r.slug}`} target="_blank" rel="noopener noreferrer" style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>/f/{r.slug}</a>
                </td>
                <td style={{ ...td, color: r.live ? "var(--success, #22c55e)" : "var(--text-muted)", fontWeight: 600 }}>{num(r.live)}</td>
                <td style={td}>{num(r.today)}</td>
                <td style={td}>{num(r.last7)}</td>
                <td style={td}>{num(r.views)}</td>
                <td style={td}>{num(r.leads)}{r.leads7 ? <span style={{ color: "var(--text-muted)", fontSize: "0.72rem" }}> (+{num(r.leads7)} this week)</span> : null}</td>
                <td style={td}>{r.cvr === null ? "—" : `${r.cvr.toFixed(1)}%`}</td>
                <td style={td}><Trend daily={r.daily} /></td>
                <td style={{ ...td, color: "var(--text-muted)" }}>{mounted ? ago(r.lastViewAt, now || Date.now()) : "…"}</td>
              </tr>
            ))}
          </tbody>
          {mounted && rows.length > 0 ? (
            <tfoot>
              <tr>
                <td style={{ ...td, fontWeight: 700 }}>All pages</td>
                <td style={{ ...td, fontWeight: 700 }}>{num(totals.live)}</td>
                <td style={{ ...td, fontWeight: 700 }}>{num(totals.today)}</td>
                <td style={td} />
                <td style={{ ...td, fontWeight: 700 }}>{num(totals.views)}</td>
                <td style={{ ...td, fontWeight: 700 }}>{num(totals.leads)}</td>
                <td style={{ ...td, fontWeight: 700 }}>{totals.views > 0 ? `${Math.min(100, (totals.leads / totals.views) * 100).toFixed(1)}%` : "—"}</td>
                <td style={td} colSpan={2} />
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
    </div>
  );
}
