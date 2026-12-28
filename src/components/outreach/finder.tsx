"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DEPARTMENTS, INDUSTRIES, LEVELS, SIZES } from "@/lib/outreach/model";
import { emptyFilters, isEmpty, type CompanyRow, type Filters } from "@/lib/outreach/search";
import { dialCodeFor } from "@/lib/outreach/dial-codes";
import { BASIS_LABEL, STATUS_DOT, hint, post, row, type Act, type Snap } from "./api";
import { SerpSearch } from "./serp-search";
import type { LeftOut } from "@/lib/outreach/extras";
import { confirmDialog, promptDialog } from "@/components/ui/dialogs";

type Kind = "people" | "companies";
interface Person { id: string; firstName: string; lastName: string; title: string; company: string; domain: string; email: string; emailStatus: keyof typeof STATUS_DOT; location?: string; industry?: string; linkedin: string; list: string; level: string; dept: string; basis: keyof typeof BASIS_LABEL }
interface Result { kind: Kind; total: number; people: Person[]; companies: CompanyRow[]; empty: boolean }
interface LiRow { capturedAt?: number; email: string; emailStatus: keyof typeof STATUS_DOT; phone: string; id: string; kind: "person" | "company"; url: string; firstName: string; lastName: string; headline: string; title: string; company: string; domain: string; location: string; industry: string; managementLevel: string; department: string; companySize: string; founded?: number; skills: string[]; specialities: string[] }
interface LiResult { backend: string; kind: "person" | "company"; total: number; rows: LiRow[]; empty: boolean }
interface LiStatus { backend: string; people: number; companies: number; credits: number | null; emailPrice: number; phonePrice: number; aiUsed: number; aiLimit: number; smtpProbe: boolean; phoneProvider: boolean; googleSet?: boolean; googleUsed?: number; googleLimit?: number; brightSet?: boolean }
interface Recent { at: number; kind: Kind; filters: Filters; label: string }

// The two Google search terms that are always on the form. Both can be changed; the phone code follows the location chosen.
const DEFAULT_EMAIL = "@gmail.com";
const DEFAULT_CODE = "+91";
const blank = (): Filters => ({ ...emptyFilters(), email: DEFAULT_EMAIL, phoneCode: DEFAULT_CODE });
// The defaults fill a field that is missing (an older saved search), never one the person emptied: an empty Email id means no email term on Google.
const withTerms = (x: Partial<Filters>): Filters => ({ ...blank(), ...x, email: x.email ?? DEFAULT_EMAIL, phoneCode: x.phoneCode ?? DEFAULT_CODE });

const RECENT_KEY = "outreach.recent-searches";
const readRecent = (): Recent[] => { try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]"); return Array.isArray(v) ? v.slice(0, 8) : []; } catch { return []; } };
const writeRecent = (r: Recent[]) => { try { localStorage.setItem(RECENT_KEY, JSON.stringify(r.slice(0, 8))); } catch { /* private window: recents just aren't remembered */ } };

const describe = (f: Filters): string => {
  const parts = [...f.jobTitles, ...f.levels, ...f.departments, ...f.industries, ...f.locations, ...f.sizes, ...f.skills, ...f.specialities, f.company, [f.firstName, f.lastName].filter(Boolean).join(" ")].filter(Boolean);
  if (f.revenueFrom !== undefined || f.revenueTo !== undefined) parts.push(`revenue ${f.revenueFrom ?? ""}–${f.revenueTo ?? ""}`);
  if (f.foundedFrom !== undefined || f.foundedTo !== undefined) parts.push(`founded ${f.foundedFrom ?? ""}–${f.foundedTo ?? ""}`);
  return parts.slice(0, 5).join(", ") || "All";
};

function Chips({ value, onChange, placeholder, onDone }: { value: string[]; onChange: (v: string[]) => void; placeholder: string; onDone?: () => void }) {
  const [text, setText] = useState("");
  const add = () => { const t = text.trim().replace(/,$/, ""); if (t && !value.some((v) => v.toLowerCase() === t.toLowerCase()) && value.length < 12) onChange([...value, t]); setText(""); if (t) onDone?.(); };
  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 4 }}>
        {value.map((v) => <span key={v} style={{ background: "var(--bg-hover, #eee)", borderRadius: 12, padding: "2px 8px", fontSize: "0.78rem" }}>{v} <button aria-label={`Remove ${v}`} onClick={() => onChange(value.filter((x) => x !== v))} style={{ border: 0, background: "none", cursor: "pointer" }}>×</button></span>)}
      </div>
      <input className="input" aria-label={placeholder} placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); } }} onBlur={add} style={{ width: "100%", boxSizing: "border-box" }} />
    </div>
  );
}

function Pick({ options, value, onChange, label, onDone }: { options: readonly string[]; value: string[]; onChange: (v: string[]) => void; label: string; onDone?: () => void }) {
  const [q, setQ] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const chose = (v: string[]) => { onChange(v); if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => onDone?.(), 700); };
  const shown = options.filter((o) => o.toLowerCase().includes(q.toLowerCase()));
  return (
    <div role="group" aria-label={label}>
      {options.length > 8 ? <input className="input" aria-label={`Search ${label}`} placeholder="Type to narrow the list" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: "100%", boxSizing: "border-box", marginBottom: 4 }} /> : null}
      <div style={{ maxHeight: 190, overflowY: "auto", border: "1px solid var(--border)", borderRadius: 8, padding: 6 }}>
        {shown.map((o) => <label key={o} style={{ display: "block", fontSize: "0.82rem", padding: "2px 0", cursor: "pointer" }}><input type="checkbox" checked={value.includes(o)} onChange={(e) => chose(e.target.checked ? [...value, o] : value.filter((x) => x !== o))} /> {o}</label>)}
        {!shown.length ? <span style={hint}>No match.</span> : null}
      </div>
    </div>
  );
}

function Range({ from, to, onChange, a, b, min, onDone }: { from?: number; to?: number; onChange: (f?: number, t?: number) => void; a: string; b: string; min?: number; onDone?: () => void }) {
  const enter = (e: React.KeyboardEvent) => { if (e.key === "Enter") onDone?.(); };
  const n = (v: string) => (v === "" ? undefined : Math.max(0, Number(v)));
  return (
    <div style={row}>
      <input className="input" type="number" min={min ?? 0} aria-label={a} placeholder={a} value={from ?? ""} onChange={(e) => onChange(n(e.target.value), to)} onKeyDown={enter} style={{ flex: 1, minWidth: 0 }} />
      <input className="input" type="number" min={min ?? 0} aria-label={b} placeholder={b} value={to ?? ""} onChange={(e) => onChange(from, n(e.target.value))} onKeyDown={enter} style={{ flex: 1, minWidth: 0 }} />
    </div>
  );
}

