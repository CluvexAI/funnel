"use client";

import { useMemo, useRef, useState } from "react";
import { BASES, type EmailStatus } from "@/lib/outreach/model";
import { MAX_LINES, extractEmails, toCsv } from "@/lib/outreach/csv";
import { BASIS_LABEL, STATUS_DOT, hint, post, row, type Act, type Snap } from "./api";

type Mode = "file" | "manual" | "prospects" | "linkedin";
interface Item { email: string; name?: string; id?: string; /** Where the person came from, so the verdict is saved back to the right place. */ src?: "li" | "prospect" }
interface Result { status: EmailStatus; note: string }
const CHUNK = 500;
const dl = (name: string, rows: string[][]) => {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
};

export function BulkVerify({ snap, act }: { snap: Snap; act: Act }) {
  const [mode, setMode] = useState<Mode>("file");
  const [items, setItems] = useState<Item[]>([]);
  const [results, setResults] = useState<Map<string, Result>>(new Map());
  const [manual, setManual] = useState("");
  const [fileName, setFileName] = useState("");
  const [over, setOver] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [msg, setMsg] = useState("");
  const [filter, setFilter] = useState<"" | EmailStatus>("");
  const [searchId, setSearchId] = useState("");
  const [listId, setListId] = useState("");
  const [listName, setListName] = useState("");
  const [basis, setBasis] = useState("legitimate-interest");
  const [onlyValid, setOnlyValid] = useState(true);
  const stop = useRef(false);
  const picker = useRef<HTMLInputElement>(null);

  const people = snap.searches.filter((s) => s.kind === "people");
  const counts = useMemo(() => { const c: Record<string, number> = {}; for (const i of items) { const r = results.get(i.email); if (r) c[r.status] = (c[r.status] ?? 0) + 1; } return c; }, [items, results]);
  const done = items.filter((i) => results.has(i.email)).length;
  const shown = useMemo(() => items.filter((i) => !filter || results.get(i.email)?.status === filter).slice(0, 200), [items, results, filter]);

  const load = (emails: string[], extra = "") => { setItems(emails.map((email) => ({ email }))); setResults(new Map()); setProgress(0); setMsg(extra || (emails.length ? `${emails.length.toLocaleString()} unique addresses ready to check.` : "No email addresses found.")); };

  async function readFile(f: File) {
    setFileName(f.name);
    if (/\.(xlsx?|xlsm)$/i.test(f.name)) { setMsg("Excel files can't be read here yet. Save the sheet as CSV (File, Save as, CSV) and choose that file."); setItems([]); return; }
    if (f.size > 60_000_000) { setMsg("That file is too large (over 60 MB). Split it and try again."); return; }
    const { emails, lines } = extractEmails(await f.text());
    load(emails, emails.length ? `Found ${emails.length.toLocaleString()} unique addresses in ${lines.toLocaleString()} lines${emails.length >= MAX_LINES ? ` (the first ${MAX_LINES.toLocaleString()} are used)` : ""}.` : "No email addresses found in that file.");
  }

  async function loadProspects() {
    setMsg("Reading your prospects…");
    const r = await act({ action: "prospectEmails", listId });
    if (!r.ok) { setMsg(r.error); return; }
    const list = r.data.people as { id: string; name: string; email: string }[];
    const none = Number(r.data.noEmail) || 0;
    setItems(list.map((p) => ({ email: p.email, name: p.name, id: p.id, src: "prospect" as const })));
    setResults(new Map()); setProgress(0);
    setMsg(list.length
      ? `${list.length.toLocaleString()} prospects with an email${none ? `. ${none.toLocaleString()} more have no email yet: use Find email on the Prospects tab first` : ""}.`
      : `None of the ${Number(r.data.total).toLocaleString()} prospects have an email yet. Use Find email on the Prospects tab first.`);
  }

  async function loadLinkedin() {
    if (searchId.startsWith("list:")) {
      // A saved list from the Prospects tab (for example "From LinkedIn"): same people, saved back onto the prospects.
      const id = searchId.slice(5);
      const name = snap.lists.find((l) => l.id === id)?.name ?? "that list";
      setMsg(`Reading "${name}"…`);
      const r = await act({ action: "prospectEmails", listId: id });
      if (!r.ok) { setMsg(r.error); return; }
      const people = r.data.people as { id: string; name: string; email: string }[];
      const none = Number(r.data.noEmail) || 0;
      setItems(people.map((p) => ({ email: p.email, name: p.name, id: p.id, src: "prospect" as const })));
      setResults(new Map()); setProgress(0);
      setMsg(people.length ? `${people.length.toLocaleString()} people with an email in "${name}"${none ? `. ${none.toLocaleString()} more have no email yet: use Find email on the Prospects tab first` : ""}.` : `Nobody in "${name}" has an email yet. Use Find email on the Prospects tab first.`);
      return;
    }
    setMsg("Reading your LinkedIn database…");
    const r = await act({ action: "liEmails", searchId });
    if (!r.ok) { setMsg(r.error); return; }
    const list = r.data.people as { id: string; name: string; email: string }[];
    setItems(list.map((p) => ({ email: p.email.toLowerCase(), name: p.name, id: p.id, src: "li" as const })));
    setResults(new Map()); setProgress(0);
    setMsg(list.length ? `${list.length.toLocaleString()} people with an email, out of ${Number(r.data.total).toLocaleString()} matching.${Number(r.data.total) > list.length ? ` The other ${(Number(r.data.total) - list.length).toLocaleString()} have no email yet: reveal their emails on the LinkedIn database results first.` : ""}` : `None of the ${Number(r.data.total).toLocaleString()} matching people has an email yet. Reveal emails on the LinkedIn database results first.`);
  }

  async function run() {
    stop.current = false; setRunning(true); setMsg("");
    const todo = items.filter((i) => !results.has(i.email));
    let finished = 0;
    for (let i = 0; i < todo.length && !stop.current; i += CHUNK) {
      const chunk = [...new Set(todo.slice(i, i + CHUNK).map((x) => x.email))];
      const r = await post({ action: "bulkVerify", emails: chunk });
      if (!r.ok) { setMsg(r.error); break; }
      const got = r.data.results as { email: string; status: EmailStatus; note: string }[];
      setResults((prev) => { const n = new Map(prev); for (const g of got) n.set(g.email, { status: g.status, note: g.note }); return n; });
      finished += chunk.length;
      setProgress(Math.min(100, Math.round(((items.length - todo.length + finished) / items.length) * 100)));
    }
    setRunning(false);
    if (stop.current) setMsg("Stopped. What was checked so far is kept.");
  }

  const rowsOut = (onlyValidRows: boolean) => [["Email", "Name", "Status", "Note"], ...items.filter((i) => results.has(i.email) && (!onlyValidRows || results.get(i.email)!.status === "valid")).map((i) => [i.email, i.name ?? "", STATUS_DOT[results.get(i.email)!.status][1], results.get(i.email)!.note])];

  async function saveList() {
    const rows = items.filter((i) => results.has(i.email)).map((i) => ({ email: i.email, status: results.get(i.email)!.status, note: results.get(i.email)!.note }));
    const r = await act({ action: "importVerified", name: listName, rows, basis, onlyValid });
    setMsg(r.ok ? `Saved ${r.data.added} addresses to the list "${listName}".` : r.error);
    if (r.ok) setListName("");
  }

  async function saveProspects() {
    const ups = items.filter((i) => i.id && results.has(i.email)).map((i) => ({ id: i.id!, status: results.get(i.email)!.status, note: results.get(i.email)!.note }));
    let n = 0;
    for (let i = 0; i < ups.length; i += 1000) { const r = await act({ action: "prospectApplyVerdicts", updates: ups.slice(i, i + 1000) }); if (!r.ok) { setMsg(r.error); return; } n += Number(r.data.updated) || 0; }
    setMsg(`Updated the email status of ${n} prospects.`);
  }

  async function saveLinkedin() {
    const ups = items.filter((i) => i.id && results.has(i.email)).map((i) => ({ id: i.id!, status: results.get(i.email)!.status }));
    let n = 0;
    for (let i = 0; i < ups.length; i += CHUNK) { const r = await act({ action: "liApplyVerdicts", updates: ups.slice(i, i + CHUNK) }); if (!r.ok) { setMsg(r.error); return; } n += Number(r.data.updated) || 0; }
    setMsg(`Updated the email status of ${n} people in your LinkedIn database.`);
  }

  const tab = (m: Mode, label: string, d: string) => (
    <button key={m} role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setItems([]); setResults(new Map()); setMsg(""); setProgress(0); }} style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "12px 4px", marginRight: 22, border: 0, borderBottom: mode === m ? "3px solid var(--accent)" : "3px solid transparent", background: "none", cursor: "pointer", fontWeight: 600, color: mode === m ? "var(--accent)" : "inherit" }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>{label}
    </button>
  );

  return (
    <div style={{ maxWidth: 980, margin: "0 auto" }}>
      <div className="card" style={{ padding: "0 24px 24px" }}>
        <div role="tablist" style={{ borderBottom: "1px solid var(--border)", marginBottom: 18 }}>
          {tab("file", "Add from file", "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M12 17v-6m0 0-2.5 2.5M12 11l2.5 2.5")}
          {tab("manual", "Add manually", "M4 7h16M4 12h10M4 17h13")}
          {tab("prospects", "From my prospects", "M3 7h18M3 12h18M3 17h18")}
          {tab("linkedin", "From LinkedIn search", "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8")}
        </div>

        {mode === "file" ? (
          <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) void readFile(f); }}
            style={{ border: "2px dashed var(--border)", borderRadius: 10, padding: "34px 16px", textAlign: "center", background: over ? "color-mix(in srgb, var(--accent) 12%, transparent)" : "var(--bg-hover, rgba(127,127,127,.08))" }}>
            <div style={{ fontWeight: 700, fontSize: "1.05rem" }}>Upload or drop a file here</div>
            <button className="btn btn-primary" style={{ margin: "14px 0 10px" }} onClick={() => picker.current?.click()}>⬆ Choose file</button>
            <input ref={picker} type="file" accept=".csv,.txt,text/csv,text/plain" aria-label="Choose a CSV or TXT file" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) void readFile(f); e.target.value = ""; }} />
            <p style={{ ...hint, maxWidth: 440, margin: "0 auto" }}>Bulk email verification reads CSV and TXT files and checks up to {MAX_LINES.toLocaleString()} addresses per file, in any column. For an Excel sheet, save it as CSV first.</p>
            {fileName ? <p style={hint}>{fileName}</p> : null}
          </div>
        ) : null}

        {mode === "manual" ? (
          <div>
            <textarea className="input" rows={8} aria-label="Email addresses" placeholder={"Paste addresses, one per line (or separated by commas):\nname@company.com"} value={manual} onChange={(e) => setManual(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} />
            <div style={{ ...row, marginTop: 8 }}><button className="btn btn-secondary" disabled={!manual.trim()} onClick={() => load(extractEmails(manual).emails)}>Use these addresses</button></div>
          </div>
        ) : null}

        {mode === "prospects" ? (
          <div>
            <p style={hint}>Checks the emails of everyone in your Prospects tab, and saves each verdict back on the person. Pick a list to check only that list.</p>
            <div style={row}>
              <select className="input" aria-label="Which prospects" value={listId} onChange={(e) => setListId(e.target.value)}><option value="">All my prospects</option>{snap.lists.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.count.toLocaleString()})</option>)}</select>
              <button className="btn btn-secondary" onClick={loadProspects}>Load their emails</button>
            </div>
          </div>
        ) : null}

        {mode === "linkedin" ? (
          <div>
            <p style={hint}>Checks the emails of people in your LinkedIn database (the ones you revealed or found on the LinkedIn database results), and saves each verdict back on the person. Pick a saved search, or one of your saved lists, to check only those people.</p>
            <div style={row}>
              <select className="input" aria-label="Which people" value={searchId} onChange={(e) => setSearchId(e.target.value)}><option value="">Everyone in my LinkedIn database</option>{people.length ? <optgroup label="Saved searches">{people.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup> : null}{snap.lists.length ? <optgroup label="Saved lists">{snap.lists.map((l) => <option key={l.id} value={`list:${l.id}`}>{l.name} ({l.count.toLocaleString()})</option>)}</optgroup> : null}</select>
              <button className="btn btn-secondary" onClick={loadLinkedin}>Load their emails</button>
            </div>
          </div>
        ) : null}

        {msg ? <p role="status" style={{ ...hint, color: "var(--text-primary)", marginTop: 12 }}>{msg}</p> : null}

        {items.length ? (
          <div style={{ marginTop: 14 }}>
            <div style={{ ...row, marginBottom: 8 }}>
              <button className="btn btn-primary" disabled={running || done === items.length} onClick={run}>{running ? "Verifying…" : done ? `Verify the other ${(items.length - done).toLocaleString()}` : `Verify ${items.length.toLocaleString()} emails`}</button>
              {running ? <button className="btn btn-secondary" onClick={() => { stop.current = true; }}>Stop</button> : null}
              <span style={hint}>Checked in batches of {CHUNK}. Uses Build Credits per 100 addresses (agency accounts are unmetered).</span>
            </div>
            {running || done ? (
              <div aria-label="Progress" style={{ height: 8, background: "var(--border)", borderRadius: 8, overflow: "hidden", marginBottom: 10 }}><div style={{ width: `${Math.round((done / items.length) * 100)}%`, height: "100%", background: "var(--accent)", transition: "width .3s" }} /></div>
            ) : null}
            {done ? (
              <>
                <div style={{ ...row, marginBottom: 8 }}>
                  <button className={filter === "" ? "btn btn-primary" : "btn btn-secondary"} onClick={() => setFilter("")}>All {done.toLocaleString()}</button>
                  {(Object.keys(STATUS_DOT) as EmailStatus[]).filter((k) => counts[k]).map((k) => <button key={k} className={filter === k ? "btn btn-primary" : "btn btn-secondary"} onClick={() => setFilter(filter === k ? "" : k)}><span aria-hidden style={{ display: "inline-block", width: 8, height: 8, borderRadius: 8, background: STATUS_DOT[k][0], marginRight: 6 }} />{STATUS_DOT[k][1]} {counts[k].toLocaleString()}</button>)}
                  <span style={{ flex: 1 }} />
                  <button className="btn btn-secondary" onClick={() => dl("verified-emails.csv", rowsOut(false))}>Download all</button>
                  <button className="btn btn-secondary" disabled={!counts.valid} onClick={() => dl("valid-emails.csv", rowsOut(true))}>Download valid only</button>
                </div>
                <div className="card" style={{ padding: 0, overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
                    <thead><tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)", fontSize: "0.72rem", textTransform: "uppercase" }}><th style={{ padding: 10 }}>{mode === "linkedin" || mode === "prospects" ? "Prospect" : "#"}</th><th>Email</th><th>Result</th></tr></thead>
                    <tbody>
                      {shown.map((i, n) => { const r = results.get(i.email); const d = r ? STATUS_DOT[r.status] : STATUS_DOT.unknown; return (
                        <tr key={`${i.email}-${n}`} style={{ borderBottom: "1px solid var(--border)" }}>
                          <td style={{ padding: 10, fontWeight: 600 }}>{mode === "linkedin" || mode === "prospects" ? i.name || "—" : n + 1}</td>
                          <td>{r ? <span aria-hidden style={{ display: "inline-block", width: 8, height: 8, borderRadius: 8, background: d[0], marginRight: 7 }} /> : null}{i.email}</td>
                          <td>{r ? <span title={r.note}>{d[1]} <span style={hint}>{r.note}</span></span> : <span style={hint}>waiting</span>}</td>
                        </tr>
                      ); })}
                    </tbody>
                  </table>
                </div>
                {done > 200 ? <p style={hint}>Showing the first 200. Download the file for all {done.toLocaleString()}.</p> : null}
                <div className="card" style={{ marginTop: 12 }}>
                  <strong style={{ fontSize: "0.9rem" }}>Keep the results</strong>
                  <div style={{ ...row, marginTop: 8 }}>
                    <input className="input" aria-label="New list name" placeholder="Save as a new list…" value={listName} onChange={(e) => setListName(e.target.value)} style={{ minWidth: 200 }} />
                    <select className="input" aria-label="Reason for contact" value={basis} onChange={(e) => setBasis(e.target.value)}>{BASES.map((b) => <option key={b} value={b}>{BASIS_LABEL[b]}</option>)}</select>
                    <label style={{ fontSize: "0.82rem" }}><input type="checkbox" checked={onlyValid} onChange={(e) => setOnlyValid(e.target.checked)} /> Only the valid ones</label>
                    <button className="btn btn-secondary" disabled={!listName.trim()} onClick={saveList}>Save list</button>
                    {items.some((i) => i.src === "li") ? <button className="btn btn-secondary" onClick={saveLinkedin}>Save verdicts to my LinkedIn database</button> : null}
                    {items.some((i) => i.src === "prospect") ? <button className="btn btn-secondary" onClick={saveProspects}>Save verdicts to my prospects</button> : null}
                  </div>
                </div>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 30, alignItems: "center", padding: "34px 10px" }}>
        <div>
          <h2 style={{ fontSize: "1.1rem", margin: "0 0 12px" }}>Never waste a minute on bad leads</h2>
          {["Format, throwaway-provider and shared-address (info@, sales@) checks", "A mail-server (MX) check on every domain", "A mailbox check against the mail server and catch-all detection, where this server is allowed to make it", `Up to ${MAX_LINES.toLocaleString()} addresses per file, checked ${CHUNK} at a time`, "Download all, or only the valid ones, or keep them as a list"].map((t) => <div key={t} style={{ display: "flex", gap: 8, fontSize: "0.88rem", margin: "7px 0" }}><span style={{ color: "#65A30D" }} aria-hidden>✓</span>{t}</div>)}
          <p style={hint}>Valid means the checks that could be made passed. Where a mail server can't be asked, the result says exactly what was and wasn't tested; no checker can promise a mailbox exists.</p>
        </div>
        <div className="card" aria-label="Example results" style={{ padding: 12 }}>
          <div style={{ fontSize: "0.7rem", fontWeight: 700, textTransform: "uppercase", display: "flex", justifyContent: "space-between", color: "var(--text-muted)", marginBottom: 6 }}><span>Example</span><span>Result</span></div>
          {([["ann.lee@example.com", "valid"], ["info@example.com", "risky"], ["bob@no-such-domain.test", "invalid"], ["sam@catch-all.example", "catch_all"]] as [string, EmailStatus][]).map(([e, s]) => <div key={e} style={{ display: "flex", justifyContent: "space-between", padding: "7px 4px", fontSize: "0.82rem", borderTop: "1px solid var(--border)" }}><span><span aria-hidden style={{ display: "inline-block", width: 8, height: 8, borderRadius: 8, background: STATUS_DOT[s][0], marginRight: 7 }} />{e}</span><span style={hint}>{STATUS_DOT[s][1]}</span></div>)}
        </div>
      </div>
    </div>
  );
}
