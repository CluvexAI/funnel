"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { MoneyKeywords } from "./money-keywords";
import { useSeoProject, NeedProject } from "./seo-shell";
import {
  ENGINES, ENGINE_LABEL, SOURCE_LABEL, authorBoxHtml, briefGaps, definitionLine, keywordGaps, linkGap, parseDomains, parseKeywordPaste, personJsonLd, sourceMap, visibility,
  type Brief, type Engine, type Extras, type Keyword, type KeywordIntent, type Outcome, type Person, type Prompt, type PromptTag, type Run,
} from "@/lib/seo-geo/playbook/extras";

type Tab = "money" | "keywords" | "visibility" | "links" | "brand";
const TABS: { id: Tab; label: string }[] = [{ id: "money", label: "Money keywords" }, { id: "keywords", label: "Keyword list" }, { id: "visibility", label: "AI visibility" }, { id: "links", label: "Links" }, { id: "brand", label: "Brand and people" }];
const lab: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 700, marginBottom: 4 };
const full: React.CSSProperties = { width: "100%", boxSizing: "border-box" };
const hint: React.CSSProperties = { fontSize: "0.74rem", color: "var(--text-muted)", margin: 0 };
const mono: React.CSSProperties = { fontFamily: "ui-monospace, Consolas, monospace", fontSize: "0.78rem" };
const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 10).padEnd(8, "0")}`;
const today = () => new Date().toISOString().slice(0, 10);

async function call<T>(url: string, method = "GET", body?: unknown): Promise<{ ok: boolean; error?: string; data: T }> {
  try {
    const r = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
    const j = (await r.json().catch(() => ({}))) as T & { error?: string };
    return { ok: r.ok, error: j.error, data: j };
  } catch { return { ok: false, error: "Could not reach the server.", data: {} as T }; }
}

/** Working data for the guide: keyword list, AI visibility tracker, links workspace, brand brief and named experts. Search volumes, link lists, the brief and experts are typed or pasted in; AI answers can also be checked automatically (Visibility tab). */
export function Toolkit() {
  const params = useSearchParams();
  const { active, projects } = useSeoProject();
  // The website comes from the address, else from the project chosen in the side menu.
  const host = ((params.get("host") ?? "") || active?.host || "").trim().toLowerCase().replace(/^www\./, "");
  const wanted = params.get("tab") ?? "";
  const [tab, setTab] = useState<Tab>(TABS.some((t) => t.id === wanted) ? (wanted as Tab) : "money");
  const [mounted, setMounted] = useState(false);
  const [d, setD] = useState<Extras | null>(null);
  const [competitors, setCompetitors] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const flash = (t: string) => { setMsg(t); window.setTimeout(() => setMsg(""), 2500); };

  const load = useCallback(async () => {
    if (!host) return;
    const r = await call<{ data: Extras; profile: { competitors: string[] } }>(`/api/seo-geo/playbook?host=${encodeURIComponent(host)}`);
    if (!r.ok) { setErr(r.error ?? "Could not load."); return; }
    setD(r.data.data); setCompetitors(r.data.profile.competitors);
  }, [host]);
  useEffect(() => { setMounted(true); void load(); }, [load]);

  const save = async <K extends keyof Extras>(kind: K, value: Extras[K]) => {
    setErr(""); setD((x) => (x ? { ...x, [kind]: value } : x));
    const r = await call<{ data: Extras }>("/api/seo-geo/playbook/data", "POST", { host, kind, value });
    if (!r.ok) { setErr(r.error ?? "Could not save."); return; }
    setD(r.data.data); flash("Saved.");
  };

  if (!host) return projects === null ? <p className="page-subtitle">Loading…</p> : <NeedProject what="this page" />;
  if (!mounted || !d) return <div className="page-header"><h1 className="page-title">Optimization toolkit</h1><p className="page-subtitle" role={err ? "alert" : undefined}>{err || "Loading…"}</p></div>;

  return (
    <div style={{ maxWidth: 940 }}>
      <div className="page-header">
        <Link href={`/seo-geo/guide?host=${encodeURIComponent(host)}`} style={{ display: "inline-flex", fontSize: "0.82rem", color: "var(--text-secondary)", textDecoration: "none", marginBottom: 8 }}>← Back to the guide</Link>
        <h1 className="page-title">Toolkit for {host}</h1>
        <p className="page-subtitle">Your working lists for the guide. Search volumes and link lists are typed or pasted from the tools you already use. AI answers can be recorded by hand or checked automatically. Finishing a list can complete the matching guide step.</p>
      </div>
      {msg ? <p role="status" style={{ fontSize: "0.84rem" }}>{msg}</p> : null}
      {err ? <p role="alert" style={{ fontSize: "0.84rem", color: "var(--danger, #EF4444)" }}>{err}</p> : null}
      <div role="tablist" style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: "1rem" }}>
        {TABS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`btn ${tab === t.id ? "btn-primary" : "btn-secondary"}`} onClick={() => setTab(t.id)}>{t.label}</button>)}
      </div>
      {tab === "money" ? <MoneyKeywords host={host} d={d} onSave={save} /> : null}
      {tab === "keywords" ? <Keywords list={d.keywords} onSave={(v) => save("keywords", v)} /> : null}
      {tab === "visibility" ? <Visibility host={host} d={d} competitors={competitors} onSave={save} onChanged={load} /> : null}
      {tab === "links" ? <Links d={d} onSave={save} /> : null}
      {tab === "brand" ? <BrandPeople d={d} host={host} onSave={save} /> : null}
    </div>
  );
}

function Keywords({ list, onSave }: { list: Keyword[]; onSave: (v: Keyword[]) => Promise<void> }) {
  const [paste, setPaste] = useState("");
  const gaps = useMemo(() => keywordGaps(list), [list]);
  const upd = (i: number, patch: Partial<Keyword>) => void onSave(list.map((k, n) => (n === i ? { ...k, ...patch } : k)));
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="card" style={{ display: "grid", gap: 8 }}>
        <strong>Add searches</strong>
        <label style={lab} htmlFor="kw-paste">One per line. Add a number after a comma or tab to record its monthly volume (as exported from a keyword tool).</label>
        <textarea id="kw-paste" className="input" style={{ ...full, ...mono }} rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"root canal cost in pune, 480\nbest dentist near me"} />
        <div><button type="button" className="btn btn-primary" disabled={!paste.trim()} onClick={() => { const add = parseKeywordPaste(paste).filter((k) => !list.some((x) => x.term.toLowerCase() === k.term.toLowerCase())); void onSave([...list, ...add]); setPaste(""); }}>Add to the list</button></div>
        <p style={hint}>Aim for ten to fifteen searches that match what you sell. Give each one its own page.</p>
      </div>
      {list.length ? (
        <div className="card" style={{ display: "grid", gap: 8, overflowX: "auto" }}>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(160px,2fr) 110px 90px minmax(140px,1.5fr) 36px", gap: 6, fontSize: "0.72rem", fontWeight: 800, color: "var(--text-muted)", minWidth: 620 }}><span>Search</span><span>Kind</span><span>Volume</span><span>Page that answers it</span><span /></div>
          {list.map((k, i) => (
            <div key={k.id} style={{ display: "grid", gridTemplateColumns: "minmax(160px,2fr) 110px 90px minmax(140px,1.5fr) 36px", gap: 6, alignItems: "center", minWidth: 620 }}>
              <input aria-label="Search" className="input" value={k.term} onChange={(e) => upd(i, { term: e.target.value })} />
              <select aria-label="Kind" className="input" value={k.intent} onChange={(e) => upd(i, { intent: e.target.value as KeywordIntent })}><option value="buying">Buying</option><option value="comparing">Comparing</option><option value="learning">Learning</option></select>
              <input aria-label="Volume" className="input" inputMode="numeric" value={k.volume ?? ""} onChange={(e) => upd(i, { volume: e.target.value === "" ? null : Number(e.target.value.replace(/\D/g, "")) })} />
              <input aria-label="Page" className="input" value={k.page} placeholder="/services/root-canal" onChange={(e) => upd(i, { page: e.target.value })} />
              <button type="button" className="btn btn-ghost" aria-label={`Remove ${k.term}`} onClick={() => void onSave(list.filter((_, n) => n !== i))}>✕</button>
            </div>
          ))}
        </div>
      ) : null}
      {gaps.noPage.length || gaps.shared.length ? (
        <div className="card" style={{ display: "grid", gap: 6, fontSize: "0.84rem" }}>
          <strong>Gaps</strong>
          {gaps.noPage.length ? <div>No page yet: {gaps.noPage.map((k) => k.term).join(", ")}. <Link href={`/seo-geo/content?keyword=${encodeURIComponent(gaps.noPage[0].term)}`}>Write a page for “{gaps.noPage[0].term}”</Link></div> : null}
          {gaps.shared.map((s) => <div key={s.page} style={{ color: "#B45309" }}>{s.page} is the answer to {s.terms.length} searches ({s.terms.join(", ")}): they will compete. Give each its own page, or merge the searches.</div>)}
        </div>
      ) : null}
    </div>
  );
}

function Visibility({ host, d, competitors, onSave, onChanged }: { host: string; d: Extras; competitors: string[]; onSave: <K extends keyof Extras>(k: K, v: Extras[K]) => Promise<void>; onChanged: () => Promise<void> }) {
  const [q, setQ] = useState("");
  const [tag, setTag] = useState<PromptTag>("discovery");
  const [asking, setAsking] = useState(false);
  const [askMsg, setAskMsg] = useState<{ text: string; bad: boolean } | null>(null);
  // Asks the AI engines the tracked questions now (ChatGPT, Gemini and Google's AI Overview) and records each answer as a run.
  const ask = async () => {
    setAsking(true); setAskMsg(null);
    const r = await call<{ recorded: number; unanswered: number; failed: number }>("/api/seo-geo/playbook/ai-run", "POST", { host });
    setAsking(false);
    if (!r.ok) { setAskMsg({ text: r.error ?? "Could not ask the AI engines.", bad: true }); return; }
    const x = r.data;
    setAskMsg({ text: `Recorded ${x.recorded} answer${x.recorded === 1 ? "" : "s"}${x.unanswered ? `; ${x.unanswered} had no answer to count` : ""}${x.failed ? `; ${x.failed} could not be asked` : ""}.`, bad: false });
    await onChanged();
  };
  const [run, setRun] = useState<{ promptId: string; engine: Engine; outcome: Outcome; date: string; sources: string; named: string }>({ promptId: "", engine: "chatgpt", outcome: "absent", date: today(), sources: "", named: "" });
  const v = useMemo(() => visibility(d.runs, d.prompts), [d.runs, d.prompts]);
  const src = useMemo(() => sourceMap(d.runs, competitors), [d.runs, competitors]);
  const promptOf = (id: string) => d.prompts.find((p) => p.id === id)?.q ?? "(removed)";
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="card" style={{ display: "grid", gap: 8 }}>
        <strong>1. The questions you track</strong>
        <p style={hint}>Ten to twenty questions a customer would ask. Ask the same ones every month.</p>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <input aria-label="Question" className="input" style={{ flex: "1 1 260px" }} value={q} maxLength={200} onChange={(e) => setQ(e.target.value)} placeholder="Best dentist in Pune for root canal?" />
          <select aria-label="Type" className="input" value={tag} onChange={(e) => setTag(e.target.value as PromptTag)}><option value="discovery">Discovery</option><option value="price">Price</option><option value="comparison">Comparison</option><option value="brand">Brand</option><option value="local">Local</option></select>
          <button type="button" className="btn btn-primary" disabled={q.trim().length < 5 || d.prompts.length >= 30} onClick={() => { void onSave("prompts", [...d.prompts, { id: uid("pr"), q: q.trim(), tag }]); setQ(""); }}>Add</button>
        </div>
        {d.prompts.map((p) => <div key={p.id} style={{ display: "flex", gap: 8, fontSize: "0.82rem", alignItems: "center" }}><span style={{ flex: 1, overflowWrap: "anywhere" }}>{p.q}</span><span style={hint}>{p.tag}</span><button type="button" className="btn btn-ghost" aria-label="Remove question" onClick={() => void onSave("prompts", d.prompts.filter((x) => x.id !== p.id))}>✕</button></div>)}
      </div>

      <div className="card" style={{ display: "grid", gap: 8 }}>
        <strong>2. Record what an AI tool answered</strong>
        <p style={hint}>Ask the question in the tool yourself, then note whether your business was linked, only named, or absent, and the sites it cited. Answers change from run to run: ask twice.</p>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" className="btn btn-secondary" disabled={asking || d.prompts.length === 0} onClick={() => void ask()}>{asking ? "Asking…" : "Check automatically"}</button>
          <span style={hint}>Asks ChatGPT, Gemini and Google AI your questions now and records each answer. Up to 12 answers a run; the questions checked least come first.</span>
          {askMsg ? <span role={askMsg.bad ? "alert" : "status"} style={{ fontSize: "0.8rem", fontWeight: 700, color: askMsg.bad ? "var(--danger, #EF4444)" : undefined }}>{askMsg.text}</span> : null}
        </div>
        <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
          <div><label style={lab} htmlFor="r-q">Question</label><select id="r-q" className="input" style={full} value={run.promptId} onChange={(e) => setRun({ ...run, promptId: e.target.value })}><option value="">Choose…</option>{d.prompts.map((p) => <option key={p.id} value={p.id}>{p.q.slice(0, 60)}</option>)}</select></div>
          <div><label style={lab} htmlFor="r-e">Tool</label><select id="r-e" className="input" style={full} value={run.engine} onChange={(e) => setRun({ ...run, engine: e.target.value as Engine })}>{ENGINES.map((e) => <option key={e} value={e}>{ENGINE_LABEL[e]}</option>)}</select></div>
          <div><label style={lab} htmlFor="r-o">Result</label><select id="r-o" className="input" style={full} value={run.outcome} onChange={(e) => setRun({ ...run, outcome: e.target.value as Outcome })}><option value="linked">Linked to my site</option><option value="mentioned">Named, no link</option><option value="absent">Not mentioned</option></select></div>
          <div><label style={lab} htmlFor="r-d">Date</label><input id="r-d" type="date" className="input" style={full} value={run.date} onChange={(e) => setRun({ ...run, date: e.target.value })} /></div>
        </div>
        <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
          <div><label style={lab} htmlFor="r-s">Sites it cited (one per line)</label><textarea id="r-s" className="input" style={full} rows={3} value={run.sources} onChange={(e) => setRun({ ...run, sources: e.target.value })} /></div>
          <div><label style={lab} htmlFor="r-n">Businesses it named instead (one per line)</label><textarea id="r-n" className="input" style={full} rows={3} value={run.named} onChange={(e) => setRun({ ...run, named: e.target.value })} /></div>
        </div>
        <div><button type="button" className="btn btn-primary" disabled={!run.promptId} onClick={() => { const r: Run = { id: uid("rn"), date: run.date, engine: run.engine, promptId: run.promptId, outcome: run.outcome, sources: parseDomains(run.sources), named: run.named.split("\n").map((x) => x.trim()).filter(Boolean) }; void onSave("runs", [...d.runs, r]); setRun({ ...run, sources: "", named: "" }); }}>Save this answer</button></div>
      </div>

      {d.runs.length ? (
        <div className="card" style={{ display: "grid", gap: 10 }}>
          <strong>Your visibility</strong>
          <div style={{ display: "flex", gap: 22, flexWrap: "wrap" }}>
            <div><div style={hint}>Named or linked</div><strong style={{ fontSize: "1.6rem" }}>{v.all.rate}%</strong><span style={hint}> of {v.all.runs} answers</span></div>
            <div><div style={hint}>Linked to your site</div><strong style={{ fontSize: "1.6rem" }}>{v.all.linkRate}%</strong></div>
          </div>
          {v.small ? <p style={{ ...hint, color: "#B45309" }}>Fewer than 20 answers recorded: treat these numbers as a rough picture, not a trend. Answers change run to run.</p> : null}
          {[["By tool", v.byEngine.map((e) => [ENGINE_LABEL[e.engine], e.v] as const)], ["By kind of question", v.byTag.map((t) => [t.tag, t.v] as const)], ["By month", v.byMonth.map((m) => [m.month, m.v] as const)]].map(([title, rows]) => (
            <div key={title as string}><strong style={{ fontSize: "0.8rem" }}>{title as string}</strong>
              {(rows as readonly (readonly [string, ReturnType<typeof visibility>["all"]])[]).map(([name, x]) => <div key={name} style={{ display: "flex", gap: 10, fontSize: "0.8rem", alignItems: "center" }}><span style={{ width: 110 }}>{name}</span><div style={{ flex: 1, height: 6, background: "var(--border)", borderRadius: 6, overflow: "hidden" }}><div style={{ width: `${x.rate}%`, height: "100%", background: "var(--accent)" }} /></div><span style={{ width: 120, textAlign: "right" }}>{x.rate}% of {x.runs}</span></div>)}
            </div>
          ))}
        </div>
      ) : null}

      {src.length ? (
        <div className="card" style={{ display: "grid", gap: 8 }}>
          <strong>Who gets cited instead of you</strong>
          <p style={hint}>The sites the tools cited, by kind (grouped by name, so a guess). Pick the two easiest to appear on.</p>
          {src.map((g) => <div key={g.kind} style={{ fontSize: "0.82rem" }}><strong>{SOURCE_LABEL[g.kind]}:</strong> {g.domains.map((x) => `${x.domain} (${x.n})`).join(", ")}</div>)}
        </div>
      ) : null}

      {d.runs.length ? (
        <details className="card"><summary style={{ cursor: "pointer", fontWeight: 700 }}>All recorded answers ({d.runs.length})</summary>
          <div style={{ display: "grid", gap: 4, marginTop: 8 }}>{d.runs.slice().reverse().map((r) => <div key={r.id} style={{ display: "flex", gap: 8, fontSize: "0.78rem", alignItems: "center" }}><span style={{ width: 80 }}>{r.date}</span><span style={{ width: 80 }}>{ENGINE_LABEL[r.engine]}</span><span style={{ width: 80 }}>{r.outcome}</span><span style={{ flex: 1, overflowWrap: "anywhere" }}>{promptOf(r.promptId)}</span><button type="button" className="btn btn-ghost" aria-label="Remove answer" onClick={() => void onSave("runs", d.runs.filter((x) => x.id !== r.id))}>✕</button></div>)}</div>
        </details>
      ) : null}
    </div>
  );
}

function Links({ d, onSave }: { d: Extras; onSave: <K extends keyof Extras>(k: K, v: Extras[K]) => Promise<void> }) {
  const [mine, setMine] = useState("");
  const [name, setName] = useState("");
  const [theirs, setTheirs] = useState("");
  const [m, setM] = useState({ url: "", linked: false, note: "" });
  const gap = useMemo(() => linkGap(d.links.ours, d.links.theirs), [d.links]);
  const set = (patch: Partial<Extras["links"]>) => void onSave("links", { ...d.links, ...patch });
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="card" style={{ display: "grid", gap: 8 }}>
        <strong>Link gap: who links to your competitors but not to you</strong>
        <p style={hint}>Export the list of linking sites (referring domains) for your site and for up to three competitors from the backlink tool you use, and paste them here. One domain per line, or a CSV with the domain first. The comparison is done here.</p>
        <div><label style={lab} htmlFor="l-mine">Sites linking to you ({d.links.ours.length})</label><textarea id="l-mine" className="input" style={{ ...full, ...mono }} rows={3} value={mine} onChange={(e) => setMine(e.target.value)} /><div style={{ marginTop: 6 }}><button type="button" className="btn btn-secondary" disabled={!mine.trim()} onClick={() => { set({ ours: parseDomains(mine) }); setMine(""); }}>Save your list</button></div></div>
        {d.links.theirs.map((t) => <div key={t.name} style={{ display: "flex", gap: 8, fontSize: "0.82rem", alignItems: "center" }}><strong>{t.name}</strong><span style={hint}>{t.domains.length} linking sites</span><button type="button" className="btn btn-ghost" onClick={() => set({ theirs: d.links.theirs.filter((x) => x.name !== t.name) })}>Remove</button></div>)}
        {d.links.theirs.length < 3 ? (
          <div style={{ display: "grid", gap: 6 }}>
            <input aria-label="Competitor name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Competitor name or website" />
            <textarea aria-label="Sites linking to the competitor" className="input" style={{ ...full, ...mono }} rows={3} value={theirs} onChange={(e) => setTheirs(e.target.value)} placeholder="Sites linking to this competitor" />
            <div><button type="button" className="btn btn-secondary" disabled={!name.trim() || !theirs.trim()} onClick={() => { set({ theirs: [...d.links.theirs, { name: name.trim(), domains: parseDomains(theirs) }] }); setName(""); setTheirs(""); }}>Add competitor</button></div>
          </div>
        ) : null}
        {gap.length ? (
          <div style={{ display: "grid", gap: 3, fontSize: "0.82rem" }}>
            <strong>{gap.length} sites to approach</strong>
            <p style={hint}>Sites that link to a competitor and not to you, the ones linking to more competitors first. Open each, see why it links, and ask only where you have something real to offer. Never buy links.</p>
            {gap.slice(0, 40).map((g) => <div key={g.domain}><a href={`https://${g.domain}`} target="_blank" rel="noopener noreferrer">{g.domain}</a> <span style={hint}>links to {g.links.join(", ")}</span></div>)}
          </div>
        ) : d.links.theirs.length ? <p style={hint}>No gap: every site that links to these competitors already links to you (or the lists are empty).</p> : null}
      </div>

      <div className="card" style={{ display: "grid", gap: 8 }}>
        <strong>Mentions of your business</strong>
        <p style={hint}>Record each place that mentions you and whether it links. For the ones that do not, ask politely for a link.</p>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <input aria-label="Address of the mention" className="input" style={{ flex: "1 1 260px" }} value={m.url} onChange={(e) => setM({ ...m, url: e.target.value })} placeholder="https://" />
          <label style={{ fontSize: "0.8rem", display: "inline-flex", gap: 4 }}><input type="checkbox" checked={m.linked} onChange={(e) => setM({ ...m, linked: e.target.checked })} />links to me</label>
          <button type="button" className="btn btn-secondary" disabled={!/^https?:\/\//i.test(m.url)} onClick={() => { set({ mentions: [...d.links.mentions, { id: uid("mn"), url: m.url.trim(), linked: m.linked, date: today(), note: m.note }] }); setM({ url: "", linked: false, note: "" }); }}>Add</button>
        </div>
        {d.links.mentions.map((x) => <div key={x.id} style={{ display: "flex", gap: 8, fontSize: "0.8rem", alignItems: "center" }}><span style={{ color: x.linked ? "#16A34A" : "#B45309", width: 90 }}>{x.linked ? "Linked" : "No link yet"}</span><a style={{ flex: 1, overflowWrap: "anywhere" }} href={x.url} target="_blank" rel="noopener noreferrer">{x.url}</a><button type="button" className="btn btn-ghost" onClick={() => set({ mentions: d.links.mentions.map((y) => (y.id === x.id ? { ...y, linked: !y.linked } : y)) })}>{x.linked ? "Mark unlinked" : "Mark linked"}</button><button type="button" className="btn btn-ghost" aria-label="Remove mention" onClick={() => set({ mentions: d.links.mentions.filter((y) => y.id !== x.id) })}>✕</button></div>)}
      </div>
    </div>
  );
}

