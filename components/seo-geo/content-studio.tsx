"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { aiVisibility, scoreContent } from "@/lib/seo-geo/content/score";
import { toHead, toHtml, toMarkdown } from "@/lib/seo-geo/content/render";
import { CONTENT_KINDS, CONTENT_KIND_LABEL, EMPTY_INPUT, TONES, type ContentDraft, type ContentInput, type SavedContent } from "@/lib/seo-geo/content/types";
import { Modal } from "@/components/websites/modal";
import { AddToSite } from "./add-to-site";
import { MoneyPicker } from "./money-picker";
import { scoreColour } from "./seo-home";

interface Row { id: string; updatedAt: number; kind: ContentInput["kind"]; keyword: string; business: string; h1: string; engine: string; score: number }

const lab: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 700, marginBottom: 4 };
const hint: React.CSSProperties = { fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 3 };
const full: React.CSSProperties = { width: "100%", boxSizing: "border-box" };
const warnBorder = (s: string): React.CSSProperties => (s.includes("[NEEDS:") ? { borderColor: "#F97316", boxShadow: "0 0 0 1px #F97316" } : {});
const tabBtn = (on: boolean): React.CSSProperties => ({ padding: "0.35rem 0.85rem", borderRadius: 999, fontSize: "0.78rem", fontWeight: 700, cursor: "pointer", background: on ? "var(--bg-elevated)" : "transparent", color: "var(--text-primary)", border: on ? "1.5px solid var(--accent)" : "1px solid var(--border)" });
const when = (t: number) => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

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
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

