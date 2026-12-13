"use client";

// Google search (SERP) for LinkedIn profiles, on the Prospects page. The operator fields build one Google query (Boolean text included);
// "Open on Google" opens that results page in the person's own browser, where the Cluvex extension reads each result's title and
// description with its Capture buttons. The LM Studio agent can write the fields from a sentence. Nothing here calls Google.

import { ExtensionDownload } from "@/components/outreach/extension-download";
import { useCallback, useEffect, useState } from "react";
import { SERP_MAX_PAGES, emptySerp, type SerpQuery } from "@/lib/outreach/serp";
import { hint, lab, post, row, type Act } from "./api";

const FIELDS: { key: keyof SerpQuery; label: string; placeholder: string; help: string }[] = [
  { key: "site", label: "site:", placeholder: "linkedin.com/in/", help: "Search for results from a particular website. Profiles are linkedin.com/in/." },
  { key: "intitle", label: "intitle:", placeholder: "online-marketer OR digital-marketer", help: "A word in the title tag (the profile headline). Boolean allowed." },
  { key: "intext", label: "intext:", placeholder: "freelancer", help: "A word in the description. Boolean allowed." },
  { key: "allintitle", label: "allintitle:", placeholder: "digital-marketer", help: "Every word in the title tag." },
  { key: "inurl", label: "inurl:", placeholder: "linkedin", help: "A word in the address. Boolean allowed." },
  { key: "allinurl", label: "allinurl:", placeholder: "linkedin.in", help: "Every word in the address." },
  { key: "allintext", label: "allintext:", placeholder: "online-digital-marketer", help: "Every word in the description." },
  { key: "any", label: "Boolean text", placeholder: '(sales OR marketing) AND "Head of" NOT intern', help: 'AND, OR, NOT, "quotes" and brackets, added as plain search words.' },
  { key: "email", label: "email:", placeholder: "@gmail.com, @yahoo.com", help: "Only the provider: no full address needed. The full email address shows in the Google result, and the LM Studio agent reads it from there." },
  { key: "location", label: "location:", placeholder: "India", help: "A place written in the result text. Separate several with commas." },
  { key: "phone", label: "phone:", placeholder: "+91", help: "A dialling code or number written in the result text." },
];

const HELP: [string, string, string][] = [
  ["site:", "Search for results from a particular website.", "site:linkedin.com/in/"],
  ["intitle:", "Pages with a particular word in the title tag.", "intitle:developer"],
  ["intext:", "Pages with a particular word in their content.", "intext:javascript"],
  ["allintitle:", "Pages with multiple words in the title tag.", "allintitle:python developer"],
  ["inurl: / allinurl:", "A word, or several words, in the URL.", "inurl:linkedin"],
  ["allintext:", "Pages with multiple words in their content.", "allintext:javascript python"],
  ["AND / OR / NOT", "All keywords, at least one keyword, or exclude a keyword.", "(sales OR marketing) NOT intern"],
  ['"Quotes"', "Exact expression of several words.", '"Head of Sales"'],
  ["( )", "Combine Boolean operators.", "(VP OR Head) AND (Sales OR Marketing)"],
];

interface Row { id: string; name: string; title: string; company: string; location: string; email: string; phone: string; url: string; capturedAt: number }

// A cell that starts with = + - or @ would run as a formula when the file is opened in a spreadsheet, so it is made plain text.
const csvCell = (v: string): string => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;

