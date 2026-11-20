"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { GROUP_LABEL, INTENTS, INTENT_LABEL, type Group, type Intent } from "@/lib/seo-geo/page-optimizer/check";
import type { SavedPage } from "@/lib/seo-geo/page-optimizer/store";
import type { Change } from "@/lib/seo-geo/types";
import { Modal } from "@/components/websites/modal";
import { scoreColour } from "./seo-home";

interface SiteRow { id: string; name: string; slug: string; status: "draft" | "published"; host: string; pages: { id: string; name: string; slug: string; start: boolean }[] }
interface Preview { changes: Change[]; notes: string[]; baseRev: number; siteName: string; pageName: string; published: boolean }
interface Row { id: string; createdAt: number; url: string; keyword: string; intent: Intent; score: number | null; previousScore: number | null }

const lab: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 700, marginBottom: 4 };
const hint: React.CSSProperties = { fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 3 };
const full: React.CSSProperties = { width: "100%", boxSizing: "border-box" };
const when = (t: number) => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const MARK = { pass: ["✓", "#16A34A"], warn: ["!", "#EAB308"], fail: ["✗", "#EF4444"], unknown: ["–", "var(--text-muted)"] } as const;
const GROUPS: Group[] = ["placement", "answer", "structure", "longtail", "faq", "trust", "links", "conversion", "consistency"];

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