/** Content Creation: write a page or article that AI engines can quote, from facts the owner gives. Nothing is invented: a missing fact is a [NEEDS] gap to fill. */
export function ContentStudio() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [input, setInput] = useState<ContentInput>(EMPTY_INPUT);
  const [factsText, setFactsText] = useState("");
  const [qText, setQText] = useState("");
  const [useAi, setUseAi] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [cur, setCur] = useState<SavedContent | null>(null);
  const [draft, setDraft] = useState<ContentDraft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState<"edit" | "markdown" | "html" | "head">("edit");
  const [deleting, setDeleting] = useState<Row | null>(null);

  const loadRows = async () => { const r = await call<{ items?: Row[] }>("/api/seo-geo/content"); setRows(r.ok && r.data.items ? r.data.items : []); };
  useEffect(() => {
    void loadRows();
    try {
      // From the report or the Page Optimizer: the business, the search, the place and the questions the page is missing.
      const q = new URLSearchParams(window.location.search);
      const business = q.get("business"), keyword = q.get("keyword"), city = q.get("city"), qs = q.get("questions");
      setInput((x) => ({ ...x, ...(business ? { business: business.slice(0, 80) } : {}), ...(keyword ? { keyword: keyword.slice(0, 80) } : {}), ...(city ? { city: city.slice(0, 60) } : {}) }));
      if (qs) setQText(qs.split("\n").map((s) => s.trim().slice(0, 140)).filter(Boolean).slice(0, 15).join("\n"));
    } catch { /* no query */ }
  }, []);

  const result = useMemo(() => (cur && draft ? scoreContent(draft, cur.input) : null), [cur, draft]);
  const vis = useMemo(() => (cur && draft ? aiVisibility(draft, cur.input) : null), [cur, draft]);
  const flash = (m: string) => { setNote(m); window.setTimeout(() => setNote(""), 3500); };
  const set = <K extends keyof ContentInput>(k: K, v: ContentInput[K]) => setInput((x) => ({ ...x, [k]: v }));
  const edit = (patch: Partial<ContentDraft>) => { setDraft((d) => (d ? { ...d, ...patch } : d)); setDirty(true); };

  const open = (item: SavedContent) => { setCur(item); setDraft(item.draft); setDirty(false); setTab("edit"); setErr(""); };
  const generate = async () => {
    setErr(""); setBusy("gen");
    const r = await call<{ item?: SavedContent; note?: string }>("/api/seo-geo/content", "POST", { input: { ...input, facts: factsText.split("\n"), questions: qText.split("\n") }, useAi });
    setBusy("");
    if (!r.ok || !r.data.item) { setErr(r.error ?? "Could not write the page."); return; }
    open(r.data.item); void loadRows();
    if (r.data.note) flash(r.data.note);
  };
  const save = async () => {
    if (!cur || !draft) return;
    setBusy("save");
    const r = await call<{ item?: SavedContent }>(`/api/seo-geo/content/${cur.id}`, "PUT", { draft });
    setBusy("");
    if (r.ok && r.data.item) { setCur(r.data.item); setDirty(false); flash("Saved."); void loadRows(); } else flash(r.error ?? "Could not save.");
  };
  const remove = async (row: Row) => { await call(`/api/seo-geo/content/${row.id}`, "DELETE"); setDeleting(null); if (cur?.id === row.id) { setCur(null); setDraft(null); } await loadRows(); };
  const openRow = async (row: Row) => { const r = await call<{ item?: SavedContent }>(`/api/seo-geo/content/${row.id}`); if (r.ok && r.data.item) open(r.data.item); };
  const copy = (text: string, ok: string) => navigator.clipboard.writeText(text).then(() => flash(ok), () => flash("Could not copy automatically. Select the text and copy it."));

  const out = cur && draft ? { markdown: toMarkdown(draft), html: toHtml(draft), head: toHead(draft, cur.input) } : null;
  const setSection = (n: number, patch: Partial<ContentDraft["sections"][number]>) => draft && edit({ sections: draft.sections.map((s, i) => (i === n ? { ...s, ...patch } : s)) });
  const setFaq = (n: number, patch: Partial<ContentDraft["faqs"][number]>) => draft && edit({ faqs: draft.faqs.map((s, i) => (i === n ? { ...s, ...patch } : s)) });

  return (
    <div>
      <div className="page-header">
        <Link href="/seo-geo" style={{ display: "inline-flex", fontSize: "0.82rem", color: "var(--text-secondary)", textDecoration: "none", marginBottom: 8 }}>← Back to SEO, AEO &amp; GEO Optimizer</Link>
        <h1 className="page-title">Content Creation</h1>
        <p className="page-subtitle">Write a page or article that search and AI can quote: the answer first, headings that are questions, real facts, an FAQ and structured data. You give the facts; nothing is made up.</p>
      </div>
      {note ? <p role="status" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 8, padding: "0.5rem 0.8rem", fontSize: "0.82rem" }}>{note}</p> : null}

      {!cur || !draft ? (
        <MoneyPicker
          host={/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(input.business.trim()) ? input.business.trim().toLowerCase().replace(/^www\./, "") : ""}
          business={input.business} city={input.city}
          onPick={(p) => { setInput((x) => ({ ...x, keyword: p.keyword.slice(0, 80), city: p.city || x.city })); setQText(p.questions.join("\n")); flash("Money keyword chosen: check the form below, add your facts and write the page."); }}
        />
      ) : null}
      {!cur || !draft ? (
        <div className="card" style={{ display: "grid", gap: "0.9rem", marginBottom: "1.2rem" }}>
          <div role="radiogroup" aria-label="What to write" style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
            {CONTENT_KINDS.map((k) => (
              <label key={k} style={{ display: "flex", gap: 8, padding: "0.55rem 0.7rem", borderRadius: 10, cursor: "pointer", border: input.kind === k ? "1.5px solid var(--accent)" : "1px solid var(--border)" }}>
                <input type="radio" name="ct-kind" checked={input.kind === k} onChange={() => set("kind", k)} />
                <span><strong style={{ fontSize: "0.84rem" }}>{CONTENT_KIND_LABEL[k].name}</strong><br /><span style={{ fontSize: "0.74rem", color: "var(--text-secondary)" }}>{CONTENT_KIND_LABEL[k].text}</span></span>
              </label>
            ))}
          </div>
          <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
            <div><label style={lab} htmlFor="ct-kw">The search this page is for</label><input id="ct-kw" className="input" style={full} maxLength={80} placeholder="e.g. root canal treatment" value={input.keyword} onChange={(e) => set("keyword", e.target.value)} /></div>
            <div><label style={lab} htmlFor="ct-biz">Business name</label><input id="ct-biz" className="input" style={full} maxLength={80} value={input.business} onChange={(e) => set("business", e.target.value)} /></div>
            <div><label style={lab} htmlFor="ct-city">City or area</label><input id="ct-city" className="input" style={full} maxLength={60} placeholder="e.g. Pune" value={input.city} onChange={(e) => set("city", e.target.value)} /></div>
            <div><label style={lab} htmlFor="ct-aud">Who it is for</label><input id="ct-aud" className="input" style={full} maxLength={80} placeholder="e.g. families" value={input.audience} onChange={(e) => set("audience", e.target.value)} /></div>
            <div><label style={lab} htmlFor="ct-phone">Phone (for the call to action)</label><input id="ct-phone" className="input" style={full} value={input.phone} onChange={(e) => set("phone", e.target.value)} /></div>
            <div><label style={lab} htmlFor="ct-email">Email</label><input id="ct-email" className="input" style={full} value={input.email} onChange={(e) => set("email", e.target.value)} /></div>
          </div>
          <div>
            <label style={lab} htmlFor="ct-facts">Your facts, one per line</label>
            <textarea id="ct-facts" className="input" rows={8} style={full} value={factsText} onChange={(e) => setFactsText(e.target.value)} placeholder={"price: Root canal from 4,500 rupees for front teeth\nprice: 7,500 rupees for molars\ninclude: X-ray and one follow-up visit\nstep: Book a consultation by phone\nstep: Get a written treatment plan and price\nproof: Treated over 2,000 patients since 2012\nhours: Monday to Saturday, 9 am to 7 pm"} />
            <div style={hint}>The writer uses only these facts. Start a line with price:, step:, proof:, include:, area:, hours:, definition: or mistake: to say where it goes, or just write it and it will be sorted. Anything missing becomes a gap you fill, never a guess.</div>
          </div>
          <div>
            <label style={lab} htmlFor="ct-q">Questions customers ask (optional, one per line)</label>
            <textarea id="ct-q" className="input" rows={3} style={full} value={qText} onChange={(e) => setQText(e.target.value)} placeholder={"Does a root canal hurt?\nHow long does treatment take?"} />
          </div>
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center" }}>
            <label style={{ fontSize: "0.82rem", fontWeight: 700 }}>Tone <select className="input" value={input.tone} onChange={(e) => set("tone", e.target.value as ContentInput["tone"])} style={{ marginLeft: 6 }}>{TONES.map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}</select></label>
            <label style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: "0.82rem" }}><input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} /> Improve the wording with AI (8 credits)</label>
          </div>
          {err ? <p role="alert" style={{ color: "var(--danger, #EF4444)", fontSize: "0.82rem", margin: 0 }}>{err}</p> : null}
          <div><button type="button" className="btn btn-primary" disabled={busy === "gen"} onClick={() => void generate()}>{busy === "gen" ? "Writing…" : "Write the page"}</button></div>
        </div>
      ) : (
        <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: "0.8rem" }}>
            <button type="button" className="btn btn-secondary" onClick={() => { setCur(null); setDraft(null); }}>← New content</button>
            <button type="button" className="btn btn-primary" disabled={!dirty || busy === "save"} onClick={() => void save()}>{busy === "save" ? "Saving…" : dirty ? "Save changes" : "Saved"}</button>
            <button type="button" className="btn btn-secondary" onClick={() => out && void copy(out.html, "HTML copied.")}>Copy HTML</button>
            <button type="button" className="btn btn-secondary" onClick={() => out && void copy(out.markdown, "Markdown copied.")}>Copy Markdown</button>
            <button type="button" className="btn btn-secondary" onClick={() => out && download(`${draft.slug || "page"}.md`, out.markdown, "text/markdown")}>Download .md</button>
          </div>

          {vis ? (
            <div className="card" style={{ display: "grid", gap: 10, marginBottom: "1rem" }}>
              <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
                <div style={{ fontSize: "2.2rem", fontWeight: 800, color: scoreColour(vis.score), lineHeight: 1 }}>{vis.score}<span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}> / 100</span></div>
                <div style={{ flex: 1, minWidth: 220 }}><strong>AI search readiness</strong><div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>How ready this page is to be found, understood, quoted and trusted in AI answers (ChatGPT, Gemini, Perplexity, Google AI). It is a readiness score from the writing, not measured visibility: publish it, then ask the questions below in those tools and record what they say in the AI visibility tracker.</div></div>
              </div>
              <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
                {vis.parts.map((p) => (
                  <div key={p.id} style={{ display: "grid", gap: 3, alignContent: "start" }}>
                    <div style={{ display: "flex", justifyContent: "space-between" }}><strong style={{ fontSize: "0.84rem" }}>{p.label}</strong><span style={{ fontSize: "0.8rem", color: scoreColour(p.score) }}>{p.score}</span></div>
                    <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{p.text}</span>
                    {p.weakest[0] ? <span style={{ fontSize: "0.76rem", color: "#B45309" }}>Next: {p.weakest[0].fix || p.weakest[0].label}</span> : <span style={{ fontSize: "0.76rem", color: "#16A34A" }}>Ready</span>}
                  </div>
                ))}
              </div>
              {vis.questions.length ? (
                <div style={{ display: "grid", gap: 4 }}>
                  <strong style={{ fontSize: "0.82rem" }}>Questions to ask the AI tools once it is published</strong>
                  <ul style={{ margin: 0, paddingLeft: "1.2rem", fontSize: "0.8rem" }}>{vis.questions.map((q) => <li key={q}>{q}</li>)}</ul>
                  <div><button type="button" className="btn btn-secondary" onClick={() => { void navigator.clipboard?.writeText(vis.questions.join("\n")).then(() => flash("Questions copied.")).catch(() => flash("Copy is blocked in this browser.")); }}>Copy the questions</button></div>
                </div>
              ) : null}
            </div>
          ) : null}
          {result ? (
            <div className="card" style={{ display: "grid", gap: 10, marginBottom: "1rem" }}>
              <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
                <div style={{ fontSize: "2.2rem", fontWeight: 800, color: scoreColour(result.score), lineHeight: 1 }}>{result.score}<span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}> / 100</span></div>
                <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", flex: 1, minWidth: 220 }}>How well this page meets the citable-content standard. It updates as you edit. It is the page&apos;s own score and does not change your site&apos;s SEO, AEO or GEO scores. {cur.engine === "claude" ? "Wording improved by AI within your facts." : "Written from your facts by the built-in writer."}</div>
              </div>
              {result.needs.length ? (
                <div role="alert" style={{ border: "1.5px solid #F97316", borderRadius: 10, padding: "0.6rem 0.8rem", fontSize: "0.82rem" }}>
                  <strong>{result.needs.length} fact{result.needs.length === 1 ? "" : "s"} still missing.</strong> Type them straight into the page below (replace the orange [NEEDS] text) before you publish:
                  <ul style={{ margin: "4px 0 0", paddingLeft: "1.2rem" }}>{result.needs.map((n, i) => <li key={`${n}-${i}`}>{n}</li>)}</ul>
                </div>
              ) : null}
              <div style={{ display: "grid", gap: 4, gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}>
                {result.checks.map((c) => (
                  <div key={c.id} style={{ fontSize: "0.78rem", display: "flex", gap: 6 }}>
                    <span aria-hidden style={{ fontWeight: 800, color: c.status === "pass" ? "#16A34A" : c.status === "warn" ? "#EAB308" : "#EF4444" }}>{c.status === "pass" ? "✓" : c.status === "warn" ? "!" : "✗"}</span>
                    <span><strong>{c.label}.</strong> {c.detail}{c.fix ? <span style={{ color: "var(--text-muted)" }}> {c.fix}</span> : null}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div role="tablist" aria-label="View" style={{ display: "flex", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
            {([["edit", "Edit the page"], ["markdown", "Markdown"], ["html", "HTML"], ["head", "Title, description and structured data"]] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} style={tabBtn(tab === k)} onClick={() => setTab(k)}>{l}</button>)}
          </div>

          {cur ? <AddToSite contentId={cur.id} unsaved={dirty} /> : null}
          {tab === "edit" ? (
            <div className="card" style={{ display: "grid", gap: 14 }}>
              <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
                <div><label style={lab} htmlFor="e-title">Title ({draft.title.length}/60)</label><input id="e-title" className="input" style={{ ...full, ...warnBorder(draft.title) }} value={draft.title} onChange={(e) => edit({ title: e.target.value })} /></div>
                <div><label style={lab} htmlFor="e-h1">Main heading (H1)</label><input id="e-h1" className="input" style={full} value={draft.h1} onChange={(e) => edit({ h1: e.target.value })} /></div>
              </div>
              <div><label style={lab} htmlFor="e-desc">Description ({draft.description.length}/155)</label><textarea id="e-desc" className="input" rows={2} style={{ ...full, ...warnBorder(draft.description) }} value={draft.description} onChange={(e) => edit({ description: e.target.value })} /></div>
              <div><label style={lab} htmlFor="e-intro">Opening paragraph (the answer comes first)</label><textarea id="e-intro" className="input" rows={3} style={{ ...full, ...warnBorder(draft.intro) }} value={draft.intro} onChange={(e) => edit({ intro: e.target.value })} /></div>
              <div><label style={lab} htmlFor="e-take">Key takeaways (one per line)</label><textarea id="e-take" className="input" rows={4} style={{ ...full, ...warnBorder(draft.takeaways.join("\n")) }} value={draft.takeaways.join("\n")} onChange={(e) => edit({ takeaways: e.target.value.split("\n") })} /></div>
              {draft.sections.map((s, n) => (
                <div key={n} style={{ display: "grid", gap: 6, borderTop: "1px solid var(--border)", paddingTop: 10 }}>
                  <input aria-label={`Section ${n + 1} heading`} className="input" style={{ ...full, fontWeight: 700 }} value={s.heading} onChange={(e) => setSection(n, { heading: e.target.value })} />
                  <textarea aria-label={`Section ${n + 1} text`} className="input" rows={5} style={{ ...full, ...warnBorder(s.body) }} value={s.body} onChange={(e) => setSection(n, { body: e.target.value })} />
                  <div><button type="button" className="btn btn-ghost" onClick={() => edit({ sections: draft.sections.filter((_, i) => i !== n) })} disabled={draft.sections.length <= 1}>Remove section</button></div>
                </div>
              ))}
              <div><button type="button" className="btn btn-secondary" disabled={draft.sections.length >= 12} onClick={() => edit({ sections: [...draft.sections, { heading: "A question your customers ask?", body: "" }] })}>+ Add a section</button></div>
              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 10, display: "grid", gap: 8 }}>
                <strong style={{ fontSize: "0.85rem" }}>Frequently asked questions</strong>
                {draft.faqs.map((f, n) => (
                  <div key={n} style={{ display: "grid", gap: 4 }}>
                    <input aria-label={`Question ${n + 1}`} className="input" style={full} value={f.q} onChange={(e) => setFaq(n, { q: e.target.value })} />
                    <textarea aria-label={`Answer ${n + 1}`} className="input" rows={2} style={{ ...full, ...warnBorder(f.a) }} value={f.a} onChange={(e) => setFaq(n, { a: e.target.value })} />
                    <div><button type="button" className="btn btn-ghost" onClick={() => edit({ faqs: draft.faqs.filter((_, i) => i !== n) })}>Remove question</button></div>
                  </div>
                ))}
                <div><button type="button" className="btn btn-secondary" disabled={draft.faqs.length >= 20} onClick={() => edit({ faqs: [...draft.faqs, { q: "", a: "" }] })}>+ Add a question</button></div>
              </div>
              <div><label style={lab} htmlFor="e-cta">Call to action</label><input id="e-cta" className="input" style={{ ...full, ...warnBorder(draft.cta) }} value={draft.cta} onChange={(e) => edit({ cta: e.target.value })} /></div>
            </div>
          ) : (
            <div className="card" style={{ display: "grid", gap: 8 }}>
              <pre style={{ margin: 0, padding: "0.8rem", background: "var(--bg-elevated)", borderRadius: 8, overflowX: "auto", fontSize: "0.76rem", whiteSpace: "pre-wrap" }}>{tab === "markdown" ? out?.markdown : tab === "html" ? out?.html : out?.head}</pre>
              <div><button type="button" className="btn btn-secondary" onClick={() => out && void copy(tab === "markdown" ? out.markdown : tab === "html" ? out.html : out.head, "Copied.")}>Copy</button></div>
              {tab === "head" ? <p style={{ ...hint, margin: 0 }}>Paste the title, description and structured data into the page&apos;s head. The FAQ markup repeats the questions and answers shown on the page exactly, and leaves out any answer that still has a missing fact.</p> : null}
            </div>
          )}
        </>
      )}

      {!cur ? (
        <>
          <h2 style={{ fontSize: "1.05rem", margin: "0 0 0.6rem" }}>Your content</h2>
          {rows === null ? <p style={{ color: "var(--text-muted)" }}>Loading…</p> : rows.length === 0 ? <div className="card"><p style={{ margin: 0, color: "var(--text-muted)" }}>Nothing written yet. Fill in the form above and write your first page.</p></div> : (
            <div className="card" style={{ padding: 0, overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem" }}>
                <thead><tr style={{ textAlign: "left", color: "var(--text-muted)", fontSize: "0.72rem", textTransform: "uppercase" }}>{["Page", "Type", "Score", "Updated", ""].map((h) => <th key={h} style={{ padding: "0.6rem 0.8rem" }}>{h}</th>)}</tr></thead>
                <tbody>{rows.map((r) => (
                  <tr key={r.id} style={{ borderTop: "1px solid var(--border)" }}>
                    <td style={{ padding: "0.6rem 0.8rem" }}><button type="button" className="btn btn-ghost" style={{ padding: 0, fontWeight: 700 }} onClick={() => void openRow(r)}>{r.h1}</button><div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{r.business}</div></td>
                    <td style={{ padding: "0.6rem 0.8rem" }}>{CONTENT_KIND_LABEL[r.kind]?.name ?? r.kind}</td>
                    <td style={{ padding: "0.6rem 0.8rem", fontWeight: 800, color: scoreColour(r.score) }}>{r.score}</td>
                    <td style={{ padding: "0.6rem 0.8rem", whiteSpace: "nowrap" }}>{when(r.updatedAt)}</td>
                    <td style={{ padding: "0.6rem 0.8rem", textAlign: "right" }}><button type="button" className="btn btn-ghost" onClick={() => setDeleting(r)}>Delete</button></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </>
      ) : null}

      {deleting ? (
        <Modal title="Delete this content?" onClose={() => setDeleting(null)} footer={<>
          <button type="button" className="btn btn-secondary" onClick={() => setDeleting(null)}>Cancel</button>
          <button type="button" className="btn btn-primary" style={{ background: "var(--danger, #EF4444)", borderColor: "var(--danger, #EF4444)" }} onClick={() => void remove(deleting)}>Delete</button>
        </>}>
          <p style={{ margin: 0 }}>Delete <strong>{deleting.h1}</strong>? This can&apos;t be undone.</p>
        </Modal>
      ) : null}
    </div>
  );
}