function Section({ title, placeholder, summary, count, open, onToggle, children }: { title: string; placeholder: string; summary?: string; count: number; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div style={{ borderBottom: "1px solid var(--border)" }}>
      <button onClick={onToggle} aria-expanded={open} style={{ display: "block", width: "100%", textAlign: "left", border: 0, background: "none", padding: "10px 12px", cursor: "pointer" }}>
        <div style={{ fontWeight: 700, fontSize: "0.88rem", display: "flex", alignItems: "center" }}>
          <span>{title}{count ? <span style={{ marginLeft: 6, background: "var(--accent)", color: "#fff", borderRadius: 10, padding: "0 7px", fontSize: "0.72rem" }}>{count}</span> : null}</span>
          <span aria-hidden style={{ marginLeft: "auto", color: "var(--text-muted)", fontSize: "0.8rem" }}>{open ? "▾" : "▸"}</span>
        </div>
        {open || !summary ? <div style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>{placeholder}</div> : <div style={{ color: "var(--text-primary)", fontSize: "0.8rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={summary}>{summary}</div>}
      </button>
      {open ? <div style={{ padding: "0 12px 12px" }}>{children}</div> : null}
    </div>
  );
}

/** A LinkedIn address safe to open: https on linkedin.com only (a captured row can hold anything). */
const liHref = (url: string | undefined): string => {
  try { const u = new URL(String(url ?? "")); return u.protocol === "https:" && /(^|\.)linkedin\.com$/i.test(u.hostname) ? u.href : ""; } catch { return ""; }
};

function LiView({ res, searching, searched, page, snap, act, go, back, setMsg, msg, info, filters, refresh }: { res: LiResult; searching: boolean; searched: string; page: number; snap: Snap; act: Act; go: (pg: number) => void; back: () => void; setMsg: (m: string) => void; msg: string; info: LiStatus | null; filters: Filters; refresh: () => void }) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState("");
  const [newName, setNewName] = useState("");
  const [adding, setAdding] = useState(false);
  const ids = [...sel];
  const NEW = "__new";
  const whyNot = !ids.length ? "Tick the people you want to add first." : !target ? "Choose a list, or create a new one, first." : target === NEW && !newName.trim() ? "Type a name for the new list." : "";
  /** Adds the ticked rows to the chosen list; a new list is created first when "Create new list" is chosen. */
  async function addToList() {
    if (adding) return;
    if (whyNot) { setMsg(whyNot); return; }
    setAdding(true);
    let listId = target;
    if (target === NEW) {
      const made = await act({ action: "createList", name: newName.trim() });
      if (!made.ok || typeof made.data.id !== "string") { setAdding(false); setMsg(made.ok ? "Could not create the list." : made.error); return; }
      listId = made.data.id;
    }
    const r = await act({ action: "liToList", ids, listId });
    setAdding(false);
    if (!r.ok) { setMsg(r.error); return; }
    setMsg(`Added ${r.data.added} to ${target === NEW ? `the new list "${newName.trim()}"` : "the list"}${Number(r.data.duplicates) ? `, ${r.data.duplicates} already there` : ""}.`);
    if (target === NEW) { setNewName(""); setTarget(listId); }
    refresh();
  }
  const people = res.kind === "person";
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const [working, setWorking] = useState("");
  const [finding, setFinding] = useState(false);
  async function reveal(r: LiRow, what: "email" | "phone") {
    const domain = "";
    setWorking(`${r.id}:${what}`);
    const out = await act({ action: "liReveal", id: r.id, what, domain });
    setWorking("");
    setMsg(out.ok ? String(out.data.note || (what === "email" ? "Email revealed." : "Phone revealed.")) : out.error);
    if (out.ok) { go(page); refresh(); }
  }
  const nameOf = (r: LiRow) => `${r.firstName} ${r.lastName}`.trim() || "This person";
  /** One person's email from their name and company website (name patterns, mail-server check, mailbox check where allowed). */
  async function findFor(r: LiRow, domain: string): Promise<{ ok: boolean; note: string }> {
    setWorking(`${r.id}:email`);
    const out = await act({ action: "liReveal", id: r.id, what: "email", domain });
    setWorking("");
    return { ok: out.ok, note: out.ok ? String(out.data.note || "Email found.") : out.error };
  }
  /** The row's Find email button: asks for the company website when none is saved. */
  async function findOne(r: LiRow) {
    let domain = r.domain;
    if (!domain) {
      const typed = await promptDialog(`Company website for ${nameOf(r)}${r.company ? ` at ${r.company}` : ""} (for example acme.com):`, "");
      if (!typed || !typed.trim()) return;
      domain = typed.trim();
    }
    const o = await findFor(r, domain);
    setMsg(`${nameOf(r)}: ${o.note}`);
    if (o.ok) { go(page); refresh(); }
  }
  /** Find email for everyone ticked who has none. People whose company website isn't saved are skipped (use their own button). */
  async function findTicked() {
    const todo = res.rows.filter((x) => sel.has(x.id) && !x.email);
    if (!ids.length) { setMsg("Tick the people you want to find emails for first."); return; }
    if (!todo.length) { setMsg("Everyone ticked already has an email."); return; }
    const ready = todo.filter((x) => x.domain).slice(0, 20);
    const noSite = todo.filter((x) => !x.domain).length;
    if (!ready.length) { setMsg(`None of the ${todo.length} ticked people has a company website saved. Use the Find email button on each row and type the website.`); return; }
    setFinding(true);
    let found = 0;
    for (let i = 0; i < ready.length; i++) {
      setMsg(`Finding emails… ${i + 1} of ${ready.length}`);
      const o = await findFor(ready[i], ready[i].domain);
      if (o.ok) found++;
    }
    setFinding(false);
    setMsg(`Found ${found} of ${ready.length} emails.${noSite ? ` ${noSite} more have no company website saved: use Find email on their row.` : ""}${todo.filter((x) => x.domain).length > 20 ? " Only the first 20 were tried; run it again for the rest." : ""}`);
    go(page); refresh();
  }
  return (
    <div>
      <div style={{ ...row, justifyContent: "space-between", marginBottom: 8 }}>
        <strong>{searching ? "Searching…" : res.total > 0 ? `${res.total} ${people ? "people" : "companies"} found in your LinkedIn database` : ""}</strong>
        <span style={row}>
          {info ? <span style={hint}>{info.credits === null ? "Unlimited credits" : `${info.credits} credits`}</span> : null}
          <a className="btn btn-ghost" href={`/api/outreach/export?source=linkedin&kind=${res.kind}&filters=${encodeURIComponent(JSON.stringify(filters))}`}>Export CSV</a>
        </span>
      </div>
      <div style={{ marginBottom: 6 }}><button className="btn btn-ghost" onClick={back}>← Back to search</button></div>
      {res.empty ? <p style={hint}>No filters are set, so this is everything, newest first.</p> : null}
      <div style={{ ...row, marginBottom: 8 }}>
        <select className="input" aria-label="Add selected to list" value={target} onChange={(e) => setTarget(e.target.value)}><option value="">Add to list…</option>{snap.lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}<option value={NEW}>＋ Create new list…</option></select>
        {target === NEW ? <input className="input" aria-label="New list name" placeholder="New list name" value={newName} maxLength={80} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void addToList(); }} style={{ maxWidth: 220 }} /> : null}
        <button className="btn btn-secondary" disabled={adding} title={whyNot || undefined} onClick={() => void addToList()}>{adding ? "Adding…" : "Add"}</button>
        {people ? <button className="btn btn-secondary" disabled={finding} title={`Finds each ticked person's email from their name and company website${info ? ` (${info.emailPrice} credits per confirmed email; guesses are free)` : ""}`} onClick={() => void findTicked()}>{finding ? "Finding…" : "Find emails"}</button> : null}
        {people ? <button className="btn btn-ghost" title="Records the opt-out, erases them from your database and lists, and blocks them from being captured again" onClick={async () => { if (!ids.length) { setMsg("Tick the people you want to opt out first."); return; } if (!(await confirmDialog(`Opt out and erase ${ids.length}? They are removed everywhere and can't be captured again.`))) return; let n = 0; for (const r of res.rows.filter((x) => sel.has(x.id))) { const o = await act({ action: "suppress", kind: "linkedin", value: r.url, reason: "opted out" }); if (o.ok) n++; } setMsg(`Opted out and erased ${n}.`); setSel(new Set()); go(page); refresh(); }}>Opt out & erase</button> : null}
        <button className="btn btn-ghost" style={{ color: "#EF4444" }} onClick={async () => { if (!ids.length) { setMsg("Tick the people you want to delete first."); return; } if (!(await confirmDialog(`Delete ${ids.length} from your LinkedIn database? This can't be undone.`))) return; const r = await act({ action: "liDelete", ids }); setMsg(r.ok ? `Deleted ${r.data.removed}.` : r.error); if (r.ok) { setSel(new Set()); go(page); } }}>Delete selected</button>
      </div>
      {msg ? <p role="status" style={{ ...hint, color: "var(--text-primary)", margin: "0 0 8px" }}>{msg}</p> : null}
      <div className="card" style={{ padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
          <thead><tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)" }}><th style={{ padding: 8 }}><input type="checkbox" aria-label="Select all" checked={res.rows.length > 0 && res.rows.every((r) => sel.has(r.id))} onChange={(e) => setSel(e.target.checked ? new Set(res.rows.map((r) => r.id)) : new Set())} /></th>{people ? <><th>Name</th><th>Job title</th><th>Company</th><th>Location</th><th>Email</th><th>Phone</th><th>LinkedIn</th><th>Saved</th></> : <><th>Company</th><th>Industry</th><th>Location</th><th>Size</th><th>Founded</th></>}</tr></thead>
          <tbody>
            {res.rows.map((r) => (
              <tr key={r.id} style={{ borderBottom: "1px solid var(--border)" }}>
                <td style={{ padding: 8 }}><input type="checkbox" aria-label={`Select ${r.firstName || r.company}`} checked={sel.has(r.id)} onChange={() => toggle(r.id)} /></td>
                {people ? (
                  <>
                    <td style={{ fontWeight: 600 }}>{liHref(r.url) ? <a href={liHref(r.url)} target="_blank" rel="noopener noreferrer">{`${r.firstName} ${r.lastName}`.trim() || "Profile"}</a> : `${r.firstName} ${r.lastName}`.trim() || "–"}</td>
                    <td>{r.title || r.headline || "–"}</td>
                    <td>{r.company || "–"}</td>
                    <td>{r.location || "–"}</td>
                  </>
                ) : (
                  <>
                    <td><div style={{ fontWeight: 600 }}><a href={r.url} target="_blank" rel="noopener noreferrer">{r.company}</a></div><div style={hint}>{r.domain}</div></td>
                    <td>{r.industry || "—"}</td>
                    <td>{r.location || "—"}</td>
                    <td>{r.companySize || "—"}</td>
                    <td>{r.founded ?? "—"}</td>
                  </>
                )}
                {people ? (
                  <>
                    <td>{r.email ? <span title={STATUS_DOT[r.emailStatus]?.[1]}><span aria-hidden style={{ display: "inline-block", width: 8, height: 8, borderRadius: 8, background: (STATUS_DOT[r.emailStatus] ?? STATUS_DOT.unknown)[0], marginRight: 5 }} />{r.email}<span style={hint}> {(STATUS_DOT[r.emailStatus] ?? STATUS_DOT.unknown)[1]}</span></span> : <button className="btn btn-secondary" disabled={finding || working === `${r.id}:email`} onClick={() => void findOne(r)}>{working === `${r.id}:email` ? "Looking…" : "Find email"}</button>}</td>
                    <td>{r.phone ? r.phone : info?.phoneProvider ? <button className="btn btn-secondary" disabled={working === `${r.id}:phone`} onClick={() => reveal(r, "phone")}>{working === `${r.id}:phone` ? "Looking…" : `Reveal phone (${info.phonePrice})`}</button> : <span style={hint} title="Needs a phone data provider on the server">—</span>}</td>
                    <td style={{ whiteSpace: "nowrap" }}>{liHref(r.url) ? <a href={liHref(r.url)} target="_blank" rel="noopener noreferrer" title={liHref(r.url)}>View on LinkedIn ↗</a> : <span style={hint} title="No LinkedIn address was saved for this person">—</span>}</td>
                    <td style={{ whiteSpace: "nowrap", color: "var(--text-muted)" }}>{r.capturedAt ? new Date(r.capturedAt).toLocaleString() : "–"}</td>
                  </>
                ) : null}
              </tr>
            ))}
            {searching ? <tr><td colSpan={9} style={{ padding: 16, color: "var(--text-muted)" }} role="status">{searched || "Searching…"}</td></tr> : !res.rows.length ? <tr><td colSpan={9} style={{ padding: 16, color: "var(--text-muted)" }}>{searched && searched !== "Searching…" ? <><strong>{searched}</strong><br /></> : null}Nothing matches. The database holds what you captured from LinkedIn with the extension and what the AI Employee read from Google; search again with other words, capture more pages, or loosen the filters.</td></tr> : null}
          </tbody>
        </table>
      </div>
      <div style={{ ...row, justifyContent: "flex-end", marginTop: 8 }}>
        <span style={hint}>{res.total > 0 ? `Page ${page + 1} of ${Math.max(1, Math.ceil(res.total / 50))} · ${res.total} ${people ? "people" : "companies"}, 50 to a page` : ""}</span>
        <button className="btn btn-ghost" disabled={page === 0} onClick={() => go(page - 1)}>Previous</button>
        <button className="btn btn-ghost" disabled={(page + 1) * 50 >= res.total} onClick={() => go(page + 1)}>Next</button>
      </div>
    </div>
  );
}

export function Finder({ snap, act }: { snap: Snap; act: Act }) {
  const [mounted, setMounted] = useState(false);
  const [kind, setKind] = useState<Kind>("people");
  const [f, setF] = useState<Filters>(blank());
  const [open, setOpen] = useState<string>("title");
  const [ai, setAi] = useState("");
  const [useAi, setUseAi] = useState(true); // the LM Studio agent writes the searches and reads the results; the built-in rules take over when it is off
  const [strict, setStrict] = useState(false); // keep the email and phone terms in every Google query (few people) instead of widening to title and place
  const [google, setGoogle] = useState(true); // also find new people on Google when the form is searched
  const [gpage, setGpage] = useState(0); // the next Google results page for the current form
  const [gmore, setGmore] = useState(false); // "Find more on Google" has something left to read
  const [gjob, setGjob] = useState(""); // the running deep search, so Stop can reach it
  const [gleft, setGleft] = useState<LeftOut[]>([]); // who the last search left out, and what their text did not show
  const [gvar, setGvar] = useState(0); // and the search variant it belongs to (strict to loose)
  const [gmsg, setGmsg] = useState("");
  const [res, setRes] = useState<Result | null>(null);
  const [source, setSource] = useState<"linkedin" | "lists">("linkedin");
  const [li, setLi] = useState<LiStatus | null>(null);
  const [lires, setLires] = useState<LiResult | null>(null);
  const [searching, setSearching] = useState(false); // the results view is shown from the moment a LinkedIn search starts
  const [page, setPage] = useState(0);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [saveName, setSaveName] = useState("");
  const [showLoad, setShowLoad] = useState(false);
  const [target, setTarget] = useState("");
  const [det, setDet] = useState({ managementLevel: "", department: "", industry: "", location: "", companySize: "" });

  const refreshLi = useCallback(async () => { const r = await post({ action: "liStatus" }); if (r.ok) setLi(r.data as unknown as LiStatus); }, []);
  useEffect(() => { setMounted(true); setRecent(readRecent()); void refreshLi(); }, [refreshLi]);
  const upd = (p: Partial<Filters>) => setF((x) => ({ ...x, ...p }));
  // Choosing a location changes the phone code to that country's (+91 for India, +1 for the United States, ...). It can still be edited afterwards.
  const placeKey = f.locations.join("|");
  const placeSeen = useRef(placeKey);
  useEffect(() => {
    if (placeSeen.current === placeKey) return;
    placeSeen.current = placeKey;
    const code = dialCodeFor(f.locations);
    if (code) setF((x) => (x.phoneCode === code ? x : { ...x, phoneCode: code }));
  }, [placeKey, f.locations]);
  const person = kind === "people";
  const toggle = (k: string) => setOpen(open === k ? "" : k);
  const shrink = (k: string) => setOpen((o) => (o === k ? "" : o)); // after writing or choosing, the section shrinks to show what was entered

  const run = useCallback(async (k: Kind, filters: Filters, pg = 0) => {
    setBusy(true); setMsg("");
    const fromLinkedin = source === "linkedin";
    const r = fromLinkedin ? await post({ action: "liSearch", kind: k === "people" ? "person" : "company", filters, page: pg }) : await post({ action: "search", kind: k, filters, page: pg });
    setBusy(false);
    if (!r.ok) { setMsg(r.error); return; }
    if (fromLinkedin) { setLires(r.data as unknown as LiResult); setRes(null); } else { setRes(r.data as unknown as Result); setLires(null); }
    setPage(pg); setSel(new Set());
    if (pg === 0 && !isEmpty(filters)) { const next = [{ at: Date.now(), kind: k, filters, label: describe(filters) }, ...readRecent().filter((x) => JSON.stringify(x.filters) !== JSON.stringify(filters))]; writeRecent(next); setRecent(next.slice(0, 8)); }
  }, [source]);

  const load = (k: Kind, filters: Filters) => { setKind(k); setF(withTerms(filters)); void run(k, withTerms(filters)); };

  /** The LinkedIn Database results view, empty, from the moment a search starts: the page never sits on the start screen while Google is searched. */
  function showSearching() {
    setLires({ backend: li?.backend ?? "", kind: "person", total: 0, rows: [], empty: false });
    setRes(null); setSearching(true); setGmsg("Searching…");
  }

  async function askAi() {
    if (source === "linkedin") showSearching();
    setBusy(true); setMsg("");
    const r = await act({ action: "aiSearch", text: ai, useAi });
    setBusy(false);
    if (!r.ok) { setMsg(r.error); setSearching(false); return; }
    const filters = withTerms({ ...(r.data.filters as Filters), email: f.email, phoneCode: f.phoneCode }); // the two terms on the form stay
    setKind("people"); setF(filters);
    setMsg(`${(r.data.understood as string[]).join(" · ") || "No filters recognised."}${r.data.why ? ` ${r.data.why}` : ""}`);
    // The sentence is also searched on Google (the AI Employee writes the operators, reads each result's title and description and saves the
    // people), then the LinkedIn database is searched and shows them with everyone else.
    await searchForm(false, { filters, text: ai });
  }

  /** Searching the form: first the AI Employee searches Google for the same people and saves them to the LinkedIn database, then the database
   *  (which now includes them) is searched and shown. `more` turns to the next page of Google results. */
  async function searchForm(more = false, over?: { filters: Filters; text: string }) {
    const flt = over?.filters ?? f;
    const k: Kind = over ? "people" : kind; // the sentence box always searches people
    if (source === "linkedin") showSearching();
    let found: LiRow[] = []; // the people this Google search found, shown first in the table whatever the database filters match
    if (source === "linkedin" && k === "people" && google && (!isEmpty(flt) || over?.text)) {
      setBusy(true); setGmsg("Searching…");
      // One query shows at most about 100 results, and a narrow one (title + email + place + phone) leaves a handful. So the server runs the search as
      // one job: every page of the query, then its variants (similar titles, other names of the place, ...), merging people by profile link until about
      // a hundred are found, the variants run out, or Google's daily searches do. This page polls its progress; Stop keeps what was found.
      type Job = { id: string; status: "running" | "done" | "stopped" | "failed"; variant: number; variants: number; label: string; page: number; people: number; pages: number; results: number; hits: number; added: number; left: number; readBy: number; odd: number; q: string; provider: string; country: string; dbError: string; used: number; limit: number; stop: string; agentWhy: string; withEmail: number; withPhone: number; nextVariant: number; nextPage: number; exhausted: boolean; leftOut: LeftOut[]; rows: LiRow[] };
      setGleft([]);
      const started = await act({ action: "googleDeepStart", filters: flt, text: over?.text ?? "", useAi, strict, variant: more ? gvar : 0, page: more ? gpage : 0 });
      let job = started.ok ? (started.data.job as Job) : null;
      let failed = started.ok ? "" : started.error;
      if (job) {
        setGjob(job.id);
        while (job.status === "running") {
          setGmsg(`Searching${job.label ? ` (${job.label})` : ""}: variant ${job.variant}${job.variants > 1 ? ` of ${job.variants}` : ""}, Google page ${job.page}… ${job.people} people found so far`);
          await new Promise((r) => setTimeout(r, 1500));
          const st = await act({ action: "googleDeepStatus", id: job.id });
          if (!st.ok) { failed = st.error; job = null; break; }
          job = st.data.job as Job;
        }
        setGjob("");
      }
      setBusy(false);
      if (!job) setGmsg(failed || "Google returned nothing for this search.");
      else {
        found = job.rows;
        setGvar(job.nextVariant); setGpage(job.nextPage); setGmore(!job.exhausted && job.status !== "failed" && job.pages > 0 && !/^Google search isn|used your/.test(job.stop));
        setGleft(job.leftOut);
        if (job.pages === 0) setGmsg(job.stop || "Google returned nothing for this search.");
        else setGmsg(`${found.length} people shown from ${job.pages} page${job.pages === 1 ? "" : "s"} (${job.variants > 1 ? `${job.variants} search variants available` : "1 search variant"}): ${job.results} results returned, ${job.hits} LinkedIn profiles/companies${job.odd ? `, ${job.odd} other links skipped` : ""}, ${job.added} new saved${job.withEmail || job.withPhone ? `, ${job.withEmail} show an email and ${job.withPhone} a phone number in their Google text (shown first)` : ""}${job.left ? `, ${job.left} left out (they do not show the email, phone or place asked for; listed below)` : ""}${job.readBy ? ", read by the AI agent" : useAi ? `. The AI agent did not answer${job.agentWhy ? ` (${job.agentWhy})` : ""}, so the results were read by fixed rules` : ""}${job.provider ? ` (${job.provider}${job.country ? `, searched from ${job.country}` : ""})` : ""}.${found.length < 100 && !job.stop && job.exhausted ? ` All ${job.variants} variants of this search are used up; remove the email or phone term or widen the place to find more.` : ""}${job.stop ? ` Stopped: ${job.stop}` : ""}${job.used && job.limit ? ` ${job.used}/${job.limit} paid Google searches used today.` : ""} Last search used: ${job.q}${job.dbError ? ` ${job.dbError}` : ""}`);
      }
      void refreshLi();
    } else { setGmsg(""); setGmore(false); setGleft([]); }
    if (!more) setGpage((p) => (source === "linkedin" && google ? p : 0));
    await run(k, flt);
    if (found.length) setLires((cur) => {
      if (!cur || cur.kind !== "person") return cur;
      const ids = new Set(found.map((x) => x.id));
      const rest = cur.rows.filter((x) => !ids.has(x.id));
      return { ...cur, rows: [...found, ...rest], total: cur.total + (found.length - (cur.rows.length - rest.length)) };
    });
    setSearching(false);
  }

  const ids = [...sel];
  const counts = { title: f.jobTitles.length, level: f.levels.length, dept: f.departments.length, loc: f.locations.length, ind: f.industries.length, skill: f.skills.length, size: f.sizes.length, rev: Number(f.revenueFrom !== undefined || f.revenueTo !== undefined), spec: f.specialities.length, found: Number(f.foundedFrom !== undefined || f.foundedTo !== undefined), co: Number(Boolean(f.company)), name: Number(Boolean(f.firstName || f.lastName)) };

  if (!mounted) return null;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(260px, 340px) 1fr", gap: 16, alignItems: "start" }}>
      <aside className="card" style={{ padding: 0, overflow: "hidden" }}>
        <div role="tablist" aria-label="Where to search" style={{ display: "flex", background: "var(--bg-hover, rgba(127,127,127,.08))" }}>
          {([["linkedin", "LinkedIn database"], ["lists", "My lists"]] as const).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={source === k} onClick={() => { setSource(k); setRes(null); setLires(null); setSearching(false); setMsg(""); }} style={{ flex: 1, padding: "8px 6px", border: 0, background: source === k ? "var(--bg-panel)" : "none", fontSize: "0.8rem", fontWeight: 700, cursor: "pointer" }}>{label}</button>
          ))}
        </div>
        <div style={{ display: "flex", borderBottom: "1px solid var(--border)" }}>
          {([["people", "Prospects"], ["companies", "Companies"]] as const).map(([k, label]) => (
            <button key={k} onClick={() => { setKind(k); setRes(null); setLires(null); }} style={{ flex: 1, padding: "12px 8px", border: 0, borderBottom: kind === k ? "3px solid var(--accent)" : "3px solid transparent", background: "none", fontWeight: 700, color: kind === k ? "var(--accent)" : "inherit", cursor: "pointer" }}>{label}</button>
          ))}
        </div>
        <div style={{ ...row, justifyContent: "space-between", padding: "12px" }}>
          <strong>Search filters</strong>
          <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
            <button onClick={() => setShowLoad(!showLoad)} style={{ border: 0, background: "none", cursor: "pointer", color: "inherit" }}>Load</button> | <button onClick={() => setSaveName(saveName ? "" : "My search")} style={{ border: 0, background: "none", cursor: "pointer", color: "inherit" }}>Save</button>
          </span>
        </div>
        {showLoad ? (
          <div style={{ padding: "0 12px 8px" }}>
            {snap.searches.length ? snap.searches.map((s) => <div key={s.id} style={{ ...row, justifyContent: "space-between" }}><button className="btn btn-ghost" onClick={() => { load(s.kind, s.filters); setShowLoad(false); }}>{s.name} <span style={hint}>({s.kind === "people" ? "prospects" : "companies"})</span></button><button className="btn btn-ghost" aria-label={`Delete ${s.name}`} onClick={() => act({ action: "deleteSearch", id: s.id })}>×</button></div>) : <span style={hint}>No saved searches yet.</span>}
          </div>
        ) : null}
        {saveName ? (
          <div style={{ ...row, padding: "0 12px 8px" }}>
            <input className="input" aria-label="Name this search" value={saveName} onChange={(e) => setSaveName(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
            <button className="btn btn-secondary" onClick={async () => { const r = await act({ action: "saveSearch", name: saveName, kind, filters: f }); setMsg(r.ok ? "Search saved." : r.error); if (r.ok) setSaveName(""); }}>Save</button>
          </div>
        ) : null}

        {person ? (
          <div style={{ padding: "10px 12px", borderTop: "1px solid var(--border)" }}>
            <div style={{ fontSize: "0.78rem", fontWeight: 700, marginBottom: 6 }}>Search terms</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <label><span style={{ display: "block", fontSize: "0.74rem", color: "var(--text-muted)", marginBottom: 2 }}>Email id</span><input className="input" aria-label="Email id" value={f.email} placeholder={DEFAULT_EMAIL} onChange={(e) => upd({ email: e.target.value })} style={{ width: "100%", boxSizing: "border-box" }} /></label>
              <label><span style={{ display: "block", fontSize: "0.74rem", color: "var(--text-muted)", marginBottom: 2 }}>Phone country code</span><input className="input" aria-label="Phone country code" value={f.phoneCode} placeholder={DEFAULT_CODE} onChange={(e) => upd({ phoneCode: e.target.value })} style={{ width: "100%", boxSizing: "border-box" }} /></label>
            </div>
            <p style={{ ...hint, margin: "6px 0 0" }}>Added to the Google search{f.email.trim() || f.phoneCode.trim() ? `: ${[f.email.trim(), f.phoneCode.trim()].filter(Boolean).map((t) => `"${t}"`).join(" ")}` : ""}. The code follows the location you pick; change either one for another country.</p>
          </div>
        ) : null}

        <div style={{ maxHeight: 520, overflowY: "auto", borderTop: "1px solid var(--border)" }}>
          {person ? <Section title="Job title" placeholder="Enter one or more job titles" summary={f.jobTitles.join(", ")} count={counts.title} open={open === "title"} onToggle={() => toggle("title")}><Chips onDone={() => shrink("title")} value={f.jobTitles} onChange={(v) => upd({ jobTitles: v })} placeholder="For example: Founder, Head of Growth" /></Section> : null}
          {person ? <Section title="Management Level" placeholder="Select management level" summary={f.levels.join(", ")} count={counts.level} open={open === "level"} onToggle={() => toggle("level")}><Pick onDone={() => shrink("level")} label="Management level" options={LEVELS} value={f.levels} onChange={(v) => upd({ levels: v })} /><p style={hint}>Read from the job title when you haven't set it.</p></Section> : null}
          {person ? <Section title="Department" placeholder="Select department" summary={f.departments.join(", ")} count={counts.dept} open={open === "dept"} onToggle={() => toggle("dept")}><Pick onDone={() => shrink("dept")} label="Department" options={DEPARTMENTS} value={f.departments} onChange={(v) => upd({ departments: v })} /></Section> : null}
          <Section title="Location" placeholder={person ? "Select prospect's location" : "Select company location"} summary={f.locations.join(", ")} count={counts.loc} open={open === "loc"} onToggle={() => toggle("loc")}><Chips onDone={() => shrink("loc")} value={f.locations} onChange={(v) => upd({ locations: v })} placeholder="City, state or country" /></Section>
          <Section title="Industry" placeholder="Select industry" summary={f.industries.join(", ")} count={counts.ind} open={open === "ind"} onToggle={() => toggle("ind")}><Pick onDone={() => shrink("ind")} label="Industry" options={INDUSTRIES} value={f.industries} onChange={(v) => upd({ industries: v })} /></Section>
          {person ? <Section title="Skill" placeholder="Enter one or more skills" summary={f.skills.join(", ")} count={counts.skill} open={open === "skill"} onToggle={() => toggle("skill")}><Chips onDone={() => shrink("skill")} value={f.skills} onChange={(v) => upd({ skills: v })} placeholder="For example: SEO, Python" /></Section> : null}
          <Section title="Company Size" placeholder="Select number of employees" summary={f.sizes.join(", ")} count={counts.size} open={open === "size"} onToggle={() => toggle("size")}><Pick onDone={() => shrink("size")} label="Company size" options={SIZES} value={f.sizes} onChange={(v) => upd({ sizes: v })} /></Section>
          <Section title="Revenue" placeholder="From – To" summary={f.revenueFrom !== undefined || f.revenueTo !== undefined ? `${f.revenueFrom ?? ""}–${f.revenueTo ?? ""}` : ""} count={counts.rev} open={open === "rev"} onToggle={() => toggle("rev")}><Range onDone={() => shrink("rev")} from={f.revenueFrom} to={f.revenueTo} onChange={(a, b) => upd({ revenueFrom: a, revenueTo: b })} a="From" b="To" /><p style={hint}>Annual revenue, in the currency you recorded it in.</p></Section>
          <Section title="Specialities" placeholder="Enter specialities" summary={f.specialities.join(", ")} count={counts.spec} open={open === "spec"} onToggle={() => toggle("spec")}><Chips onDone={() => shrink("spec")} value={f.specialities} onChange={(v) => upd({ specialities: v })} placeholder="For example: orthodontics" /></Section>
          <Section title="Founded" placeholder="From – To (year)" summary={f.foundedFrom !== undefined || f.foundedTo !== undefined ? `${f.foundedFrom ?? ""}–${f.foundedTo ?? ""}` : ""} count={counts.found} open={open === "found"} onToggle={() => toggle("found")}><Range onDone={() => shrink("found")} from={f.foundedFrom} to={f.foundedTo} onChange={(a, b) => upd({ foundedFrom: a, foundedTo: b })} a="From year" b="To year" min={1800} /></Section>
          <Section title="Company name or Domain" placeholder="Enter company name or domain" summary={f.company} count={counts.co} open={open === "co"} onToggle={() => toggle("co")}><input onKeyDown={(e) => { if (e.key === "Enter") shrink("co"); }} className="input" aria-label="Company name or domain" placeholder="acme.com or Acme" value={f.company} onChange={(e) => upd({ company: e.target.value })} style={{ width: "100%", boxSizing: "border-box" }} /></Section>
          {person ? <Section title="First name" placeholder="Enter first name" summary={f.firstName} count={Number(Boolean(f.firstName))} open={open === "first"} onToggle={() => toggle("first")}><input onKeyDown={(e) => { if (e.key === "Enter") shrink("first"); }} className="input" aria-label="First name" value={f.firstName} onChange={(e) => upd({ firstName: e.target.value })} style={{ width: "100%", boxSizing: "border-box" }} /></Section> : null}
          {person ? <Section title="Last name" placeholder="Enter last name" summary={f.lastName} count={Number(Boolean(f.lastName))} open={open === "last"} onToggle={() => toggle("last")}><input onKeyDown={(e) => { if (e.key === "Enter") shrink("last"); }} className="input" aria-label="Last name" value={f.lastName} onChange={(e) => upd({ lastName: e.target.value })} style={{ width: "100%", boxSizing: "border-box" }} /></Section> : null}
        </div>
        <div style={{ ...row, padding: 12, borderTop: "1px solid var(--border)" }}>
          <button className="btn btn-primary" disabled={busy || isEmpty(f)} onClick={() => void searchForm()}>Search</button>
          <button className="btn btn-secondary" onClick={() => { setF(blank()); setRes(null); setMsg(""); setGmsg(""); setGpage(0); setGvar(0); setGmore(false); setGleft([]); }}>Reset filters</button>
        </div>
        {source === "linkedin" && kind === "people" ? (
          <>
          <label style={{ display: "block", fontSize: "0.78rem", padding: "0 12px 12px" }} title="Searches Google for the same people, has the AI Employee read each result's title and description, and saves them to the LinkedIn database before searching it.">
            <input type="checkbox" checked={google} onChange={(e) => setGoogle(e.target.checked)} /> Also find new people on Google (the AI Employee reads each result)
            {li && li.googleSet === false ? <span style={{ ...hint, display: "block" }}>Google search isn&apos;t set up on this server yet, so only the saved database is searched.</span> : li?.googleLimit ? <span style={{ ...hint, display: "block" }}>{li.googleUsed ?? 0}/{li.googleLimit} Google searches used today.</span> : null}
          </label>
          <label style={{ fontSize: "0.78rem", display: "block", padding: "0 12px 12px" }} title="Off: after one search with them, the email and phone terms are left out of the Google queries, so people are found by job title and place (about a hundred per query) and those who show an email or phone come first. On: every query must show them, which finds only a handful."><input type="checkbox" checked={strict} onChange={(e) => setStrict(e.target.checked)} /> Only people whose Google text shows the email and phone</label>
          </>
        ) : null}
      </aside>

      <section>
        {gmsg ? <p role="status" style={{ ...hint, color: "var(--text-primary)" }}>{gmsg}{gmore && !busy && !gmsg.startsWith("Google search isn") ? <> <button className="btn btn-ghost" onClick={() => void searchForm(true)}>Find more on Google</button></> : null}{busy && gjob ? <> <button className="btn btn-ghost" onClick={() => void act({ action: "googleDeepStop", id: gjob })}>Stop</button></> : null}</p> : null}
        {gleft.length ? <details style={{ ...hint, margin: "0 0 8px" }}><summary>{gleft.length} left out: who, and what their Google text did not show</summary><ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{gleft.map((x) => <li key={x.url}>{liHref(x.url) ? <a href={liHref(x.url)} target="_blank" rel="noopener noreferrer">{x.name || x.url}</a> : x.name || "–"}: no {x.missing.join(", no ")} shown</li>)}</ul></details> : null}
        {msg && !lires ? <p role="status" style={{ ...hint, color: "var(--text-primary)" }}>{msg}</p> : null}
        {lires ? (
          <LiView res={lires} searching={searching} searched={gmsg} page={page} snap={snap} act={act} go={(pg) => run(kind, f, pg)} back={() => { setLires(null); setSearching(false); }} setMsg={setMsg} msg={msg} info={li} filters={f} refresh={() => void refreshLi()} />
        ) : !res ? (
          <div>
            <div style={{ textAlign: "center", margin: "28px 0 18px" }}>
              <h2 style={{ fontSize: "1.5rem", margin: 0 }}>Find your next {person ? "prospects" : "companies"} faster</h2>
              <h2 style={{ fontSize: "1.5rem", margin: 0 }}>with plain words <span style={{ color: "var(--accent)" }}>or filters</span></h2>
            </div>
            <div className="card" style={{ maxWidth: 720, margin: "0 auto 18px" }}>
              <textarea className="input" rows={3} aria-label="Describe who to find" placeholder="Founders of US companies in healthcare industry" value={ai} onChange={(e) => setAi(e.target.value)} style={{ width: "100%", boxSizing: "border-box", border: 0, resize: "none" }} />
              <div style={{ ...row, justifyContent: "space-between" }}>
                <label style={{ fontSize: "0.78rem" }}><input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} /> Let AI Employee read It.</label>
                <span style={row}>
                  <span title="AI searches used today" style={{ ...hint, margin: 0 }}>✦ {li ? `${li.aiUsed}/${li.aiLimit}` : "–"}</span>
                  <button className="btn btn-primary" disabled={busy || !ai.trim()} onClick={async () => { await askAi(); void refreshLi(); }} aria-label="Search with this sentence">→</button>
                </span>
              </div>
            </div>
            <SerpSearch act={act} aiUsed={li?.aiUsed} aiLimit={li?.aiLimit} />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
              <div className="card">
                <strong>Saved searches</strong>
                {snap.searches.length ? snap.searches.map((s) => <div key={s.id}><button className="btn btn-ghost" onClick={() => load(s.kind, s.filters)}>{s.name}</button></div>) : <p style={hint}>Save a search from the filters and it will be here.</p>}
              </div>
              <div className="card">
                <strong>Recent searches</strong>
                {recent.length ? recent.map((r) => <div key={r.at}><button className="btn btn-ghost" onClick={() => load(r.kind, r.filters)}>{r.label}</button><span style={hint}> {new Date(r.at).toLocaleString()}</span></div>) : <p style={hint}>Nothing yet.</p>}
              </div>
            </div>
            {source === "linkedin" ? (
              <div style={{ textAlign: "center", marginTop: 14 }}>
                <p style={hint}>{li ? `Searching your LinkedIn database: ${li.people} people and ${li.companies} companies, kept in ${li.backend === "database" ? "InsForge" : "a local document (the InsForge table isn't set up on this server yet)"}. Only your workspace can see them.` : "Reading your LinkedIn database…"}</p>
                {li ? <p style={hint}>Email lookup: {li.smtpProbe ? "patterns, then a mail-server check" : "patterns only (the mail-server check is switched off on this server, so addresses stay unconfirmed and free)"}. Phone: {li.phoneProvider ? "provider connected" : "no provider set up"}. A reveal is charged only when something is found: {li.emailPrice} credit for a confirmed email, {li.phonePrice} for a phone.</p> : null}
                <button className="btn btn-ghost" onClick={async () => { const r = await act({ action: "liBackfill" }); setMsg(r.ok ? `Moved ${r.data.found} earlier LinkedIn captures into the database (${r.data.added} new, ${r.data.updated} updated).` : r.error); void refreshLi(); }}>Move my earlier LinkedIn captures into the database</button>
              </div>
            ) : null}
            <p style={{ ...hint, textAlign: "center", marginTop: 14, display: source === "lists" ? undefined : "none" }}>Searches the {snap.lists.reduce((n, l) => n + l.count, 0)} prospects you've saved in your lists. Add more from LinkedIn with the Chrome extension (people and company pages), or by import.</p>
          </div>
        ) : (
          <div>
            <div style={{ ...row, justifyContent: "space-between", marginBottom: 8 }}>
              <strong>{res.total} {res.kind === "people" ? "prospects" : "companies"} found</strong>
              <button className="btn btn-ghost" onClick={() => setRes(null)}>← Back to search</button>
            </div>
            {res.empty ? <p style={hint}>No filters are set, so this is everything.</p> : null}
            {res.kind === "people" ? (
              <>
                <div style={{ ...row, marginBottom: 8 }}>
                  <select className="input" aria-label="Copy selected to list" value={target} onChange={(e) => setTarget(e.target.value)}><option value="">Copy to list…</option>{snap.lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
                  <button className="btn btn-secondary" disabled={!ids.length || !target} onClick={async () => { const r = await act({ action: "copyToList", ids, listId: target }); setMsg(r.ok ? `Copied ${r.data.copied}, ${r.data.duplicates} already there.` : r.error); }}>Copy</button>
                  <details>
                    <summary style={{ cursor: "pointer", fontSize: "0.85rem" }}>Set details on selected</summary>
                    <div style={{ ...row, marginTop: 6 }}>
                      <select className="input" aria-label="Management level" value={det.managementLevel} onChange={(e) => setDet({ ...det, managementLevel: e.target.value })}><option value="">Level…</option>{LEVELS.map((x) => <option key={x}>{x}</option>)}</select>
                      <select className="input" aria-label="Department" value={det.department} onChange={(e) => setDet({ ...det, department: e.target.value })}><option value="">Department…</option>{DEPARTMENTS.map((x) => <option key={x}>{x}</option>)}</select>
                      <select className="input" aria-label="Industry" value={det.industry} onChange={(e) => setDet({ ...det, industry: e.target.value })}><option value="">Industry…</option>{INDUSTRIES.map((x) => <option key={x}>{x}</option>)}</select>
                      <select className="input" aria-label="Company size" value={det.companySize} onChange={(e) => setDet({ ...det, companySize: e.target.value })}><option value="">Size…</option>{SIZES.map((x) => <option key={x}>{x}</option>)}</select>
                      <input className="input" aria-label="Location" placeholder="Location" value={det.location} onChange={(e) => setDet({ ...det, location: e.target.value })} />
                      <button className="btn btn-secondary" disabled={!ids.length} onClick={async () => { const r = await act({ action: "setDetails", ids, details: Object.fromEntries(Object.entries(det).filter(([, v]) => v)) }); setMsg(r.ok ? `Updated ${r.data.changed}.` : r.error); if (r.ok) void run("people", f, page); }}>Apply</button>
                    </div>
                  </details>
                </div>
                <div className="card" style={{ padding: 0, overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
                    <thead><tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)" }}><th style={{ padding: 8 }}><input type="checkbox" aria-label="Select all" checked={res.people.length > 0 && res.people.every((p) => sel.has(p.id))} onChange={(e) => setSel(e.target.checked ? new Set(res.people.map((p) => p.id)) : new Set())} /></th><th>Prospect</th><th>Company</th><th>Location</th><th>Email</th><th>List</th></tr></thead>
                    <tbody>
                      {res.people.map((p) => {
                        const [color, label] = STATUS_DOT[p.emailStatus] ?? STATUS_DOT.unknown;
                        return (
                          <tr key={p.id} style={{ borderBottom: "1px solid var(--border)" }}>
                            <td style={{ padding: 8 }}><input type="checkbox" aria-label={`Select ${p.firstName}`} checked={sel.has(p.id)} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })} /></td>
                            <td><div style={{ fontWeight: 600 }}>{`${p.firstName} ${p.lastName}`.trim() || "—"}</div><div style={hint}>{p.title || "No title"} · {p.level}{p.dept ? ` · ${p.dept}` : ""}</div></td>
                            <td>{p.company || p.domain || "—"}<div style={hint}>{p.industry}</div></td>
                            <td>{p.location || "—"}</td>
                            <td>{p.email ? <span><span aria-hidden style={{ display: "inline-block", width: 8, height: 8, borderRadius: 8, background: color, marginRight: 5 }} />{p.email} <span style={hint}>{label}</span></span> : "—"}</td>
                            <td>{p.list}</td>
                          </tr>
                        );
                      })}
                      {!res.people.length ? <tr><td colSpan={6} style={{ padding: 16, color: "var(--text-muted)" }}>No saved prospects match. Filters match what is on each prospect's record; set details on your prospects (or import them with those columns) to make them searchable.</td></tr> : null}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <div className="card" style={{ padding: 0, overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
                  <thead><tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)" }}><th style={{ padding: 8 }}>Company</th><th>Industry</th><th>Size</th><th>Location</th><th>Founded</th><th>People</th></tr></thead>
                  <tbody>
                    {res.companies.map((c) => <tr key={c.key} style={{ borderBottom: "1px solid var(--border)" }}><td style={{ padding: 8 }}><div style={{ fontWeight: 600 }}>{c.name}</div><div style={hint}>{c.domain}</div></td><td>{c.industry || "—"}</td><td>{c.size || "—"}</td><td>{c.location || "—"}</td><td>{c.founded ?? "—"}</td><td>{c.people} ({c.withEmail} with email)</td></tr>)}
                    {!res.companies.length ? <tr><td colSpan={6} style={{ padding: 16, color: "var(--text-muted)" }}>No saved companies match.</td></tr> : null}
                  </tbody>
                </table>
              </div>
            )}
            <div style={{ ...row, justifyContent: "flex-end", marginTop: 8 }}>
              <button className="btn btn-ghost" disabled={page === 0} onClick={() => run(kind, f, page - 1)}>Previous</button>
              <button className="btn btn-ghost" disabled={(page + 1) * 50 >= res.total} onClick={() => run(kind, f, page + 1)}>Next</button>
            </div>
          </div>
        )}

      </section>
    </div>
  );
}