function BrandPeople({ d, host, onSave }: { d: Extras; host: string; onSave: <K extends keyof Extras>(k: K, v: Extras[K]) => Promise<void> }) {
  const [b, setB] = useState<Brief>(d.brief);
  const [copied, setCopied] = useState("");
  const gaps = briefGaps(b);
  const line = definitionLine(b);
  const setDiff = (i: number, patch: Partial<Brief["differentiators"][number]>) => setB({ ...b, differentiators: b.differentiators.map((x, n) => (n === i ? { ...x, ...patch } : x)) });
  const copy = async (t: string, what: string) => { try { await navigator.clipboard.writeText(t); setCopied(what); window.setTimeout(() => setCopied(""), 2000); } catch { setCopied("Copy is blocked in this browser."); } };
  const upPerson = (id: string, patch: Partial<Person>) => void onSave("people", d.people.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="card" style={{ display: "grid", gap: 8 }}>
        <strong>Brand brief</strong>
        <p style={hint}>One definition, repeated the same way everywhere: AI tools describe a business from the words used about it.</p>
        <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
          {([["name", "Business name"], ["category", "What kind of business (a dental clinic)"], ["whom", "Who it serves"], ["where", "Where it works"]] as const).map(([k, l]) => <div key={k}><label style={lab} htmlFor={`b-${k}`}>{l}</label><input id={`b-${k}`} className="input" style={full} value={b[k]} onChange={(e) => setB({ ...b, [k]: e.target.value })} /></div>)}
        </div>
        <strong style={{ fontSize: "0.82rem" }}>What sets you apart, with proof</strong>
        {b.differentiators.map((x, i) => <div key={i} style={{ display: "grid", gap: 6, gridTemplateColumns: "1fr 1fr 36px" }}><input aria-label={`Differentiator ${i + 1}`} className="input" value={x.text} onChange={(e) => setDiff(i, { text: e.target.value })} placeholder="Same-day crowns" /><input aria-label={`Proof ${i + 1}`} className="input" value={x.proof} onChange={(e) => setDiff(i, { proof: e.target.value })} placeholder="The proof: a number, a certificate, a client" /><button type="button" className="btn btn-ghost" aria-label="Remove" onClick={() => setB({ ...b, differentiators: b.differentiators.filter((_, n) => n !== i) })}>✕</button></div>)}
        <div><button type="button" className="btn btn-secondary" disabled={b.differentiators.length >= 5} onClick={() => setB({ ...b, differentiators: [...b.differentiators, { text: "", proof: "" }] })}>+ Add</button></div>
        <div><label style={lab} htmlFor="b-not">What you are not (if another business shares your name)</label><input id="b-not" className="input" style={full} value={b.not} onChange={(e) => setB({ ...b, not: e.target.value })} /></div>
        {line ? <div style={{ fontSize: "0.84rem" }}><strong>Your one-line definition:</strong> {line} <button type="button" className="btn btn-ghost" onClick={() => void copy(line, "Copied the definition.")}>Copy</button></div> : null}
        <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
          <div><label style={lab} htmlFor="b-short">About text, about 50 words</label><textarea id="b-short" className="input" style={full} rows={3} value={b.short} onChange={(e) => setB({ ...b, short: e.target.value })} /><span style={hint}>{b.short.split(/\s+/).filter(Boolean).length} words</span></div>
          <div><label style={lab} htmlFor="b-long">About text, about 100 words</label><textarea id="b-long" className="input" style={full} rows={3} value={b.long} onChange={(e) => setB({ ...b, long: e.target.value })} /><span style={hint}>{b.long.split(/\s+/).filter(Boolean).length} words</span></div>
        </div>
        {gaps.length ? <p style={{ ...hint, color: "#B45309" }}>Still missing: {gaps.join(", ")}.</p> : <p style={{ ...hint, color: "#16A34A" }}>The brief is complete.</p>}
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}><button type="button" className="btn btn-primary" onClick={() => void onSave("brief", b)}>Save the brief</button>{copied ? <span role="status" style={hint}>{copied}</span> : null}</div>
      </div>

      <div className="card" style={{ display: "grid", gap: 10 }}>
        <strong>People: authors, owners and reviewers</strong>
        <p style={hint}>Real people with real experience. State only credentials you can show. For health, money, legal and safety topics add a qualified reviewer.</p>
        {d.people.map((p) => (
          <div key={p.id} style={{ display: "grid", gap: 6, borderTop: "1px solid var(--border)", paddingTop: 8 }}>
            <div style={{ display: "grid", gap: 6, gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
              <input aria-label="Name" className="input" value={p.name} onChange={(e) => upPerson(p.id, { name: e.target.value })} />
              <input aria-label="Role" className="input" value={p.role} placeholder="Role" onChange={(e) => upPerson(p.id, { role: e.target.value })} />
              <input aria-label="Photo address" className="input" value={p.photo} placeholder="Photo address (https://)" onChange={(e) => upPerson(p.id, { photo: e.target.value })} />
            </div>
            <textarea aria-label="Bio" className="input" style={full} rows={2} value={p.bio} placeholder="About 80 words on their real experience" onChange={(e) => upPerson(p.id, { bio: e.target.value })} />
            <input aria-label="Credentials" className="input" value={p.credentials} placeholder="Credentials you can show (separate with ;)" onChange={(e) => upPerson(p.id, { credentials: e.target.value })} />
            <textarea aria-label="Profile links" className="input" style={{ ...full, ...mono }} rows={2} value={p.sameAs.join("\n")} placeholder="Profile links, one per line (LinkedIn, Google Scholar…)" onChange={(e) => upPerson(p.id, { sameAs: e.target.value.split("\n") })} />
            <label style={{ fontSize: "0.8rem", display: "inline-flex", gap: 4 }}><input type="checkbox" checked={p.reviewer} onChange={(e) => upPerson(p.id, { reviewer: e.target.checked })} />Reviews content (shows “Reviewed by”)</label>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button type="button" className="btn btn-secondary" onClick={() => void copy(`<script type="application/ld+json">${JSON.stringify(personJsonLd(p, b.name || host)).replace(/</g, "\\u003c")}</script>`, "Copied the Person markup.")}>Copy Person markup</button>
              <button type="button" className="btn btn-secondary" onClick={() => void copy(authorBoxHtml(p), "Copied the author box.")}>Copy author box</button>
              <button type="button" className="btn btn-ghost" onClick={() => void onSave("people", d.people.filter((x) => x.id !== p.id))}>Remove</button>
            </div>
          </div>
        ))}
        <div><button type="button" className="btn btn-secondary" disabled={d.people.length >= 12} onClick={() => void onSave("people", [...d.people, { id: uid("pe"), name: "New person", role: "", bio: "", credentials: "", photo: "", sameAs: [], reviewer: false }])}>+ Add a person</button></div>
      </div>
    </div>
  );
}