/** Page Optimizer: check one page against the search it should answer, and get copy-ready fixes built only from facts. */
export function PageOptimizer() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [url, setUrl] = useState("");
  const [keyword, setKeyword] = useState("");
  const [intent, setIntent] = useState<Intent>("informational");
  const [business, setBusiness] = useState("");
  const [city, setCity] = useState("");
  const [longtail, setLongtail] = useState("");
  const [facts, setFacts] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [cur, setCur] = useState<SavedPage | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [useAi, setUseAi] = useState(false);
  const [sites, setSites] = useState<SiteRow[] | null>(null);
  const [siteId, setSiteId] = useState("");
  const [pageId, setPageId] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [accepted, setAccepted] = useState<Set<string>>(new Set());
  const [applyBusy, setApplyBusy] = useState("");
  const [applyErr, setApplyErr] = useState("");
  const [applied, setApplied] = useState<{ n: number; siteId: string } | null>(null);

  const loadRows = async () => { const r = await call<{ items?: Row[] }>("/api/seo-geo/pages"); setRows(r.ok && r.data.items ? r.data.items : []); };
  useEffect(() => {
    void loadRows();
    try { const u = new URLSearchParams(window.location.search); const x = u.get("url"); if (x) setUrl(x.slice(0, 2000)); const b = u.get("business"); if (b) setBusiness(b.slice(0, 80)); const k = u.get("keyword"); if (k) setKeyword(k.slice(0, 80)); } catch { /* no query */ }
  }, []);

  const flash = (m: string) => { setNote(m); window.setTimeout(() => setNote(""), 3500); };
  const show = (p: SavedPage) => {
    setCur(p); setUrl(p.input.url); setKeyword(p.input.keyword); setIntent(p.input.intent); setBusiness(p.input.business); setCity(p.input.city);
    setLongtail(p.input.longtail.join("\n")); setFacts(p.input.facts.join("\n")); setErr("");
  };
  const run = async () => {
    setErr(""); setBusy(true);
    const r = await call<{ item?: SavedPage; note?: string }>("/api/seo-geo/pages", "POST", { url, keyword, intent, business, city, longtail: longtail.split("\n"), facts: facts.split("\n"), useAi });
    setBusy(false);
    if (!r.ok || !r.data.item) { setErr(r.error ?? "Could not check the page."); return; }
    show(r.data.item); void loadRows(); setPreview(null); setApplied(null);
    if (r.data.note) flash(r.data.note);
  };
  const openRow = async (row: Row) => { const r = await call<{ item?: SavedPage }>(`/api/seo-geo/pages/${row.id}`); if (r.ok && r.data.item) show(r.data.item); };
  const remove = async (row: Row) => { await call(`/api/seo-geo/pages/${row.id}`, "DELETE"); setDeleting(null); if (cur?.id === row.id) setCur(null); await loadRows(); };
  const copy = (t: string, ok: string) => navigator.clipboard.writeText(t).then(() => flash(ok), () => flash("Could not copy automatically. Select the text and copy it."));
  const addFact = (f: string) => setFacts((x) => (x.split("\n").includes(f) ? x : `${x.trim() ? `${x.trim()}\n` : ""}${f}`));

  const loadSites = async () => {
    if (sites) return;
    const r = await call<{ sites?: SiteRow[] }>("/api/seo-geo/pages/sites");
    const list = r.ok && r.data.sites ? r.data.sites : [];
    setSites(list);
    // Pick the site and page the address belongs to, when it is one of theirs.
    try {
      const u = new URL(cur?.finalUrl ?? url);
      const host = u.hostname.replace(/^www\./, "");
      const parts = u.pathname.split("/").filter(Boolean);
      const site = list.find((s) => s.host && s.host.replace(/^www\./, "") === host) ?? list.find((s) => parts[0] === "site" && parts[1] === s.slug);
      if (site) {
        setSiteId(site.id);
        const seg = parts[0] === "site" ? parts[2] : parts[parts.length - 1];
        setPageId((site.pages.find((p) => seg && p.slug === seg.toLowerCase()) ?? site.pages.find((p) => p.start) ?? site.pages[0])?.id ?? "");
      }
    } catch { /* not one of their sites: they choose */ }
  };
  const chooseSite = (id: string) => { setSiteId(id); setPreview(null); setApplied(null); setPageId(sites?.find((s) => s.id === id)?.pages.find((p) => p.start)?.id ?? ""); };
  const previewChanges = async () => {
    if (!cur) return;
    setApplyErr(""); setApplyBusy("preview"); setApplied(null);
    const r = await call<Preview>(`/api/seo-geo/pages/${cur.id}/apply`, "POST", { action: "preview", siteId, pageId });
    setApplyBusy("");
    if (!r.ok || !r.data.changes) { setApplyErr(r.error ?? "Could not prepare the changes."); return; }
    setPreview(r.data); setAccepted(new Set(r.data.changes.filter((c) => !c.review).map((c) => c.id)));
  };
  const applyChanges = async () => {
    if (!cur || !preview) return;
    setApplyErr(""); setApplyBusy("apply");
    const r = await call<{ applied?: number; siteId?: string }>(`/api/seo-geo/pages/${cur.id}/apply`, "POST", { action: "apply", siteId, pageId, accept: [...accepted], baseRev: preview.baseRev });
    setApplyBusy("");
    if (!r.ok) { setApplyErr(r.error ?? "Could not add the changes."); if (r.error?.includes("changed")) setPreview(null); return; }
    setApplied({ n: r.data.applied ?? 0, siteId: r.data.siteId ?? siteId }); setPreview(null);
  };
  const kit = cur?.kit;
  const delta = cur && cur.score !== null && cur.previous?.score != null ? cur.score - cur.previous.score : null;
  const nowPass = cur?.previous ? cur.checks.filter((c) => c.status === "pass" && !cur.previous!.passed.includes(c.id)).map((c) => c.label) : [];

  const piece = (label: string, x: { current: string; suggested: string; keep: boolean }) => (
    <div key={label} style={{ borderTop: "1px solid var(--border)", paddingTop: 10, display: "grid", gap: 4 }}>
      <strong style={{ fontSize: "0.84rem" }}>{label}</strong>
      {x.keep ? <span style={{ fontSize: "0.8rem", color: "#16A34A" }}>✓ Keep it: it already works.</span> : (
        <>
          {x.current ? <span style={{ fontSize: "0.78rem", color: "var(--text-muted)", textDecoration: "line-through", overflowWrap: "anywhere" }}>{x.current}</span> : <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>(none on the page)</span>}
          <span style={{ fontSize: "0.84rem", overflowWrap: "anywhere", ...(x.suggested.includes("[NEEDS:") ? { color: "#F97316" } : {}) }}>{x.suggested}</span>
          <div><button type="button" className="btn btn-secondary" onClick={() => void copy(x.suggested, `${label} copied.`)}>Copy</button></div>
        </>
      )}
    </div>
  );

  return (
    <div>
      <div className="page-header">
        <Link href="/seo-geo" style={{ display: "inline-flex", fontSize: "0.82rem", color: "var(--text-secondary)", textDecoration: "none", marginBottom: 8 }}>← Back to SEO, AEO &amp; GEO Optimizer</Link>
        <h1 className="page-title">Page Optimizer</h1>
        <p className="page-subtitle">Check one page against the search it should answer. You get a score, a checklist and copy-ready fixes: title, description, heading, opening answer, question headings, FAQ and markup. Fixes use only facts from the page or from you.</p>
      </div>
      {note ? <p role="status" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 8, padding: "0.5rem 0.8rem", fontSize: "0.82rem" }}>{note}</p> : null}

      <div className="card" style={{ display: "grid", gap: "0.9rem", marginBottom: "1.2rem" }}>
        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
          <div><label style={lab} htmlFor="po-url">Page address</label><input id="po-url" className="input" style={full} placeholder="www.example.com/services/root-canal" value={url} onChange={(e) => setUrl(e.target.value)} /></div>
          <div><label style={lab} htmlFor="po-kw">The search this page should answer</label><input id="po-kw" className="input" style={full} maxLength={80} placeholder="e.g. root canal treatment" value={keyword} onChange={(e) => setKeyword(e.target.value)} /></div>
          <div><label style={lab} htmlFor="po-intent">What the searcher wants</label><select id="po-intent" className="input" style={full} value={intent} onChange={(e) => setIntent(e.target.value as Intent)}>{INTENTS.map((i) => <option key={i} value={i}>{INTENT_LABEL[i]}</option>)}</select></div>
          <div><label style={lab} htmlFor="po-biz">Business name</label><input id="po-biz" className="input" style={full} maxLength={80} value={business} onChange={(e) => setBusiness(e.target.value)} /></div>
          <div><label style={lab} htmlFor="po-city">City or area</label><input id="po-city" className="input" style={full} maxLength={60} value={city} onChange={(e) => setCity(e.target.value)} /></div>
        </div>
        <div>
          <label style={lab} htmlFor="po-lt">Questions customers ask (one per line)</label>
          <textarea id="po-lt" className="input" rows={3} style={full} value={longtail} onChange={(e) => setLongtail(e.target.value)} placeholder={"Does a root canal hurt?\nHow long does it take?"} />
          <div style={hint}>The long-tail questions this page should cover. The check shows which are already answered and which are missing.</div>
        </div>
        <div>
          <label style={lab} htmlFor="po-facts">Your facts for the fixes, one per line (optional)</label>
          <textarea id="po-facts" className="input" rows={4} style={full} value={facts} onChange={(e) => setFacts(e.target.value)} placeholder={"price: from 4,500 rupees\nproof: over 2,000 patients since 2012\nstep: book by phone"} />
          <div style={hint}>The fix kit uses only these. Without them, the new opening paragraph, takeaways and FAQ answers show as [NEEDS] gaps, never as guesses.</div>
        </div>
        <label style={{ display: "inline-flex", gap: 6, alignItems: "flex-start", fontSize: "0.82rem" }}>
          <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} style={{ marginTop: 3 }} />
          <span>Improve the opening answer, takeaways and FAQ answers with AI (8 credits)<br /><span style={hint}>The AI may only use what the page and your facts say. Anything it adds that they do not support is thrown away.</span></span>
        </label>
        {err ? <p role="alert" style={{ color: "var(--danger, #EF4444)", fontSize: "0.82rem", margin: 0 }}>{err}</p> : null}
        <div><button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run()}>{busy ? "Checking…" : `${cur ? "Check again" : "Check the page"} (${useAi ? 8 : 2} credits)`}</button></div>
      </div>

      {cur && kit ? (
        <>
          <div className="card" style={{ display: "grid", gap: 10, marginBottom: "1rem" }}>
            <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
              <div style={{ fontSize: "2.4rem", fontWeight: 800, color: scoreColour(cur.score), lineHeight: 1 }}>{cur.score ?? "–"}<span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}> / 100</span></div>
              <div style={{ flex: 1, minWidth: 220, fontSize: "0.82rem", color: "var(--text-secondary)" }}>
                <strong style={{ color: "var(--text-primary)", overflowWrap: "anywhere" }}>{cur.finalUrl}</strong><br />
                For &ldquo;{cur.input.keyword}&rdquo; · {cur.summary.words} words, {cur.summary.headings} headings. This is the page&apos;s own score; it does not change the site&apos;s SEO, AEO or GEO scores. {cur.engine === "claude" ? "Opening answer, takeaways and FAQ answers worded by AI, within the page and your facts." : "Fixes written from the page and your facts by the built-in writer."}
                {delta !== null ? <><br /><strong style={{ color: delta >= 0 ? "#16A34A" : "#EF4444" }}>{delta >= 0 ? `▲ +${delta}` : `▼ ${delta}`}</strong> since {when(cur.previous!.createdAt)}.{nowPass.length ? ` Now passing: ${nowPass.join(", ")}.` : ""}</> : null}
              </div>
              <button type="button" className="btn btn-secondary" onClick={() => download("page-fixes.md", kit.markdown, "text/markdown")}>Download fixes (.md)</button>
            </div>
          </div>

          <div style={{ display: "grid", gap: "0.8rem", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", marginBottom: "1rem" }}>
            {GROUPS.map((g) => {
              const items = cur.checks.filter((c) => c.group === g);
              if (!items.length) return null;
              return (
                <div key={g} className="card" style={{ display: "grid", gap: 6, alignContent: "start" }}>
                  <strong>{GROUP_LABEL[g]}</strong>
                  {items.map((c) => (
                    <div key={c.id} style={{ fontSize: "0.78rem", display: "flex", gap: 6 }}>
                      <span aria-hidden style={{ fontWeight: 800, color: MARK[c.status][1], minWidth: 12 }}>{MARK[c.status][0]}</span>
                      <span><strong>{c.label}.</strong> {c.detail}{c.fix ? <span style={{ color: "var(--text-muted)" }}> {c.fix}</span> : null}</span>
                    </div>
                  ))}
                  {g === "longtail" && cur.coverage.length ? (
                    <div style={{ borderTop: "1px solid var(--border)", paddingTop: 6, display: "grid", gap: 3 }}>
                      {cur.coverage.map((x) => <div key={x.q} style={{ fontSize: "0.78rem" }}><span style={{ fontWeight: 800, color: x.status === "missing" ? "#EF4444" : "#16A34A" }}>{x.status === "missing" ? "✗ Missing" : x.status === "body" ? "✓ In the text" : x.status === "faq" ? "✓ In the FAQ" : "✓ As a heading"}</span> · {x.q}</div>)}
                    {cur.coverage.some((x) => x.status === "missing") ? <div style={{ marginTop: 4 }}><Link className="btn btn-secondary" href={`/seo-geo/content?${new URLSearchParams({ business: cur.input.business, keyword: cur.input.keyword, city: cur.input.city, questions: cur.coverage.filter((x) => x.status === "missing").map((x) => x.q).join("\n") }).toString()}`}>Write a new page for the missing questions</Link></div> : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>

          <div className="card" style={{ display: "grid", gap: 12, marginBottom: "1rem" }}>
            <strong style={{ fontSize: "1rem" }}>Fix kit</strong>
            <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--text-secondary)" }}>Copy-ready changes for this page. We can&apos;t edit your site, so paste each one where it says. Read every line first.</p>
            {kit.needs.length ? (
              <div role="alert" style={{ border: "1.5px solid #F97316", borderRadius: 10, padding: "0.6rem 0.8rem", fontSize: "0.82rem" }}>
                <strong>{kit.needs.length} fact{kit.needs.length === 1 ? "" : "s"} needed before these can be used:</strong>
                <ul style={{ margin: "4px 0 0", paddingLeft: "1.2rem" }}>{kit.needs.map((n, i) => <li key={`${n}-${i}`}>{n}</li>)}</ul>
                <span style={hint}>Add them to &ldquo;Your facts&rdquo; above and press Check again.</span>
              </div>
            ) : null}
            {cur.candidates.length ? (
              <div style={{ fontSize: "0.8rem" }}>
                <strong>Facts already on this page.</strong> Add the ones that are true and current to your facts:
                <div style={{ display: "grid", gap: 4, marginTop: 4 }}>
                  {cur.candidates.slice(0, 8).map((c) => (
                    <div key={c} style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                      <button type="button" className="btn btn-ghost" style={{ flex: "none", padding: "0 6px" }} aria-label="Add this to my facts" onClick={() => addFact(c)}>＋</button>
                      <span style={{ overflowWrap: "anywhere" }}>{c}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            {kit.steps.length ? (
              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 10 }}>
                <strong style={{ fontSize: "0.84rem" }}>What to change and where</strong>
                <ol style={{ margin: "6px 0 0", paddingLeft: "1.2rem", display: "grid", gap: 4, fontSize: "0.8rem" }}>{kit.steps.map((s, i) => <li key={i}><strong>{s.where}:</strong> {s.what}</li>)}</ol>
              </div>
            ) : <p style={{ margin: 0, fontSize: "0.84rem" }}>Nothing needs changing for this search. Well done.</p>}
            {[piece("Title", kit.title), piece("Description", kit.description), piece("Main heading (H1)", kit.h1), piece("Opening paragraph (the answer first)", kit.intro)]}
            {kit.questionHeadings.length ? (
              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 10, display: "grid", gap: 4 }}>
                <strong style={{ fontSize: "0.84rem" }}>Headings as questions</strong>
                {kit.questionHeadings.map((q) => <div key={q.from} style={{ fontSize: "0.8rem" }}><span style={{ color: "var(--text-muted)" }}>{q.from}</span> → <strong>{q.to}</strong></div>)}
                <span style={hint}>Suggestions: check each question still matches the text under it.</span>
              </div>
            ) : null}
            {kit.rewrites?.length || kit.weak?.length ? (
              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 10, display: "grid", gap: 6 }}>
                <strong style={{ fontSize: "0.84rem" }}>{kit.rewrites?.length ? "Passage rewrites" : "Weak passages"}</strong>
                {kit.rewrites?.length ? kit.rewrites.map((r) => (
                  <div key={r.from} style={{ display: "grid", gap: 3, fontSize: "0.8rem" }}>
                    <span style={{ color: "var(--text-muted)", textDecoration: "line-through", overflowWrap: "anywhere" }}>{r.from}</span>
                    <span style={{ overflowWrap: "anywhere" }}>{r.to}</span>
                    <div><button type="button" className="btn btn-secondary" onClick={() => void copy(r.to, "Rewrite copied.")}>Copy</button></div>
                  </div>
                )) : (
                  <>
                    {kit.weak?.map((w) => <div key={w.text} style={{ fontSize: "0.8rem", overflowWrap: "anywhere" }}><span style={{ color: "var(--text-muted)" }}>{w.score}/100 · {w.heading || "Passage"}:</span> {w.text.slice(0, 160)}…</div>)}
                    <span style={hint}>These are the passages least likely to be quoted. Tick &quot;Improve … with AI&quot; and check again to get rewrites that use only what the passage and your facts say.</span>
                  </>
                )}
              </div>
            ) : null}
            {kit.takeaways.length ? (
              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 10, display: "grid", gap: 4 }}>
                <strong style={{ fontSize: "0.84rem" }}>Key takeaways</strong>
                <ul style={{ margin: 0, paddingLeft: "1.2rem", fontSize: "0.8rem" }}>{kit.takeaways.map((t) => <li key={t}>{t}</li>)}</ul>
                <div><button type="button" className="btn btn-secondary" onClick={() => void copy(kit.takeaways.map((t) => `- ${t}`).join("\n"), "Takeaways copied.")}>Copy</button></div>
              </div>
            ) : null}
            {kit.faqHtml ? (
              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 10, display: "grid", gap: 6 }}>
                <strong style={{ fontSize: "0.84rem" }}>FAQ block</strong>
                <pre style={{ margin: 0, padding: "0.7rem", background: "var(--bg-elevated)", borderRadius: 8, overflowX: "auto", fontSize: "0.74rem", whiteSpace: "pre-wrap" }}>{kit.faqHtml}</pre>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button type="button" className="btn btn-secondary" onClick={() => void copy(kit.faqHtml, "FAQ HTML copied.")}>Copy FAQ HTML</button>
                  {kit.faqJsonLd ? <button type="button" className="btn btn-secondary" onClick={() => void copy(kit.faqJsonLd, "FAQ markup copied.")}>Copy FAQ markup</button> : null}
                </div>
                <span style={hint}>{kit.faqJsonLd ? "The markup repeats only the answered questions, exactly as shown." : "No FAQ markup yet: every answer still has a gap."}</span>
              </div>
            ) : null}
          </div>
        </>
      ) : null}

      {cur && kit ? (
        <div className="card" style={{ display: "grid", gap: 10, marginBottom: "1rem" }}>
          <strong style={{ fontSize: "1rem" }}>Apply to my Website Builder site</strong>
          <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--text-secondary)" }}>If this page is one of your Website Builder pages, put the fixes straight into its <strong>draft</strong>. You look at each change first. Nothing is published, and your own text stays.</p>
          {!sites ? <div><button type="button" className="btn btn-secondary" onClick={() => void loadSites()}>Choose my site</button></div> : sites.length === 0 ? <p style={{ margin: 0, fontSize: "0.84rem" }}>You have no Website Builder sites yet. <Link href="/website-builder">Create one</Link>, or paste the kit above into your own site.</p> : (
            <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
              <div><label style={lab} htmlFor="ap-site">Site</label><select id="ap-site" className="input" style={full} value={siteId} onChange={(e) => chooseSite(e.target.value)}><option value="">Choose a site…</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}{s.status === "published" ? "" : " (draft)"}</option>)}</select></div>
              <div><label style={lab} htmlFor="ap-page">Page</label><select id="ap-page" className="input" style={full} value={pageId} disabled={!siteId} onChange={(e) => { setPageId(e.target.value); setPreview(null); setApplied(null); }}><option value="">Choose a page…</option>{sites.find((s) => s.id === siteId)?.pages.map((p) => <option key={p.id} value={p.id}>{p.name}{p.start ? " (home)" : ""}</option>)}</select></div>
            </div>
          )}
          {sites && sites.length ? <div><button type="button" className="btn btn-primary" disabled={!siteId || !pageId || applyBusy === "preview"} onClick={() => void previewChanges()}>{applyBusy === "preview" ? "Preparing…" : "Show me the changes"}</button></div> : null}
          {applyErr ? <p role="alert" style={{ margin: 0, color: "var(--danger, #EF4444)", fontSize: "0.82rem" }}>{applyErr}</p> : null}
          {applied ? (
            <p role="status" style={{ margin: 0, fontSize: "0.84rem" }}><strong>{applied.n ? `✓ ${applied.n} change${applied.n > 1 ? "s" : ""} added to your draft.` : "Nothing was changed (the text had already been edited)."}</strong> Review it in the editor and publish when you are happy, then check the page again. <Link href={`/website-builder/${applied.siteId}/editor`}>Open in Website Builder</Link></p>
          ) : null}
          {preview ? (
            <div style={{ display: "grid", gap: 10 }}>
              {preview.published ? <p style={{ margin: 0, fontSize: "0.76rem", color: "var(--text-muted)" }}>{preview.siteName} is published. These changes go to the draft only, so visitors see nothing until you publish again.</p> : null}
              {preview.notes.length ? <ul style={{ margin: 0, paddingLeft: "1.2rem", fontSize: "0.78rem", color: "var(--text-secondary)" }}>{preview.notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
              {preview.changes.length === 0 ? <p style={{ margin: 0, fontSize: "0.84rem" }}>There is nothing to add to {preview.pageName}: it already has these, or they still need facts.</p> : preview.changes.map((c) => (
                <label key={c.id} style={{ display: "grid", gap: 3, fontSize: "0.82rem", cursor: "pointer", borderTop: "1px solid var(--border)", paddingTop: 8 }}>
                  <span style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <input type="checkbox" checked={accepted.has(c.id)} onChange={() => setAccepted((s) => { const n = new Set(s); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })} />
                    <strong>{c.label}</strong>
                    {c.review ? <span style={{ fontSize: "0.64rem", fontWeight: 800, padding: "1px 6px", borderRadius: 999, background: "#EAB30822", color: "#A16207" }}>REVIEW</span> : null}
                  </span>
                  {c.before ? <span style={{ color: "var(--text-muted)", textDecoration: "line-through", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{c.before.slice(0, 240)}</span> : null}
                  <span style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{c.after.slice(0, 700)}</span>
                </label>
              ))}
              {preview.changes.length ? <div><button type="button" className="btn btn-primary" disabled={accepted.size === 0 || applyBusy === "apply"} onClick={() => void applyChanges()}>{applyBusy === "apply" ? "Adding…" : `Add ${accepted.size} accepted change${accepted.size === 1 ? "" : "s"} to my draft`}</button></div> : null}
            </div>
          ) : null}
        </div>
      ) : null}

      <h2 style={{ fontSize: "1.05rem", margin: "0 0 0.6rem" }}>Your page checks</h2>
      {rows === null ? <p style={{ color: "var(--text-muted)" }}>Loading…</p> : rows.length === 0 ? <div className="card"><p style={{ margin: 0, color: "var(--text-muted)" }}>No pages checked yet.</p></div> : (
        <div className="card" style={{ padding: 0, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem" }}>
            <thead><tr style={{ textAlign: "left", color: "var(--text-muted)", fontSize: "0.72rem", textTransform: "uppercase" }}>{["Page", "Search", "Score", "Date", ""].map((h) => <th key={h} style={{ padding: "0.6rem 0.8rem" }}>{h}</th>)}</tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} style={{ borderTop: "1px solid var(--border)" }}>
                <td style={{ padding: "0.6rem 0.8rem", maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><button type="button" className="btn btn-ghost" style={{ padding: 0, fontWeight: 700 }} onClick={() => void openRow(r)}>{r.url.replace(/^https?:\/\//, "")}</button></td>
                <td style={{ padding: "0.6rem 0.8rem" }}>{r.keyword}</td>
                <td style={{ padding: "0.6rem 0.8rem", fontWeight: 800, color: scoreColour(r.score) }}>{r.score ?? "–"}{r.score !== null && r.previousScore != null ? <span style={{ fontSize: "0.7rem", marginLeft: 6, color: r.score >= r.previousScore ? "#16A34A" : "#EF4444" }}>{r.score >= r.previousScore ? `▲ +${r.score - r.previousScore}` : `▼ ${r.score - r.previousScore}`}</span> : null}</td>
                <td style={{ padding: "0.6rem 0.8rem", whiteSpace: "nowrap" }}>{when(r.createdAt)}</td>
                <td style={{ padding: "0.6rem 0.8rem", textAlign: "right" }}><button type="button" className="btn btn-ghost" onClick={() => setDeleting(r)}>Delete</button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}

      {deleting ? (
        <Modal title="Delete this page check?" onClose={() => setDeleting(null)} footer={<>
          <button type="button" className="btn btn-secondary" onClick={() => setDeleting(null)}>Cancel</button>
          <button type="button" className="btn btn-primary" style={{ background: "var(--danger, #EF4444)", borderColor: "var(--danger, #EF4444)" }} onClick={() => void remove(deleting)}>Delete</button>
        </>}>
          <p style={{ margin: 0 }}>Delete the check of <strong>{deleting.url}</strong>? This can&apos;t be undone.</p>
        </Modal>
      ) : null}
    </div>
  );
}
