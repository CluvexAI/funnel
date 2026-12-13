"use client";

// Do not contact list, like Snov.io's "Do-not-email List": add entries manually (emails, domains or LinkedIn profile links, separated by commas,
// semicolons, spaces or line breaks) or upload many at once from a CSV or text file. Nobody on this list is ever emailed or given a LinkedIn
// task, in any campaign. People who unsubscribe and addresses that bounce are added automatically and cannot be removed here.

import { useCallback, useEffect, useMemo, useState } from "react";
import { parseDnc } from "@/lib/outreach/dnc";
import { hint, post, row, type Act } from "./api";
import { confirmDialog } from "@/components/ui/dialogs";

interface DncRow { kind: "email" | "domain" | "linkedin"; value: string; reason: string; at: number; removable: boolean }
interface ListData { rows: DncRow[]; total: number; all: number; counts: { email: number; domain: number; linkedin: number }; page: number }
interface Report { added: number; duplicates: number; alreadyThere: number; invalid: string[]; counts: { email: number; domain: number; linkedin: number }; stopped: number }

const KIND: Record<DncRow["kind"], string> = { email: "Email", domain: "Domain", linkedin: "LinkedIn profile" };

function Preview({ text }: { text: string }) {
  const p = useMemo(() => parseDnc(text), [text]);
  if (!text.trim()) return null;
  const parts = [p.counts.email && `${p.counts.email} email${p.counts.email === 1 ? "" : "s"}`, p.counts.domain && `${p.counts.domain} domain${p.counts.domain === 1 ? "" : "s"}`, p.counts.linkedin && `${p.counts.linkedin} LinkedIn profile${p.counts.linkedin === 1 ? "" : "s"}`].filter(Boolean);
  return (
    <p style={{ ...hint, color: "var(--text-primary)" }}>
      {parts.length ? `Found ${parts.join(", ")}.` : "No entries found yet."}
      {p.duplicates ? ` ${p.duplicates} repeated.` : ""}
      {p.invalid.length ? <span style={{ color: "#EAB308" }}> {p.invalid.length > 49 ? "50+" : p.invalid.length} not recognised and will be skipped ({p.invalid.slice(0, 3).join(", ")}{p.invalid.length > 3 ? ", …" : ""}).</span> : null}
    </p>
  );
}

