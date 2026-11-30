"use client";

import { useEffect, useState } from "react";
import type { KwRow, Plan } from "@/lib/seo-geo/keywords/plan";

const lab: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 700, marginBottom: 4 };
const full: React.CSSProperties = { width: "100%", boxSizing: "border-box" };
const hint: React.CSSProperties = { fontSize: "0.74rem", color: "var(--text-muted)", margin: 0 };
const QUESTION = /^(how|what|why|when|where|which|who|can|does|do|is|are|should|will)\b/i;

async function call<T>(url: string, method = "GET", body?: unknown): Promise<{ ok: boolean; error?: string; data: T }> {
  try {
    const r = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
    const j = (await r.json().catch(() => ({}))) as T & { error?: string };
    return { ok: r.ok, error: j.error, data: j };
  } catch { return { ok: false, error: "Could not reach the server.", data: {} as T }; }
}

export interface PickedKeyword { keyword: string; city: string; questions: string[] }

/** Money keyword generation inside Content Creation: find the searches worth writing for, then pick one to fill the form (the search, the place and the questions customers ask). */
export function MoneyPicker({ host, business, city: cityIn, onPick }: { host: string; business: string; city: string; onPick: (p: PickedKeyword) => void }) {
  const [open, setOpen] = useState(false);
  const [seeds, setSeeds] = useState("");
  const [city, setCity] = useState(cityIn);
  const [audience, setAudience] = useState("");
  const [useData, setUseData] = useState(false);
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  useEffect(() => { setCity((c) => c || cityIn); }, [cityIn]);
  useEffect(() => { if (open) void call<{ dataAvailable?: boolean }>("/api/seo-geo/keywords").then((r) => setAvailable(r.ok && r.data.dataAvailable === true)); }, [open]);

  const run = async () => {
    setErr(""); setBusy(true);
    const r = await call<{ plan?: Plan }>("/api/seo-geo/keywords", "POST", { host, business, seeds: seeds.split("\n"), city, audience, useData: useData && available });
    setBusy(false);
    if (!r.ok || !r.data.plan) { setErr(r.error ?? "Could not build the list."); return; }
    setPlan(r.data.plan);
  };
  // The questions customers ask about the same topic: the group's own question searches, and the long-tail questions that share its words.
  const questionsFor = (row: KwRow): string[] => {
    const group = plan?.clusters.find((c) => c.cluster === row.cluster)?.terms ?? [];
    const own = group.filter((t) => QUESTION.test(t));
    const more = (plan?.rows ?? []).filter((r) => QUESTION.test(r.term) && r.bucket === "longtail" && !own.includes(r.term) && row.cluster.split(" ").some((w) => w.length > 3 && r.term.includes(w)));
    return [...own, ...more.map((m) => m.term)].slice(0, 8).map((t) => t.charAt(0).toUpperCase() + t.slice(1) + "?");
  };

  if (!open) return <div className="card" style={{ marginBottom: "1rem", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}><div style={{ flex: 1, minWidth: 240 }}><strong>Not sure what to write about?</strong><p style={{ ...hint, marginTop: 2 }}>Generate money keywords: the searches where people are ready to buy or book, so the page you write can be found and quoted for them.</p></div><button type="button" className="btn btn-secondary" onClick={() => setOpen(true)}>Generate money keywords</button></div>;

  return (
    <div className="card" style={{ marginBottom: "1rem", display: "grid", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><strong>Money keyword generation</strong><button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>Close</button></div>
      <div><label style={lab} htmlFor="mp-seeds">What you sell, one per line</label><textarea id="mp-seeds" className="input" style={full} rows={3} value={seeds} onChange={(e) => setSeeds(e.target.value)} placeholder={"root canal treatment\ndental implants"} /></div>
      <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
        <div><label style={lab} htmlFor="mp-city">City or area</label><input id="mp-city" className="input" style={full} value={city} maxLength={60} onChange={(e) => setCity(e.target.value)} /></div>
        <div><label style={lab} htmlFor="mp-aud">Who you serve (optional)</label><input id="mp-aud" className="input" style={full} value={audience} maxLength={80} onChange={(e) => setAudience(e.target.value)} /></div>
      </div>
      <label style={{ display: "inline-flex", gap: 6, alignItems: "flex-start", fontSize: "0.82rem", opacity: available ? 1 : 0.6 }}><input type="checkbox" checked={useData && available} disabled={!available} onChange={(e) => setUseData(e.target.checked)} style={{ marginTop: 3 }} /><span>Measure volume, cost per click and difficulty (5 credits)<br /><span style={hint}>{available ? "Uses your keyword data account." : "No keyword data account is set up: you get ideas without measured volume."}</span></span></label>
      {err ? <p role="alert" style={{ margin: 0, color: "var(--danger, #EF4444)", fontSize: "0.82rem" }}>{err}</p> : null}
      <div><button type="button" className="btn btn-primary" disabled={busy || !seeds.trim()} onClick={() => void run()}>{busy ? "Working…" : "Generate"}</button></div>
      {plan ? (
        <div style={{ display: "grid", gap: 6 }}>
          {plan.notes.length ? <p style={hint}>{plan.notes[0]}</p> : null}
          {plan.money.length === 0 ? <p style={hint}>No buying or local searches found. Add more of what you sell, or your city.</p> : plan.money.slice(0, 12).map((r) => (
            <div key={r.term} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", borderTop: "1px solid var(--border)", paddingTop: 6, fontSize: "0.84rem" }}>
              <div style={{ flex: 1, minWidth: 200 }}><strong>{r.term}</strong><div style={hint}>{r.intent}{r.volume !== null ? ` · ${r.volume}/month` : " · volume not measured"}{r.score !== null ? ` · score ${r.score}` : ""}{r.page ? " · you have a page for this" : " · no page yet"}</div></div>
              <button type="button" className="btn btn-secondary" onClick={() => { onPick({ keyword: r.cluster === r.term ? r.term : r.cluster, city, questions: questionsFor(r) }); setOpen(false); }}>Write this page</button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
