"use client";

import { useEffect, useState } from "react";
import { BASES, type Basis, type Prospect } from "@/lib/outreach/model";
import { BASIS_LABEL, STATUS_DOT, hint, lab, row, type Act, type Snap } from "./api";
import { Menu, MenuItem } from "./menu";
import { ProspectPage } from "./prospect-page";
import { confirmDialog } from "@/components/ui/dialogs";

/** What "Find emails" did, including who it skipped and why, so "0 of 0" is never unexplained. */
function findMessage(d: Record<string, unknown>): string {
  const sk = (d.skipped ?? {}) as { hasEmail?: number; noFirstName?: number; noWebsite?: number };
  const found = Number(d.found) || 0, tried = Number(d.tried) || 0, sites = Number(d.sitesFound) || 0;
  const why = [
    sk.hasEmail ? `${sk.hasEmail} already have an email` : "",
    sk.noFirstName ? `${sk.noFirstName} have no first name` : "",
    sk.noWebsite ? `${sk.noWebsite} have no company website (and none could be found from the company name)` : "",
  ].filter(Boolean);
  const head = tried
    ? `Guessed ${found} of ${tried} addresses (shown as "Guessed", not confirmed).${sites ? ` Found ${sites} company website${sites === 1 ? "" : "s"} on Google.` : ""}`
    : "No address was tried.";
  const tomba = Number(d.viaTomba) || 0;
  return `${head}${tomba ? ` ${tomba} came from Tomba.` : ""}${why.length ? ` Skipped: ${why.join("; ")}.` : ""}${d.siteNote ? ` ${String(d.siteNote)}` : ""}${d.tombaNote ? ` ${String(d.tombaNote)}` : ""}`;
}


interface Props { snap: Snap; list: string; setList: (l: string) => void; q: string; setQ: (q: string) => void; page: number; setPage: (p: number) => void; act: Act; goSearch?: () => void; goCampaigns?: () => void }

const EMPTY_ONE = { firstName: "", lastName: "", email: "", phone: "", company: "", domain: "", title: "", linkedin: "" };
const ONE_FIELDS: { key: keyof typeof EMPTY_ONE; label: string; placeholder: string; type?: string }[] = [
  { key: "firstName", label: "First name", placeholder: "First name" },
  { key: "lastName", label: "Last name", placeholder: "Last name" },
  { key: "email", label: "Email id", placeholder: "name@company.com", type: "email" },
  { key: "phone", label: "Phone number", placeholder: "+91 98765 43210", type: "tel" },
  { key: "company", label: "Company", placeholder: "Company" },
  { key: "domain", label: "Company website", placeholder: "company.com" },
  { key: "title", label: "Job title", placeholder: "Job title" },
  { key: "linkedin", label: "LinkedIn profile link", placeholder: "linkedin.com/in/their-name" },
];