/** The people saved from Google results so far. It refreshes while the section is open, so rows appear as you press Capture on Google. */
function ResultsTable({ open }: { open: boolean }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    // post, not the page's act(): act reloads the whole Outreach snapshot after every call, which would re-render this on every refresh.
    const r = await post({ action: "serpResults" });
    if (r.ok) { setRows((r.data.rows as Row[]) ?? []); setErr(""); } else setErr(r.error);
  }, []);
  useEffect(() => {
    if (!open) return;
    void load();
    const t = setInterval(() => void load(), 8000);
    return () => clearInterval(t);
  }, [open, load]);
  const exportCsv = () => {
    const head = ["Name", "Job title", "Company", "Location", "Email", "Phone", "LinkedIn"];
    const body = (rows ?? []).map((r) => [r.name, r.title, r.company, r.location, r.email, r.phone, r.url].map(csvCell).join(","));
    const url = URL.createObjectURL(new Blob([[head.map(csvCell).join(","), ...body].join("\n")], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = "google-results.csv"; a.click(); URL.revokeObjectURL(url);
  };
  const th: React.CSSProperties = { textAlign: "left", padding: "6px 8px", borderBottom: "1px solid var(--border)", whiteSpace: "nowrap" };
  const td: React.CSSProperties = { padding: "6px 8px", borderBottom: "1px solid var(--border)", verticalAlign: "top" };
  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ ...row, justifyContent: "space-between" }}>
        <strong>Results from Google{rows ? ` (${rows.length})` : ""}</strong>
        <span style={row}>
          <button className="btn btn-ghost" onClick={() => void load()}>Refresh</button>
          <button className="btn btn-secondary" disabled={!rows?.length} onClick={exportCsv}>Download CSV</button>
        </span>
      </div>
      {err ? <p style={hint}>{err}</p> : null}
      {rows && !rows.length ? <p style={hint}>Nothing yet. On the Google results page, press <b>Capture page</b> in the Cluvex extension: the people it saves appear here, with the email and phone number the AI Employee read from each result.</p> : null}
      {rows?.length ? (
        <div style={{ overflowX: "auto", maxHeight: 420, overflowY: "auto", border: "1px solid var(--border)", borderRadius: 8, marginTop: 6 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.78rem" }}>
            <thead style={{ position: "sticky", top: 0, background: "var(--bg-panel, #fff)" }}><tr>{["Name", "Job title", "Company", "Location", "Email", "Phone", "Saved"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td style={td}><a href={r.url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)" }}>{r.name || "Profile"}</a></td>
                  <td style={td}>{r.title || "–"}</td>
                  <td style={td}>{r.company || "–"}</td>
                  <td style={td}>{r.location || "–"}</td>
                  <td style={td}>{r.email || "–"}</td>
                  <td style={td}>{r.phone || "–"}</td>
                  <td style={{ ...td, whiteSpace: "nowrap", color: "var(--text-muted)" }}>{new Date(r.capturedAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

interface Built { q: string; url: string; warnings: string[]; engine: string; why: string; need: { email: string[]; location: string[]; phone: string[] } | null }

export function SerpSearch({ act, aiUsed, aiLimit }: { act: Act; aiUsed?: number; aiLimit?: number }) {
  const [f, setF] = useState<SerpQuery>(emptySerp());
  const [text, setText] = useState("");
  const [useAi, setUseAi] = useState(true);
  const [enforce, setEnforce] = useState(true);
  const [page, setPage] = useState(0);
  const [built, setBuilt] = useState<Built | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [help, setHelp] = useState(false);
  const [isOpen, setIsOpen] = useState(false);

  async function build(pg = page, withText = false) {
    setBusy(true); setMsg("");
    const r = await act({ action: "serpSearch", text: withText ? text : "", query: f, useAi, page: pg, enforce });
    setBusy(false);
    if (!r.ok) { setMsg(r.error); return null; }
    const d = r.data as unknown as { query: SerpQuery; q: string; url: string; warnings: string[]; engine: string; why: string; need: Built["need"] };
    setF(d.query); setBuilt({ q: d.q, url: d.url, warnings: d.warnings, engine: d.engine, why: d.why, need: d.need });
    return d;
  }

  const open = async (pg: number) => {
    const d = await build(pg);
    if (d) { setPage(pg); window.open(d.url, "_blank", "noopener,noreferrer"); }
  };

  return (
    <details className="card" style={{ maxWidth: 980, margin: "0 auto 18px" }} onToggle={(e) => setIsOpen(e.currentTarget.open)}>
      <summary style={{ cursor: "pointer", fontWeight: 700 }}>Google search for LinkedIn profiles (title and description)</summary>
      <p style={hint}>Build a Google search with operators and Boolean words, open it, then press <b>Capture page</b> (or <b>Capture &amp; next</b>) in the Cluvex extension on the Google results page. It reads each result&apos;s title and description and saves the profiles, with any email or phone number written in that public text.</p>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, margin: "4px 0 12px", padding: "10px 12px", border: "1px solid var(--border)", borderRadius: 10, background: "var(--bg-panel)" }}>
        <ExtensionDownload label="⬇ Download the Cluvex Chrome extension" />
        <span style={{ ...hint, margin: 0, flex: "1 1 320px" }}>Collects the results for you: unzip it, open <b>chrome://extensions</b>, turn on <b>Developer mode</b>, press <b>Load unpacked</b> and choose the <b>cluvex-prospect-finder</b> folder. Then paste your Cluvex address and a capture token (LinkedIn accounts, <i>Set up the extension</i>) into its popup, open the Google search below and press <b>Capture page</b> or <b>Capture &amp; next</b>.</span>
      </div>

      <div style={{ marginBottom: 10 }}>
        <label style={lab} htmlFor="serp-sentence">Describe who to find</label>
        <textarea id="serp-sentence" className="input" rows={2} placeholder="Freelance online digital marketers in India who list a gmail address and a +91 number" value={text} onChange={(e) => setText(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} />
        <div style={{ ...row, justifyContent: "space-between", marginTop: 4 }}>
          <label style={{ fontSize: "0.78rem" }}><input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} /> Let AI Employee write the operators</label>
          <span style={row}>
            {aiLimit ? <span title="AI searches used today" style={{ ...hint, margin: 0 }}>✦ {aiUsed ?? 0}/{aiLimit}</span> : null}
            <button className="btn btn-secondary" disabled={busy || !text.trim()} onClick={() => void build(0, true).then(() => setPage(0))}>Write the search</button>
          </span>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "8px 12px" }}>
        {FIELDS.map((x) => (
          <div key={x.key}>
            <label style={lab} htmlFor={`serp-${x.key}`} title={x.help}>{x.label}</label>
            <input id={`serp-${x.key}`} className="input" style={{ width: "100%", boxSizing: "border-box" }} placeholder={x.placeholder} value={f[x.key]} onChange={(e) => { setF({ ...f, [x.key]: e.target.value }); setBuilt(null); }} />
          </div>
        ))}
      </div>

      <label style={{ display: "block", fontSize: "0.78rem", marginTop: 10 }} title="Google has no email:, location: or phone: operators. They are searched as exact words, and the extension then saves only results whose own text shows them.">
        <input type="checkbox" checked={enforce} onChange={(e) => { setEnforce(e.target.checked); setBuilt(null); }} /> Enforce email, location and phone: save only results whose title or description shows them
      </label>
      <div style={{ ...row, marginTop: 12 }}>
        <button className="btn btn-primary" disabled={busy} onClick={() => void build()}>Build search</button>
        <label style={{ fontSize: "0.8rem" }}>Page <select className="input" value={page} onChange={(e) => { setPage(Number(e.target.value)); setBuilt(null); }}>{Array.from({ length: SERP_MAX_PAGES }, (_, i) => <option key={i} value={i}>{i + 1}</option>)}</select></label>
        <button className="btn btn-primary" disabled={busy} onClick={() => void open(page)}>Open on Google ↗</button>
        {built ? <button className="btn btn-ghost" disabled={busy || page + 1 >= SERP_MAX_PAGES} onClick={() => void open(page + 1)}>Open next page ↗</button> : null}
        <button className="btn btn-ghost" onClick={() => { setF(emptySerp()); setBuilt(null); setMsg(""); setPage(0); }}>Reset</button>
      </div>

      {msg ? <p role="status" style={{ ...hint, color: "var(--text-primary)" }}>{msg}</p> : null}
      {built ? (
        <div style={{ marginTop: 10 }}>
          <label style={lab} htmlFor="serp-query">The Google search{built.engine === "lmstudio" ? " (written by the LM Studio agent: check it)" : ""}</label>
          <div style={row}>
            <input id="serp-query" className="input" readOnly value={built.q} onFocus={(e) => e.currentTarget.select()} style={{ flex: 1, minWidth: 220 }} />
            <button className="btn btn-secondary" onClick={() => { void navigator.clipboard?.writeText(built.q); setMsg("Copied."); }}>Copy</button>
          </div>
          {built.why ? <p style={hint}>{built.why}</p> : null}
          {built.need ? <p style={hint}>Saved only when the result shows: {[built.need.email.length ? `an email at ${built.need.email.join(" or ")}` : "", built.need.location.length ? `the place ${built.need.location.join(" or ")}` : "", built.need.phone.length ? `a phone number starting ${built.need.phone.join(" or ")}` : ""].filter(Boolean).join("; ")}. Others are counted as "not matching" and skipped.</p> : null}
          {built.warnings.map((w) => <p key={w} style={{ ...hint, color: "var(--warning, #b45309)" }}>{w}</p>)}
          <p style={hint}>Page {page + 1} of up to {SERP_MAX_PAGES}. On Google, press the extension&apos;s <b>Capture &amp; next</b> to save a page and turn to the next one; it reads one page per click and never searches or pages by itself.</p>
        </div>
      ) : null}

      <ResultsTable open={isOpen} />

      <button className="btn btn-ghost" style={{ marginTop: 6 }} onClick={() => setHelp(!help)}>{help ? "Hide" : "Show"} the operators</button>
      {help ? (
        <table style={{ width: "100%", fontSize: "0.78rem", borderCollapse: "collapse", marginTop: 6 }}>
          <thead><tr>{["Operator", "What it does", "Example"].map((h) => <th key={h} style={{ textAlign: "left", padding: "4px 6px", borderBottom: "1px solid var(--border)" }}>{h}</th>)}</tr></thead>
          <tbody>{HELP.map(([a, b, c]) => <tr key={a}><td style={{ padding: "4px 6px" }}><code>{a}</code></td><td style={{ padding: "4px 6px" }}>{b}</td><td style={{ padding: "4px 6px" }}><code>{c}</code></td></tr>)}</tbody>
        </table>
      ) : null}
    </details>
  );
}
