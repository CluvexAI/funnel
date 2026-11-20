"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Extras, Keyword } from "@/lib/seo-geo/playbook/extras";
import type { KwRow, Plan } from "@/lib/seo-geo/keywords/plan";

const lab: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 700, marginBottom: 4 };
const full: React.CSSProperties = { width: "100%", boxSizing: "border-box" };
const hint: React.CSSProperties = { fontSize: "0.74rem", color: "var(--text-muted)", margin: 0 };
const ACTION: Record<KwRow["action"], string> = { optimise: "Optimise the page", create: "Create a page", faq: "Add to the FAQ" };
const BUCKET: Record<KwRow["bucket"], string> = { money: "Money", longtail: "Long-tail question", support: "Support topic", brand: "Brand", comparison: "Comparison" };
const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 10).padEnd(8, "0")}`;

async function call<T>(url: string, method = "GET", body?: unknown): Promise<{ ok: boolean; error?: string; data: T }> {
  try {
    const r = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
    const j = (await r.json().catch(() => ({}))) as T & { error?: string };
    return { ok: r.ok, error: j.error, data: j };
  } catch { return { ok: false, error: "Could not reach the server.", data: {} as T }; }
}
const download = (name: string, text: string, type: string) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

/** Money keyword planner: ideas from your services, place and audience, with measured volumes when a keyword data account is set up. */
export function MoneyKeywords({ host, d, onSave }: { host: string; d: Extras; onSave: <K extends keyof Extras>(k: K, v: Extras[K]) => Promise<void> }) {
  const [seeds, setSeeds] = useState("");
  const [city, setCity] = useState(d.brief.where);
  const [audience, setAudience] = useState(d.brief.whom);
  const [useData, setUseData] = useState(false);
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [pick, setPick] = useState<Set<string>>(new Set());
  useEffect(() => { void call<{ dataAvailable?: boolean }>("/api/seo-geo/keywords").then((r) => setAvailable(r.ok && r.data.dataAvailable === true)); }, []);
  const flash = (t: string) => { setMsg(t); window.setTimeout(() => setMsg(""), 3000); };
  const body = (format?: string) => ({ host, seeds: seeds.split("\n"), services: d.brief.category ? [d.brief.category] : [], city, audience, useData, format });

  const run = async () => {
    setErr(""); setBusy(true);
    const r = await call<{ plan?: Plan }>("/api/seo-geo/keywords", "POST", body());
    setBusy(false);
    if (!r.ok || !r.data.plan) { setErr(r.error ?? "Could not build the plan."); return; }
    setPlan(r.data.plan); setPick(new Set(r.data.plan.money.slice(0, 10).map((x) => x.term)));
  };
  const exportAs = async (format: "csv" | "md") => {
    const r = await call<{ text?: string; name?: string }>("/api/seo-geo/keywords", "POST", body(format));
    if (!r.ok || !r.data.text) { setErr(r.error ?? "Could not export."); return; }
    download(r.data.name ?? `keywords.${format}`, r.data.text, format === "csv" ? "text/csv" : "text/markdown");
  };
  const addToList = () => {
    if (!plan) return;
    const chosen = plan.rows.filter((r) => pick.has(r.term) && !d.keywords.some((k) => k.term.toLowerCase() === r.term));
    const add: Keyword[] = chosen.map((r) => ({ id: uid("kw"), term: r.term, intent: r.intent === "transactional" || r.intent === "local" ? "buying" : r.intent === "commercial" ? "comparing" : "learning", volume: r.volume, page: r.page ? new URL(r.page, "https://x").pathname : "", note: r.action === "create" ? "Needs a page" : "" }));
    void onSave("keywords", [...d.keywords, ...add].slice(0, 80)); flash(`${add.length} added to your keyword list.`);
  };
  const addQuestions = () => {
    if (!plan) return;
    const qs = plan.rows.filter((r) => r.bucket === "longtail" && /^(how|what|why|when|where|which|who|can|does|do|is|are|should|will)\b/i.test(r.term) && !d.prompts.some((p) => p.q.toLowerCase() === r.term)).slice(0, 10);
    void onSave("prompts", [...d.prompts, ...qs.map((r) => ({ id: uid("pr"), q: r.term.charAt(0).toUpperCase() + r.term.slice(1) + "?", tag: (r.intent === "transactional" ? "price" : "discovery") as "price" | "discovery" }))].slice(0, 30)); flash(`${qs.length} questions added to the AI tracker.`);
  };
  const toggle = (t: string) => setPick((s) => { const n = new Set(s); if (n.has(t)) n.delete(t); else n.add(t); return n; });
  const row = (r: KwRow) => (
    <tr key={r.term} style={{ borderTop: "1px solid var(--border)" }}>
      <td style={{ padding: "6px 4px" }}><input type="checkbox" aria-label={`Pick ${r.term}`} checked={pick.has(r.term)} onChange={() => toggle(r.term)} /></td>
      <td style={{ padding: "6px 4px", overflowWrap: "anywhere" }}><strong>{r.term}</strong><div style={hint}>{r.intent}{r.measured ? "" : " · idea: volume not measured"}</div></td>
      <td style={{ padding: "6px 4px", textAlign: "right" }}>{r.volume ?? "–"}</td>
      <td style={{ padding: "6px 4px", textAlign: "right" }}>{r.cpc === null ? "–" : r.cpc.toFixed(2)}</td>
      <td style={{ padding: "6px 4px", textAlign: "right" }}>{r.difficulty ?? "–"}</td>
      <td style={{ padding: "6px 4px", textAlign: "right", fontWeight: 700 }}>{r.score ?? "–"}</td>
      <td style={{ padding: "6px 4px" }}>{ACTION[r.action]}{r.page ? <div style={hint}>{r.page}</div> : null}</td>
    </tr>
  );
  const head = (
    <thead><tr style={{ fontSize: "0.7rem", color: "var(--text-muted)", textAlign: "left" }}><th /><th>Search</th><th style={{ textAlign: "right" }}>Volume</th><th style={{ textAlign: "right" }}>CPC</th><th style={{ textAlign: "right" }}>Difficulty</th><th style={{ textAlign: "right" }}>Score</th><th>What to do</th></tr></thead>
  );

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="card" style={{ display: "grid", gap: 10 }}>
        <strong>Find your money keywords</strong>
        <p style={hint}>A money keyword is a search where the person is ready to buy or book. Enter what you sell; we build the searches around your place and audience, group them into one page per topic and map them to your pages. Filling in the <Link href={`/seo-geo/toolkit?tab=brand&host=${encodeURIComponent(host)}`}>brand brief</Link> improves the ideas.</p>
        <div><label style={lab} htmlFor="mk-seeds">What you sell: services or products, one per line (3 to 10)</label><textarea id="mk-seeds" className="input" style={full} rows={4} value={seeds} onChange={(e) => setSeeds(e.target.value)} placeholder={"root canal treatment\ndental implants"} /></div>
        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
          <div><label style={lab} htmlFor="mk-city">City or area</label><input id="mk-city" className="input" style={full} value={city} maxLength={60} onChange={(e) => setCity(e.target.value)} /></div>
          <div><label style={lab} htmlFor="mk-aud">Who you serve (optional)</label><input id="mk-aud" className="input" style={full} value={audience} maxLength={80} onChange={(e) => setAudience(e.target.value)} /></div>
        </div>
        <label style={{ display: "inline-flex", gap: 6, alignItems: "flex-start", fontSize: "0.82rem", opacity: available ? 1 : 0.6 }}>
          <input type="checkbox" checked={useData && available} disabled={!available} onChange={(e) => setUseData(e.target.checked)} style={{ marginTop: 3 }} />
          <span>Add measured volume, cost per click and difficulty (5 credits)<br /><span style={hint}>{available ? "Looks up your first three services in a keyword data service for your market. Results are saved for a week." : "No keyword data account is set up, so you get ideas only: their volume is not measured and nothing is ranked."}</span></span>
        </label>
        {err ? <p role="alert" style={{ margin: 0, color: "var(--danger, #EF4444)", fontSize: "0.82rem" }}>{err}</p> : null}
        <div><button type="button" className="btn btn-primary" disabled={busy || !seeds.trim()} onClick={() => void run()}>{busy ? "Working…" : `Generate the plan${useData && available ? " (5 credits)" : ""}`}</button></div>
      </div>

      {msg ? <p role="status" style={{ margin: 0, fontSize: "0.84rem" }}>{msg}</p> : null}
      {plan ? (
        <>
          {plan.notes.length ? <ul style={{ margin: 0, paddingLeft: "1.2rem", fontSize: "0.8rem", color: "var(--text-secondary)" }}>{plan.notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
          <div className="card" style={{ display: "grid", gap: 8, overflowX: "auto" }}>
            <strong>Money searches {plan.measured ? "(best score first)" : "(ideas, not ranked)"}</strong>
            {plan.money.length ? <table style={{ borderCollapse: "collapse", fontSize: "0.8rem", minWidth: 640 }}>{head}<tbody>{plan.money.map(row)}</tbody></table> : <p style={hint}>No buying or local searches found. Add more of what you sell, or your city.</p>}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="btn btn-primary" disabled={pick.size === 0} onClick={addToList}>Add {pick.size} picked to my keyword list</button>
              <button type="button" className="btn btn-secondary" onClick={addQuestions}>Send questions to the AI tracker</button>
              <button type="button" className="btn btn-secondary" onClick={() => void exportAs("csv")}>Export CSV</button>
              <button type="button" className="btn btn-secondary" onClick={() => void exportAs("md")}>Export Markdown</button>
            </div>
          </div>
          <div className="card" style={{ display: "grid", gap: 6 }}>
            <strong>One page per topic</strong>
            <p style={hint}>Searches that mean the same thing are grouped: one page answers them all. Two pages for one topic compete with each other.</p>
            {plan.clusters.slice(0, 20).map((c) => (
              <div key={c.cluster} style={{ fontSize: "0.82rem", display: "grid", gap: 2, borderTop: "1px solid var(--border)", paddingTop: 6 }}>
                <div><strong>{c.cluster}</strong> <span style={hint}>{c.terms.length} search{c.terms.length === 1 ? "" : "es"} · {ACTION[c.action]}{c.page ? `: ${c.page}` : ""}</span></div>
                {c.competing.length ? <div style={{ color: "#B45309" }}>Competing pages: {c.competing.join(", ")}</div> : null}
                {c.action === "create" ? <div><Link href={`/seo-geo/content?${new URLSearchParams({ business: host, keyword: c.cluster, city, questions: c.terms.filter((t) => /^(how|what|why|when|where|which|who|can|does|do|is|are|should|will)\b/i.test(t)).slice(0, 8).join("\n") }).toString()}`}>Write this page</Link></div> : c.page ? <div><Link href={`/seo-geo/pages?${new URLSearchParams({ url: c.page, keyword: c.cluster, business: host }).toString()}`}>Check this page</Link></div> : null}
              </div>
            ))}
          </div>
          <details className="card"><summary style={{ cursor: "pointer", fontWeight: 700 }}>All {plan.rows.length} searches</summary>
            <div style={{ overflowX: "auto", marginTop: 8 }}><table style={{ borderCollapse: "collapse", fontSize: "0.8rem", minWidth: 640 }}>{head}<tbody>{plan.rows.map((r) => <tr key={r.term} style={{ borderTop: "1px solid var(--border)" }}><td style={{ padding: "5px 4px" }}><input type="checkbox" aria-label={`Pick ${r.term}`} checked={pick.has(r.term)} onChange={() => toggle(r.term)} /></td><td style={{ padding: "5px 4px", overflowWrap: "anywhere" }}>{r.term}<div style={hint}>{BUCKET[r.bucket]} · {r.intent}</div></td><td style={{ padding: "5px 4px", textAlign: "right" }}>{r.volume ?? "–"}</td><td style={{ padding: "5px 4px", textAlign: "right" }}>{r.cpc === null ? "–" : r.cpc.toFixed(2)}</td><td style={{ padding: "5px 4px", textAlign: "right" }}>{r.difficulty ?? "–"}</td><td style={{ padding: "5px 4px", textAlign: "right" }}>{r.score ?? "–"}</td><td style={{ padding: "5px 4px" }}>{ACTION[r.action]}</td></tr>)}</tbody></table></div>
          </details>
        </>
      ) : null}
    </div>
  );
}