export function Prospects({ snap, list, setList, q, setQ, page, setPage, act, goSearch, goCampaigns }: Props) {
  const [newList, setNewList] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<"" | "csv" | "links" | "one">("");
  const [text, setText] = useState("");
  const [basis, setBasis] = useState<Basis>("legitimate-interest");
  const [one, setOne] = useState(EMPTY_ONE);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState("");
  const [op, setOp] = useState<{ lines: Record<string, string>; engine: string; why: string } | null>(null);
  const [facts, setFacts] = useState("");
  const [useAi, setUseAi] = useState(true);
  const [openP, setOpenP] = useState<Prospect | null>(null); // the prospect whose own page is open
  const [showFilters, setShowFilters] = useState(false);
  const [fStatus, setFStatus] = useState("");
  const [fTag, setFTag] = useState("");
  const [fBasis, setFBasis] = useState("");
  const [newestFirst, setNewestFirst] = useState(true);
  const [cols, setCols] = useState({ phone: true, tags: true, added: true });
  useEffect(() => { try { const v = JSON.parse(localStorage.getItem("outreach.prospect-columns") ?? "null"); if (v && typeof v === "object") setCols((c) => ({ ...c, ...v })); } catch { /* defaults */ } }, []);
  const setCol = (k: "phone" | "tags" | "added", on: boolean) => setCols((c) => { const n = { ...c, [k]: on }; try { localStorage.setItem("outreach.prospect-columns", JSON.stringify(n)); } catch { /* not remembered */ } return n; });
  const trash = list === "trash";
  const target = list && !trash ? list : snap.lists[0]?.id ?? "";
  const ids = [...sel];
  const run = async (body: Record<string, unknown>, ok: (d: Record<string, unknown>) => string) => {
    setBusy(true); setMsg("");
    const r = await act(body);
    setMsg(r.ok ? ok(r.data) : r.error);
    setBusy(false);
    return r;
  };
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function doImport() {
    // No list yet: make the first one, so "Add to a list" always has somewhere to add to.
    let listId = target;
    if (!listId) {
      const made = await act({ action: "createList", name: "Prospect list" });
      if (!made.ok || typeof made.data.id !== "string") { setMsg(made.error || "Could not create a list."); return; }
      listId = made.data.id;
      setList(listId);
    }
    const body = mode === "csv" ? { csv: text } : mode === "links" ? { links: text } : { rows: [one] };
    const r = await run({ action: "import", listId, basis, ...body }, (d) => `Added ${d.added}, skipped ${d.duplicates} duplicates, ${d.rejected} rejected.${Array.isArray(d.unmapped) && d.unmapped.length ? ` Ignored columns: ${(d.unmapped as string[]).join(", ")}.` : ""}`);
    if (r.ok && !(mode === "one" && Number(r.data.added) === 0)) { setText(""); setOne(EMPTY_ONE); }
  }

  if (openP) return <ProspectPage snap={snap} prospect={openP} act={act} back={() => setOpenP(null)} open={(id) => { const x = snap.prospects.find((y) => y.id === id); if (x) setOpenP(x); }} />;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(170px, 220px) 1fr", gap: 16, alignItems: "start" }}>
      <aside className="card" style={{ padding: 12 }}>
        <div style={{ ...lab, marginBottom: 8 }}>Lists</div>
        {snap.lists.map((l) => (
          <div key={l.id} style={{ display: "flex", justifyContent: "space-between", gap: 6, marginBottom: 4 }}>
            <button className={list === l.id ? "btn btn-primary" : "btn btn-ghost"} style={{ flex: 1, textAlign: "left" }} onClick={() => { setList(l.id); setSel(new Set()); }}>{l.name} <span style={{ opacity: 0.7 }}>({l.count})</span></button>
          </div>
        ))}
        <button className={trash ? "btn btn-primary" : "btn btn-ghost"} style={{ width: "100%", textAlign: "left" }} onClick={() => { setList("trash"); setSel(new Set()); }}>Trash ({snap.trashCount})</button>
        <div style={{ ...row, marginTop: 10 }}>
          <input className="input" aria-label="New list name" placeholder="New list" value={newList} onChange={(e) => setNewList(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
          <button className="btn btn-secondary" disabled={busy || !newList.trim()} onClick={async () => { const r = await run({ action: "createList", name: newList }, () => "List created."); if (r.ok) { setNewList(""); if (typeof r.data.id === "string") setList(r.data.id); } }}>Add</button>
        </div>
        {list && !trash ? <button className="btn btn-ghost" style={{ marginTop: 8, color: "#EF4444" }} onClick={async () => { if ((await confirmDialog("Delete this list and its prospects?"))) void run({ action: "deleteList", id: list }, () => "List deleted.").then(() => setList("")); }}>Delete this list</button> : null}
      </aside>

      <section>
        {!trash ? (
          <details className="card" style={{ marginBottom: 12 }}>
            <summary style={{ cursor: "pointer", fontWeight: 700 }}>LinkedIn capture (Chrome extension)</summary>
            <p style={hint}>The extension in the <code>extensions/li-prospect-finder</code> folder saves the person's profile, company page or people search you are looking at on LinkedIn, when you click. That is how LinkedIn data (job titles, industries, company size, places) gets into the Search prospects filters. Install steps are in its README. Make a token here and paste it into the extension.</p>
            <div style={row}>
              <button className="btn btn-secondary" onClick={async () => { const r = await act({ action: "captureToken" }); if (r.ok) setToken(String(r.data.token)); }}>{snap.capture.hasToken ? "Make a new token (replaces the old one)" : "Make a capture token"}</button>
              {snap.capture.hasToken ? <button className="btn btn-ghost" style={{ color: "#EF4444" }} onClick={async () => { await act({ action: "revokeCapture" }); setToken(""); }}>Revoke token</button> : null}
              <select className="input" aria-label="Save captured people to" value={snap.capture.listId} onChange={(e) => act({ action: "captureSettings", listId: e.target.value })}><option value="">New list "From LinkedIn"</option>{snap.lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
              <select className="input" aria-label="Reason for contact for captured people" value={snap.capture.basis} onChange={(e) => act({ action: "captureSettings", basis: e.target.value })}>{BASES.map((b) => <option key={b} value={b}>{BASIS_LABEL[b]}</option>)}</select>
            </div>
            {token ? <p role="status" style={{ ...hint, color: "var(--text-primary)" }}>Your token (shown once): <code>{token}</code> <button className="btn btn-ghost" onClick={() => navigator.clipboard?.writeText(token)}>Copy</button></p> : null}
            <p style={hint}>LinkedIn restricts collecting its data with software. The extension never scrolls, pages or messages anyone, but keep your use light. Captured people have no email: add their company website and use Find emails.</p>
          </details>
        ) : null}
        {!trash && mode ? (
          <div className="card" style={{ marginBottom: 12 }}>
            <div style={row}>
              <strong>Add prospects</strong>
              {([["csv", "Import a CSV"], ["links", "Paste LinkedIn profile links"], ["one", "Add one"]] as const).map(([k, label]) => (
                <button key={k} className={mode === k ? "btn btn-primary" : "btn btn-secondary"} onClick={() => setMode(mode === k ? "" : k)}>{label}</button>
              ))}
            </div>
            {mode ? (
              <div style={{ marginTop: 10 }}>
                {mode === "one" ? (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "8px 10px" }}>
                    {ONE_FIELDS.map((f) => (
                      <label key={f.key} style={{ display: "block" }}>
                        <span style={{ ...lab, marginBottom: 3 }}>{f.label}</span>
                        <input className="input" type={f.type ?? "text"} autoComplete="off" aria-label={f.label} placeholder={f.placeholder} value={one[f.key]} onChange={(e) => setOne({ ...one, [f.key]: e.target.value })} style={{ width: "100%", boxSizing: "border-box" }} />
                      </label>
                    ))}
                    <p style={{ ...hint, gridColumn: "1 / -1", margin: 0 }}>Add an email id, a LinkedIn link, or a first name with the company or its website. A phone number is kept only if it has 7 to 15 digits.</p>
                  </div>
                ) : (
                  <>
                    <textarea className="input" rows={6} style={{ width: "100%", boxSizing: "border-box" }} aria-label={mode === "csv" ? "CSV text" : "LinkedIn links"} placeholder={mode === "csv" ? "Paste CSV text with a header row: email, first name, last name, company, website, title, LinkedIn…" : "One LinkedIn profile link per line (https://www.linkedin.com/in/name)"} value={text} onChange={(e) => setText(e.target.value)} />
                    {mode === "csv" ? <input type="file" accept=".csv,text/csv,text/plain" aria-label="Choose a CSV file" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }} /> : null}
                    <p style={hint}>{mode === "links" ? "Links are saved as they are. Nothing is scraped from LinkedIn: add names and a company website later to find emails." : "Columns are recognised by their header (email, first name, company, website, title, LinkedIn, tags)."}</p>
                  </>
                )}
                <div style={{ ...row, marginTop: 8 }}>
                  <label style={{ ...lab, marginBottom: 0 }} htmlFor="basis">Why you may contact them</label>
                  <select id="basis" className="input" value={basis} onChange={(e) => setBasis(e.target.value as Basis)}>
                    {BASES.filter((b) => b !== "unknown").map((b) => <option key={b} value={b}>{BASIS_LABEL[b]}</option>)}
                  </select>
                  <button className="btn btn-primary" disabled={busy || (mode !== "one" && !text.trim())} onClick={doImport}>Add to {snap.lists.find((l) => l.id === target)?.name ?? "a list"}</button>
                </div>
                <p style={hint}>Required by GDPR, India's DPDP Act and similar laws: record the reason. Prospects without one can't be put in a campaign.</p>
              </div>
            ) : null}
          </div>
        ) : null}

        {(() => {
          const l = snap.lists.find((x) => x.id === list);
          const fresh = l && Date.now() - l.createdAt < 7 * 86_400_000;
          const target = ids.length ? ids : snap.prospects.map((x) => x.id); // the selection, or everyone on this page
          const nFilters = [fStatus, fTag, fBasis, q.trim()].filter(Boolean).length;
          return (
            <>
              <div style={{ ...row, marginBottom: 10 }}>
                {fresh ? <span style={{ background: "var(--bg-hover, #eee)", borderRadius: 12, padding: "2px 10px", fontSize: "0.7rem", fontWeight: 800, letterSpacing: ".04em" }}><span aria-hidden style={{ display: "inline-block", width: 7, height: 7, borderRadius: 7, background: "#64748B", marginRight: 6 }} />NEW</span> : null}
                <h2 style={{ margin: 0, fontSize: "1.3rem" }}>{trash ? "Trash" : l?.name ?? "All prospects"}</h2>
              </div>
              <div style={{ ...row, justifyContent: "space-between", marginBottom: 10 }}>
                <div style={row}>
                  {!trash ? (
                    <>
                      <Menu primary label="✦ Enrich & AI tools" width={250} title="Works on the prospects you ticked, or everyone on this page">{(close) => (
                        <>
                          <MenuItem disabled={busy} onClick={() => { close(); void run({ action: "find", ids: target }, findMessage); }}>Find emails</MenuItem>
                          <MenuItem disabled={busy} onClick={() => { close(); void run({ action: "verify", ids: target }, (d) => `Checked ${d.checked} addresses.`); }}>Check emails</MenuItem>
                          <MenuItem disabled={busy} onClick={async () => { close(); setBusy(true); const r = await act({ action: "openers", ids: target, facts, useAi }); setBusy(false); if (r.ok) setOp({ lines: r.data.lines as Record<string, string>, engine: String(r.data.engine), why: String(r.data.why ?? "") }); else setMsg(r.error); }}>Write openers with AI</MenuItem>
                        </>
                      )}</Menu>
                      <Menu label="Add prospects ⌄" width={250}>{(close) => (
                        <>
                          <MenuItem onClick={() => { close(); setMode("csv"); }}>Import a CSV</MenuItem>
                          <MenuItem onClick={() => { close(); setMode("links"); }}>Paste LinkedIn profile links</MenuItem>
                          <MenuItem onClick={() => { close(); setMode("one"); }}>Add one</MenuItem>
                          {goSearch ? <MenuItem onClick={() => { close(); goSearch(); }}>Find on LinkedIn (search)</MenuItem> : null}
                        </>
                      )}</Menu>
                      <button className="btn btn-secondary" disabled={busy || !target.length} onClick={() => run({ action: "verify", ids: target }, (d) => `Checked ${d.checked} addresses.`)}>✓ Verify Emails</button>
                      <button className="btn btn-secondary" onClick={() => goCampaigns?.()} disabled={!goCampaigns}>✉ Send campaign</button>
                      <Menu label="⋯" width={230}>{(close) => (
                        <>
                          <MenuItem onClick={() => { close(); window.location.assign(`/api/outreach/export${list ? `?list=${encodeURIComponent(list)}` : ""}`); }}>Export CSV</MenuItem>
                          <div style={{ ...hint, padding: "4px 10px" }}>Set the reason for contact for the ticked prospects:</div>
                          {BASES.filter((x) => x !== "unknown").map((x) => <MenuItem key={x} disabled={!ids.length} onClick={() => { close(); void run({ action: "update", ids, basis: x }, () => "Updated."); }}>{BASIS_LABEL[x]}</MenuItem>)}
                          <MenuItem disabled={!ids.length} onClick={() => { close(); void run({ action: "update", ids, trash: true }, () => "Moved to Trash.").then(() => setSel(new Set())); }}>Move ticked to Trash</MenuItem>
                        </>
                      )}</Menu>
                    </>
                  ) : (
                    <>
                      <button className="btn btn-secondary" disabled={busy || !ids.length} onClick={() => run({ action: "update", ids, restore: true }, () => "Restored.").then(() => setSel(new Set()))}>Restore</button>
                      <button className="btn btn-ghost" style={{ color: "#EF4444" }} disabled={busy || !ids.length} onClick={async () => (await confirmDialog("Delete these for good?")) && run({ action: "update", ids, purge: true }, () => "Deleted.").then(() => setSel(new Set()))}>Delete for good</button>
                    </>
                  )}
                </div>
                <button className="btn btn-secondary" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>☰ Filters{nFilters ? ` (${nFilters})` : ""}</button>
              </div>
              {showFilters ? (
                <div className="card" style={{ ...row, marginBottom: 10, padding: 10 }}>
                  <input className="input" aria-label="Search prospects" placeholder="Search name, email, company…" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 180 }} />
                  <select className="input" aria-label="Email status" value={fStatus} onChange={(e) => setFStatus(e.target.value)}><option value="">Any email status</option>{Object.entries(STATUS_DOT).map(([k, v]) => <option key={k} value={k}>{v[1]}</option>)}</select>
                  <select className="input" aria-label="Reason for contact" value={fBasis} onChange={(e) => setFBasis(e.target.value)}><option value="">Any reason</option>{BASES.map((x) => <option key={x} value={x}>{BASIS_LABEL[x]}</option>)}</select>
                  <input className="input" aria-label="Tag" placeholder="Tag" value={fTag} onChange={(e) => setFTag(e.target.value)} style={{ width: 120 }} />
                  <button className="btn btn-ghost" onClick={() => { setFStatus(""); setFBasis(""); setFTag(""); setQ(""); }}>Clear</button>
                </div>
              ) : null}
            </>
          );
        })()}
        {msg ? <p role="status" style={{ ...hint, color: "var(--text-primary)" }}>{msg}</p> : null}
        {op ? (
          <div className="card" style={{ marginBottom: 10 }}>
            <strong>Openers</strong>
            <p style={hint}>{op.engine === "claude" ? "Written with AI from each person's title, company and website." : "Plain openers built from each person's title and company."}{op.why ? ` ${op.why}` : ""} Edit or clear any line, then save. Use them in an email as {"{{icebreaker|}}"}.</p>
            {Object.entries(op.lines).map(([id, line]) => {
              const who = snap.prospects.find((x) => x.id === id);
              return <div key={id} style={{ ...row, marginBottom: 4 }}><span style={{ minWidth: 150, fontSize: "0.8rem" }}>{who ? `${who.firstName} ${who.lastName}`.trim() || who.email : id}</span><input className="input" aria-label={`Opener for ${who?.firstName ?? id}`} value={line} onChange={(e) => setOp({ ...op, lines: { ...op.lines, [id]: e.target.value } })} style={{ flex: 1, minWidth: 220 }} /></div>;
            })}
            <div style={row}>
              <button className="btn btn-primary" onClick={async () => { const r = await act({ action: "saveOpeners", lines: op.lines }); setMsg(r.ok ? `Saved ${r.data.saved} openers.` : r.error); if (r.ok) setOp(null); }}>Save openers</button>
              <button className="btn btn-ghost" onClick={() => setOp(null)}>Discard</button>
            </div>
          </div>
        ) : null}
        <details style={{ marginBottom: 8 }}>
          <summary style={{ cursor: "pointer", fontSize: "0.8rem", fontWeight: 700 }}>Opener settings</summary>
          <textarea className="input" rows={2} aria-label="Facts for openers" placeholder="Optional facts an opener may use, one per line (only true ones)" value={facts} onChange={(e) => setFacts(e.target.value)} style={{ width: "100%", boxSizing: "border-box", marginTop: 6 }} />
          <label style={{ fontSize: "0.8rem" }}><input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} /> Use AI (uses credits; plain openers are free)</label>
        </details>
        <p style={hint}>Email checks look at the address format, throwaway providers and whether the domain takes mail. They can't confirm that the mailbox itself exists.</p>

        {(() => {
          const rows = snap.prospects
            .filter((x) => (!fStatus || x.emailStatus === fStatus) && (!fBasis || x.basis === fBasis) && (!fTag.trim() || x.tags.some((t) => t.toLowerCase().includes(fTag.trim().toLowerCase()))))
            .sort((x, y) => (newestFirst ? y.addedAt - x.addedAt : x.addedAt - y.addedAt));
          const th: React.CSSProperties = { padding: "10px 8px", fontSize: "0.72rem", letterSpacing: ".05em", color: "var(--text-muted)", fontWeight: 800, whiteSpace: "nowrap" };
          const nCols = 3 + (cols.phone ? 1 : 0) + (cols.tags ? 1 : 0) + (cols.added ? 1 : 0) + 1;
          return (
            <div className="card" style={{ padding: 0, overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)" }}>
                    <th style={{ padding: 8, width: 32 }}><input type="checkbox" aria-label="Select all on this page" checked={rows.length > 0 && rows.every((x) => sel.has(x.id))} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((x) => x.id)) : new Set())} /></th>
                    <th style={th}>PROSPECTS({snap.prospectTotal})</th>
                    <th style={th}>EMAILS</th>
                    {cols.phone ? <th style={th}>PHONE NUMBER</th> : null}
                    {cols.tags ? <th style={th}>TAGS</th> : null}
                    {cols.added ? <th style={th}><button onClick={() => setNewestFirst(!newestFirst)} style={{ border: 0, background: "none", cursor: "pointer", font: "inherit", color: "inherit", letterSpacing: "inherit" }} aria-label="Sort by date added">ADDED {newestFirst ? "▼" : "▲"}</button></th> : null}
                    <th style={{ ...th, width: 36 }}>
                      <Menu ghost label="⚙" width={190} title="Choose columns">{() => (
                        <>
                          {([["phone", "Phone number"], ["tags", "Tags"], ["added", "Added"]] as const).map(([k, label]) => <label key={k} style={{ display: "block", padding: "5px 10px", fontSize: "0.84rem", cursor: "pointer" }}><input type="checkbox" checked={cols[k]} onChange={(e) => setCol(k, e.target.checked)} /> {label}</label>)}
                        </>
                      )}</Menu>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((x) => {
                    const [color, label] = STATUS_DOT[x.emailStatus] ?? STATUS_DOT.unknown;
                    const who = `${x.firstName} ${x.lastName}`.trim() || x.email || "—";
                    return (
                      <tr key={x.id} style={{ borderBottom: "1px solid var(--border)" }}>
                        <td style={{ padding: 8 }}><input type="checkbox" aria-label={`Select ${x.firstName || x.email}`} checked={sel.has(x.id)} onChange={() => toggle(x.id)} /></td>
                        <td style={{ padding: "10px 8px" }}>
                          <button onClick={() => setOpenP(x)} style={{ border: 0, background: "none", padding: 0, cursor: "pointer", color: "var(--accent)", fontWeight: 600, font: "inherit" }}>{who}</button>
                          <div style={{ color: "var(--text-muted)", fontSize: "0.76rem" }}>{[x.company || x.domain, x.title].filter(Boolean).join(" • ")}</div>
                        </td>
                        <td>{x.email ? <span title={`${label}${x.emailNote ? `: ${x.emailNote}` : ""}`}><span aria-hidden style={{ display: "inline-block", width: 9, height: 9, borderRadius: 9, background: color, marginRight: 6 }} />{x.email}</span> : <span style={hint}>—</span>}</td>
                        {cols.phone ? (
                          <td>
                            {x.phone ? x.phone : x.phoneTried ? <span style={hint}>Not found</span> : snap.phoneProvider ? <button className="btn btn-secondary" disabled={busy} onClick={() => run({ action: "prospectPhone", id: x.id }, () => "Looked up.").then((res) => { if (res.ok && !res.data.found) setMsg(String(res.data.note || "No phone number found.")); })}>⚡ Get number</button> : <span style={hint} title="Needs a phone data provider on this server">—</span>}
                          </td>
                        ) : null}
                        {cols.tags ? <td>{x.tags.length ? <span style={{ display: "inline-flex", flexWrap: "wrap", gap: 4 }}>{x.tags.slice(0, 3).map((t) => <span key={t} style={{ background: "var(--bg-hover, #eee)", borderRadius: 10, padding: "1px 8px", fontSize: "0.72rem" }}>{t}</span>)}</span> : null}</td> : null}
                        {cols.added ? <td style={{ whiteSpace: "nowrap" }}>{new Date(x.addedAt).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</td> : null}
                        <td />
                      </tr>
                    );
                  })}
                  {!rows.length ? <tr><td colSpan={nCols} style={{ padding: 16, color: "var(--text-muted)" }}>{snap.lists.length ? (snap.prospects.length ? "No prospects match these filters." : "No prospects here yet.") : "Create a list on the left, then add prospects."}</td></tr> : null}
                </tbody>
              </table>
            </div>
          );
        })()}
        <div style={{ ...row, marginTop: 8, justifyContent: "space-between" }}>
          <span style={hint}>{snap.prospectTotal} prospects</span>
          <span style={row}>
            <button className="btn btn-ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
            <button className="btn btn-ghost" disabled={(page + 1) * 300 >= snap.prospectTotal} onClick={() => setPage(page + 1)}>Next</button>
          </span>
        </div>
      </section>
    </div>
  );
}
