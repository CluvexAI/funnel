"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { KIT_KINDS, type KitKind, type RankKit } from "@/lib/seo-geo/rank-kit/build";

interface Money { term: string; intent: string; bucket: string; page: string; action: string }
const lab: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 700, marginBottom: 4 };
const full: React.CSSProperties = { width: "100%", boxSizing: "border-box" };
const hint: React.CSSProperties = { fontSize: "0.74rem", color: "var(--text-muted)", margin: 0 };
const KIND_LABEL: Record<KitKind, string> = { service: "Service or product page", local: "Local page (a service in a place)", guide: "Guide or blog article", comparison: "Comparison page" };
const STATUS: Record<string, [string, string]> = { good: ["Good length", "#16A34A"], short: ["Short", "#EAB308"], long: ["Too long", "#EF4444"] };

async function call<T>(body: unknown): Promise<{ ok: boolean; error?: string; data: T }> {
  try {
    const r = await fetch("/api/seo-geo/rank-kit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
    const j = (await r.json().catch(() => ({}))) as T & { error?: string };
    return { ok: r.ok, error: j.error, data: j };
  } catch { return { ok: false, error: "Could not reach the server.", data: {} as T }; }
}

/** Generates the money keyword and the copy that affects ranking: title, headline, sub-headline, meta title, meta description and the other on-page parameters. */
export function RankGenerator() {
  const params = useSearchParams();
  const [mounted, setMounted] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [business, setBusiness] = useState("");
  const [city, setCity] = useState("");
  const [audience, setAudience] = useState("");
  const [kind, setKind] = useState<KitKind>("local");
  const [facts, setFacts] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [questions, setQuestions] = useState("");
  const [seeds, setSeeds] = useState("");
  const [kit, setKit] = useState<RankKit | null>(null);
  const [money, setMoney] = useState<Money[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    setMounted(true);
    const q = params;
    const host = (q.get("business") ?? "").trim();
    if (host) setBusiness(host.slice(0, 80));
    if (q.get("keyword")) setKeyword((q.get("keyword") ?? "").slice(0, 80));
    if (q.get("city")) setCity((q.get("city") ?? "").slice(0, 60));
  }, [params]);
  const flash = (t: string) => { setMsg(t); window.setTimeout(() => setMsg(""), 2500); };
  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); flash("Copied."); } catch { setErr("Copy is blocked in this browser: select the text and copy it."); } };
  const body = (extra: Record<string, unknown> = {}) => ({ keyword, business, city, audience, kind, facts: facts.split("\n"), phone, email, questions: questions.split("\n"), seeds: seeds.split("\n"), host: /\./.test(business) ? business : "", ...extra });

  const generate = async (k = keyword) => {
    setErr(""); setBusy(true);
    const r = await call<{ kit?: RankKit; money?: Money[]; notes?: string[] }>({ ...body(), keyword: k });
    setBusy(false);
    if (!r.ok || !r.data.kit) { setErr(r.error ?? "Could not build the kit."); return; }
    setKit(r.data.kit); setMoney(r.data.money ?? []); setNotes([...(r.data.kit.notes ?? []), ...(r.data.notes ?? [])]); setPicks({});
  };
  const exportMd = async () => {
    const r = await call<{ text?: string; name?: string }>(body({ format: "md", picks }));
    if (!r.ok || !r.data.text) { setErr(r.error ?? "Could not export."); return; }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([r.data.text], { type: "text/markdown" }));
    a.download = r.data.name ?? "ranking-copy.md"; a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  if (!mounted) return null;
  return (
    <div style={{ maxWidth: 940 }}>
      <div className="page-header">
        <Link href="/seo-geo" style={{ display: "inline-flex", fontSize: "0.82rem", color: "var(--text-secondary)", textDecoration: "none", marginBottom: 8 }}>← Back to SEO, AEO &amp; GEO Optimizer</Link>
        <h1 className="page-title">Keyword and ranking copy generator</h1>
        <p className="page-subtitle">Give the search you want to win and your facts. Get money keywords and ready-to-use options for the title, headline, sub-headline, meta title, meta description and the other on-page parameters that affect ranking. Only your facts are used: a price or proof point appears only if you give one.</p>
      </div>
      {msg ? <p role="status" style={{ fontSize: "0.84rem" }}>{msg}</p> : null}

      <div className="card" style={{ display: "grid", gap: 10, marginBottom: "1rem" }}>
        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
          <div><label style={lab} htmlFor="rg-kw">Money keyword (what you sell)</label><input id="rg-kw" className="input" style={full} maxLength={80} value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="root canal treatment" /></div>
          <div><label style={lab} htmlFor="rg-biz">Business name (or website)</label><input id="rg-biz" className="input" style={full} maxLength={80} value={business} onChange={(e) => setBusiness(e.target.value)} /></div>
          <div><label style={lab} htmlFor="rg-city">City or area</label><input id="rg-city" className="input" style={full} maxLength={60} value={city} onChange={(e) => setCity(e.target.value)} /></div>
          <div><label style={lab} htmlFor="rg-aud">Who you serve (optional)</label><input id="rg-aud" className="input" style={full} maxLength={80} value={audience} onChange={(e) => setAudience(e.target.value)} /></div>
          <div><label style={lab} htmlFor="rg-kind">Kind of page</label><select id="rg-kind" className="input" style={full} value={kind} onChange={(e) => setKind(e.target.value as KitKind)}>{KIT_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></div>
          <div><label style={lab} htmlFor="rg-phone">Phone (optional)</label><input id="rg-phone" className="input" style={full} maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
        </div>
        <div><label style={lab} htmlFor="rg-facts">Your facts, one per line</label><textarea id="rg-facts" className="input" style={full} rows={5} value={facts} onChange={(e) => setFacts(e.target.value)} placeholder={"price: from 4,500 rupees\nproof: Treated over 2,000 patients since 2012\nstep: Book by phone\ninclude: X-ray and one follow-up visit"} /><p style={hint}>Start a line with price:, proof:, step:, include:, area: or hours: so it is used in the right place.</p></div>
        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
          <div><label style={lab} htmlFor="rg-q">Questions customers ask (optional)</label><textarea id="rg-q" className="input" style={full} rows={3} value={questions} onChange={(e) => setQuestions(e.target.value)} /></div>
          <div><label style={lab} htmlFor="rg-seeds">Other things you sell, for more money keywords (optional)</label><textarea id="rg-seeds" className="input" style={full} rows={3} value={seeds} onChange={(e) => setSeeds(e.target.value)} /></div>
        </div>
        {err ? <p role="alert" style={{ margin: 0, color: "var(--danger, #EF4444)", fontSize: "0.82rem" }}>{err}</p> : null}
        <div><button type="button" className="btn btn-primary" disabled={busy || keyword.trim().length < 3 || !business.trim()} onClick={() => void generate()}>{busy ? "Working…" : "Generate"}</button></div>
      </div>

      {kit ? (
        <div style={{ display: "grid", gap: 12 }}>
          {notes.length ? <ul style={{ margin: 0, paddingLeft: "1.2rem", fontSize: "0.8rem", color: "var(--text-secondary)" }}>{notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}

          <div className="card" style={{ display: "grid", gap: 6 }}>
            <strong>Money keywords</strong>
            <p style={hint}>Searches where people are ready to buy or book. These are ideas built from what you sell: their volume is not measured here. Choose one to rebuild the copy for it.</p>
            {money.map((m) => <div key={m.term} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontSize: "0.84rem", borderTop: "1px solid var(--border)", paddingTop: 6 }}><div style={{ flex: 1, minWidth: 200 }}><strong>{m.term}</strong><div style={hint}>{m.intent}{m.page ? ` · page: ${m.page}` : " · no page yet"}</div></div><button type="button" className="btn btn-secondary" onClick={() => { setKeyword(m.term); void generate(m.term); }}>Use this</button><button type="button" className="btn btn-ghost" onClick={() => void copy(m.term)}>Copy</button></div>)}
          </div>

          {kit.fields.map((f) => (
            <div key={f.id} className="card" style={{ display: "grid", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}><strong>{f.label}</strong>{f.limit ? <span style={hint}>{f.min ? `${f.min} to ` : "up to "}{f.limit} characters</span> : null}</div>
              <p style={hint}>{f.why}</p>
              {f.options.length === 0 ? <p style={{ ...hint, color: "#B45309" }}>Needs more details: {f.needs}</p> : f.options.map((o) => {
                const chosen = (picks[f.id] ?? f.options[0].text) === o.text;
                const st = STATUS[o.status];
                return (
                  <div key={o.text} style={{ display: "flex", gap: 8, alignItems: "flex-start", border: `1px solid ${chosen ? "var(--accent)" : "var(--border)"}`, borderRadius: 8, padding: "0.45rem 0.6rem" }}>
                    <input type="radio" name={`pick-${f.id}`} aria-label={`Choose: ${o.text}`} checked={chosen} onChange={() => setPicks((p) => ({ ...p, [f.id]: o.text }))} style={{ marginTop: 4 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: "0.88rem", overflowWrap: "anywhere" }}>{o.text}</div>
                      <div style={{ fontSize: "0.7rem", display: "flex", gap: 10, flexWrap: "wrap" }}><span style={{ color: st[1] }}>{o.length}/{o.limit} · {st[0]}{o.note && o.status !== "good" ? ` (${o.note})` : ""}</span>{f.id !== "cta" ? <span style={{ color: o.keyword ? "#16A34A" : "var(--text-muted)" }}>{o.keyword ? "Names the search" : "Does not name the search"}</span> : null}</div>
                    </div>
                    <button type="button" className="btn btn-ghost" onClick={() => void copy(o.text)}>Copy</button>
                  </div>
                );
              })}
            </div>
          ))}

          <div className="card" style={{ display: "grid", gap: 4 }}>
            <strong>Structured data: {kit.schema.type}</strong>
            <p style={{ ...hint, fontSize: "0.8rem" }}>{kit.schema.why}</p>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-primary" onClick={() => void exportMd()}>Download as Markdown</button>
            <Link className="btn btn-secondary" href={`/seo-geo/content?${new URLSearchParams({ business, keyword, city, questions: questions }).toString()}`}>Write the full page in Content Creation</Link>
            <Link className="btn btn-secondary" href={`/seo-geo/pages?${new URLSearchParams({ business, keyword }).toString()}`}>Check an existing page for this keyword</Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