export function DoNotContact({ act }: { act: Act }) {
  const [tab, setTab] = useState<"manual" | "file">("manual");
  const [text, setText] = useState("");
  const [fileText, setFileText] = useState("");
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<ListData | null>(null);

  const load = useCallback(async () => {
    const r = await post({ action: "suppressionList", q, kind, page });
    if (r.ok) setData(r.data as unknown as ListData);
  }, [q, kind, page]);
  useEffect(() => { void load(); }, [load]);

  async function add(source: string, reason: string, clear: () => void) {
    setBusy(true); setErr(""); setReport(null);
    const r = await act({ action: "suppressBulk", text: source, reason });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    setReport(r.data as unknown as Report);
    clear();
    setPage(0);
    void load();
  }

  const fileParsed = useMemo(() => parseDnc(fileText), [fileText]);
  const card = (k: "manual" | "file", icon: string, title: string, sub: string) => (
    <button onClick={() => { setTab(k); setErr(""); setReport(null); }} aria-pressed={tab === k} style={{ display: "flex", gap: 12, alignItems: "center", textAlign: "left", border: tab === k ? "1px solid var(--accent)" : "1px solid var(--border)", background: tab === k ? "rgba(124,58,237,.08)" : "var(--bg-panel, transparent)", padding: "16px 18px", cursor: "pointer", color: "inherit", flex: 1, minWidth: 240 }}>
      <span aria-hidden style={{ width: 38, height: 38, borderRadius: 10, background: "var(--bg-hover, rgba(127,127,127,.12))", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{icon}</span>
      <span><div style={{ fontWeight: 700, color: tab === k ? "var(--accent)" : undefined }}>{title}</div><div style={hint}>{sub}</div></span>
    </button>
  );

  return (
    <div>
      <div style={{ ...row, justifyContent: "space-between", marginBottom: 10 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "1.35rem", fontWeight: 500 }}>Do not contact list</h2>
          <p style={{ ...hint, margin: "2px 0 0" }}>Nobody here is ever emailed or given a LinkedIn task, in any campaign. People who click Unsubscribe and addresses that bounce are added automatically, and can&apos;t be removed.</p>
        </div>
        <button className="btn btn-secondary" style={{ color: "#EF4444" }} disabled={!data?.all} title="Removes what you added by hand or in bulk. Unsubscribes and bounces stay." onClick={async () => { if (!(await confirmDialog("Remove everything you added by hand or in bulk? Unsubscribes and bounced addresses stay on the list."))) return; const r = await act({ action: "clearSuppressions" }); setReport(null); setErr(""); if (r.ok) { setPage(0); void load(); setErr(`Removed ${r.data.removed} entr${r.data.removed === 1 ? "y" : "ies"}.`); } else setErr(r.error); }}>🗑 Remove added entries</button>
      </div>

      <div style={{ background: "var(--bg-hover, rgba(127,127,127,.07))", borderRadius: 14, padding: 18, marginBottom: 16 }}>
        <div style={{ display: "flex", flexWrap: "wrap", border: "1px solid var(--border)", borderRadius: 12, overflow: "hidden", marginBottom: 14 }}>
          {card("manual", "≡", "Add manually", "Enter emails, domains or LinkedIn profile URLs.")}
          {card("file", "⬆", "Upload from file", "Import multiple entries at once.")}
        </div>

        {tab === "manual" ? (
          <>
            <textarea className="input" aria-label="Emails, domains or LinkedIn profile URLs" rows={8} placeholder="Separate entries with commas, semicolons, spaces or line breaks" value={text} onChange={(e) => setText(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} />
            <Preview text={text} />
            <button className="btn btn-primary" disabled={busy || !parseDnc(text).entries.length} onClick={() => add(text, "added in bulk", () => setText(""))}>+ Add</button>
          </>
        ) : (
          <>
            <label style={{ display: "block" }}>
              <span style={{ ...hint, display: "block", marginBottom: 6 }}>A CSV or text file with emails, domains or LinkedIn profile links, in any columns or one per line. (An Excel file? Save it as CSV first.)</span>
              <input type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" aria-label="Choose a file" onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                setFileName(f.name);
                setFileText(f.size > 3_000_000 ? "" : await f.text());
                setErr(f.size > 3_000_000 ? "That file is too large. Split it into files under about 3 MB." : "");
                setReport(null);
              }} />
            </label>
            {fileName ? <p style={{ ...hint, color: "var(--text-primary)" }}>{fileName}: {fileParsed.entries.length ? `${fileParsed.entries.length.toLocaleString()} entr${fileParsed.entries.length === 1 ? "y" : "ies"} found (${fileParsed.counts.email} emails, ${fileParsed.counts.domain} domains, ${fileParsed.counts.linkedin} LinkedIn profiles)` : "no emails, domains or LinkedIn links found"}{fileParsed.invalid.length ? `. ${fileParsed.invalid.length > 49 ? "50+" : fileParsed.invalid.length} not recognised and will be skipped.` : "."}</p> : null}
            <button className="btn btn-primary" disabled={busy || !fileParsed.entries.length} onClick={() => add(fileText, "imported from file", () => { setFileText(""); setFileName(""); })}>+ Add {fileParsed.entries.length ? fileParsed.entries.length.toLocaleString() : ""} from file</button>
          </>
        )}

        {err ? <p role="alert" style={{ ...hint, color: err.startsWith("Removed") ? "var(--text-primary)" : "#EF4444" }}>{err}</p> : null}
        {report ? (
          <p role="status" style={{ ...hint, color: "var(--text-primary)" }}>
            Added {report.added.toLocaleString()} ({report.counts.email} emails, {report.counts.domain} domains, {report.counts.linkedin} LinkedIn profiles).
            {report.alreadyThere ? ` ${report.alreadyThere} were already on the list.` : ""}
            {report.stopped ? ` ${report.stopped} ${report.stopped === 1 ? "person" : "people"} in a running sequence stopped.` : ""}
            {report.invalid.length ? ` Skipped as not recognised: ${report.invalid.slice(0, 5).join(", ")}${report.invalid.length > 5 ? ", …" : ""}.` : ""}
            {" "}They won&apos;t be contacted. To also delete their records, use Opt out &amp; erase in the LinkedIn database.
          </p>
        ) : null}
      </div>

      <div style={{ ...row, marginBottom: 8, justifyContent: "space-between" }}>
        <strong>{data ? `${data.all.toLocaleString()} on the list` : "…"}{data ? <span style={{ ...hint, marginLeft: 8 }}>{data.counts.email} emails · {data.counts.domain} domains · {data.counts.linkedin} LinkedIn profiles</span> : null}</strong>
        <span style={row}>
          <input className="input" aria-label="Search the list" placeholder="Search" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} style={{ minWidth: 200 }} />
          <select className="input" aria-label="Type" value={kind} onChange={(e) => { setKind(e.target.value); setPage(0); }}><option value="">All types</option><option value="email">Emails</option><option value="domain">Domains</option><option value="linkedin">LinkedIn profiles</option></select>
        </span>
      </div>
      <div className="card" style={{ padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
          <thead><tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)" }}>{["Entry", "Type", "Why", "Added", ""].map((h, i) => <th key={h || "x"} style={{ padding: i ? "10px 8px" : "10px 12px", fontSize: "0.72rem", letterSpacing: ".05em", color: "var(--text-muted)" }}>{h.toUpperCase()}</th>)}</tr></thead>
          <tbody>
            {data?.rows.map((r) => (
              <tr key={`${r.kind}:${r.value}`} style={{ borderBottom: "1px solid var(--border)" }}>
                <td style={{ padding: "8px 12px", overflowWrap: "anywhere" }}>{r.value}</td>
                <td>{KIND[r.kind]}</td>
                <td style={{ color: "var(--text-muted)" }}>{r.reason}</td>
                <td style={{ whiteSpace: "nowrap", color: "var(--text-muted)" }}>{new Date(r.at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</td>
                <td style={{ textAlign: "right", paddingRight: 12 }}>{r.removable ? <button className="btn btn-ghost" onClick={async () => { await act({ action: "unsuppress", kind: r.kind, value: r.value }); void load(); }}>Remove</button> : <span style={hint} title="The person asked not to be contacted">locked</span>}</td>
              </tr>
            ))}
            {data && !data.rows.length ? <tr><td colSpan={5} style={{ padding: 20, textAlign: "center", color: "var(--text-muted)" }}>{data.all ? "Nothing matches." : "The list is empty."}</td></tr> : null}
          </tbody>
        </table>
      </div>
      <div style={{ ...row, justifyContent: "flex-end", marginTop: 8 }}>
        <button className="btn btn-ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
        <button className="btn btn-ghost" disabled={!data || (page + 1) * 50 >= data.total} onClick={() => setPage(page + 1)}>Next</button>
      </div>
    </div>
  );
}
