// Automatic checks of a project: how often the position, backlink and AI-answer checks run by themselves. Everything is off until chosen, and a monthly credit cap
// stops the spending: the checks pause with a reason when it is reached. Settings are read and saved through the project's auto-checks API.

"use client";

import { useCallback, useEffect, useState } from "react";

type Every = "off" | "daily" | "weekly" | "monthly";
interface Auto { ranks: Every; backlinks: Every; ai: Every; gsc: Every; monthlyCap: number; last: { ranks?: number; backlinks?: number; ai?: number; gsc?: number }; spent: { month: string; credits: number }; note: string }
interface View { auto: Auto; gscLinked: boolean; configured: boolean; maxCap: number; prices: { rank: number; backlinks: number; ai: number } }

const lab: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 700, marginBottom: 4 };
const day = (t?: number) => (t ? new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "never");

export function AutoChecksCard({ projectId }: { projectId: string }) {
  const [v, setV] = useState<View | null>(null);
  const [form, setForm] = useState<Pick<Auto, "ranks" | "backlinks" | "ai" | "gsc" | "monthlyCap"> | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/seo-geo/projects/${projectId}/auto-checks`, { cache: "no-store" });
      if (!r.ok) return;
      const j = (await r.json()) as View;
      setV(j); setForm({ ranks: j.auto.ranks, backlinks: j.auto.backlinks, ai: j.auto.ai, gsc: j.auto.gsc, monthlyCap: j.auto.monthlyCap });
    } catch { /* the card simply stays empty */ }
  }, [projectId]);
  // Loaded after the first paint, so the server and the browser render the same thing first.
  useEffect(() => { setV(null); setForm(null); setMsg(""); void load(); }, [load]);

  if (!v || !form) return null;
  const dirty = form.ranks !== v.auto.ranks || form.backlinks !== v.auto.backlinks || form.ai !== v.auto.ai || form.gsc !== v.auto.gsc || form.monthlyCap !== v.auto.monthlyCap;
  const anyOn = form.ranks !== "off" || form.backlinks !== "off" || form.ai !== "off";
  const used = v.auto.spent.month === new Date().toISOString().slice(0, 7) ? v.auto.spent.credits : 0;

  const save = async () => {
    setBusy(true); setMsg("");
    try {
      const r = await fetch(`/api/seo-geo/projects/${projectId}/auto-checks`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      const j = (await r.json().catch(() => ({}))) as Partial<View> & { error?: string };
      if (!r.ok) { setMsg(j.error ?? "Could not save."); return; }
      await load(); setMsg("Saved.");
    } catch { setMsg("Could not reach the server."); } finally { setBusy(false); }
  };
  const sel = (id: string, value: Every, set: (e: Every) => void, options: [Every, string][]) => (
    <select id={id} className="input" style={{ width: "100%", boxSizing: "border-box" }} value={value} onChange={(e) => set(e.target.value as Every)}>{options.map(([o, l]) => <option key={o} value={o}>{l}</option>)}</select>
  );

  return (
    <div className="card" style={{ display: "grid", gap: 10 }}>
      <div><strong>Automatic checks</strong><div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>Run the checks by themselves. Each one is charged to your credits like the button on its page. Off until you choose.</div></div>
      <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
        <div><label style={lab} htmlFor="ac-r">Google positions ({v.prices.rank} credit per keyword)</label>{sel("ac-r", form.ranks, (e) => setForm({ ...form, ranks: e }), [["off", "Off"], ["daily", "Every day"], ["weekly", "Every week"]])}</div>
        <div><label style={lab} htmlFor="ac-a">AI answers ({v.prices.ai} credit per answer)</label>{sel("ac-a", form.ai, (e) => setForm({ ...form, ai: e }), [["off", "Off"], ["weekly", "Every week"], ["monthly", "Every month"]])}</div>
        <div><label style={lab} htmlFor="ac-b">Backlinks ({v.prices.backlinks} credits)</label>{sel("ac-b", form.backlinks, (e) => setForm({ ...form, backlinks: e }), [["off", "Off"], ["monthly", "Every month"]])}</div>
        <div><label style={lab} htmlFor="ac-g">Search Console (free)</label>{sel("ac-g", form.gsc, (e) => setForm({ ...form, gsc: e }), [["off", "Off"], ["daily", "Every day"], ["weekly", "Every week"]])}</div>
        <div><label style={lab} htmlFor="ac-c">Most credits a month</label><input id="ac-c" className="input" type="number" min={1} max={v.maxCap} style={{ width: "100%", boxSizing: "border-box" }} value={form.monthlyCap} onChange={(e) => setForm({ ...form, monthlyCap: Number(e.target.value) || 1 })} /></div>
      </div>
      {anyOn && !v.configured ? <p role="status" style={{ margin: 0, fontSize: "0.8rem", color: "#B45309" }}>Ranking data is not connected yet, so nothing will run until DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD are set.</p> : null}
      <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
        Last run: positions {day(v.auto.last.ranks)} · AI answers {day(v.auto.last.ai)} · backlinks {day(v.auto.last.backlinks)} · Search Console {day(v.auto.last.gsc)}. Used this month: {used} of {v.auto.monthlyCap} credits.
      </div>
      {form.gsc !== "off" && !v.gscLinked ? <p role="status" style={{ margin: 0, fontSize: "0.8rem", color: "#B45309" }}>Read Search Console once by hand while signed in with Google; after that it carries on by itself.</p> : null}
      {v.auto.note ? <p role="status" style={{ margin: 0, fontSize: "0.82rem", fontWeight: 700, color: "#B45309" }}>{v.auto.note}</p> : null}
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <button type="button" className="btn btn-primary" disabled={busy || !dirty} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button>
        {msg ? <span role="status" style={{ fontSize: "0.8rem", fontWeight: 700 }}>{msg}</span> : null}
      </div>
    </div>
  );
}
