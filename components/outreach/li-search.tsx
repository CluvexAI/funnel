"use client";

// LinkedIn Search: give the AI Employee (the LM Studio search agent) a goal, or fill in the filters, and it searches Google for LinkedIn profiles,
// reads each result's title and description, and saves the people to a list. Also shows how many searches the AI Employee has made.
// "Add from search results" and "Import from file" bring people in without a search.

import { useCallback, useEffect, useState } from "react";
import { BASES, type Basis } from "@/lib/outreach/model";
import { BASIS_LABEL, hint, lab, post, row, type Act, type Snap } from "./api";

interface Stats { today: number; week: number; total: number; people: number; goals: number; history: { id: string; at: number; kind: "google" | "goal" | "sentence"; q: string; page: number; found: number; added: number; filtered: number; readBy: number; engine: string; goal?: string }[] }
interface GoalOut { listId: string; listName: string; pages: number; found: number; added: number; duplicates: number; filtered: number; readBy: number; q: string; stopped: "target" | "no-more" | "limit" | "skipped"; why: string }

const KIND = { google: "Google search", goal: "Goal", sentence: "Plain words" } as const;
const STOP: Record<GoalOut["stopped"], string> = { target: "Reached the number you asked for.", "no-more": "Google had no more results for this search.", limit: "Stopped at the page limit for one run (or today's Google searches). Run it again for more.", skipped: "" };

export function LiSearch({ snap, act, goLists }: { snap: Snap; act: Act; goLists: (listId: string) => void }) {
  const [tab, setTab] = useState<"filters" | "results" | "file">("filters");
  const [goal, setGoal] = useState("");
  const [keyword, setKeyword] = useState("");
  const [location, setLocation] = useState("");
  const [company, setCompany] = useState("");
  const [target, setTarget] = useState(50);
  const [listId, setListId] = useState("");
  const [useAi, setUseAi] = useState(true);
  const [running, setRunning] = useState(false);
  const [out, setOut] = useState<GoalOut | null>(null);
  const [err, setErr] = useState("");
  const [stats, setStats] = useState<Stats | null>(null);
  const [url, setUrl] = useState("");
  const [fileLinks, setFileLinks] = useState<string[]>([]);
  const [basis, setBasis] = useState<Basis>("legitimate-interest");
  const [msg, setMsg] = useState("");

  const loadStats = useCallback(async () => { const r = await post({ action: "liSearchStats" }); if (r.ok) setStats(r.data as unknown as Stats); }, []);
  useEffect(() => { void loadStats(); }, [loadStats]);

  const composed = [keyword.trim() && `${keyword.trim()}`, location.trim() && `in ${location.trim()}`, company.trim() && `at ${company.trim()}`].filter(Boolean).join(" ");
  const text = tab === "filters" && !goal.trim() && composed ? `Find ${target} ${composed}` : goal.trim();

  async function run(goalText: string) {
    setRunning(true); setErr(""); setOut(null);
    const r = await act({ action: "runGoal", goal: goalText, target, listId, listName: "", useAi });
    setRunning(false);
    if (!r.ok) { setErr(r.error); return; }
    setOut(r.data as unknown as GoalOut);
    void loadStats();
  }

  return (
    <div>
      <div style={{ ...row, justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <h2 style={{ margin: "0 0 2px", fontSize: "1.4rem" }}>LinkedIn Search</h2>
          <p style={{ ...hint, marginTop: 0 }}>Easily gather LinkedIn prospects with the data in their public profile. The AI Employee searches Google for them and reads each result&apos;s title and description.</p>
        </div>
      </div>

      <div style={{ ...row, marginBottom: 12, alignItems: "stretch" }}>
        {([["Searches today", stats?.today], ["Last 7 days", stats?.week], ["All time", stats?.total], ["People saved", stats?.people], ["Goals given", stats?.goals]] as const).map(([label, n]) => (
          <div key={label} className="card" style={{ flex: 1, minWidth: 120, padding: 12 }}><div style={{ fontSize: "1.5rem", fontWeight: 800 }}>{n ?? "–"}</div><div style={hint}>{label}</div></div>
        ))}
      </div>
      <p style={{ ...hint, marginTop: -4 }}>The searches above are the AI Employee&apos;s: the LM Studio search agent (set up under Admin, AI Agents). Each page of Google results it reads counts as one.</p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 0, border: "1px solid var(--border)", borderRadius: 12, overflow: "hidden", marginBottom: 14 }}>
        {([["filters", "Apply filters", "Find leads by job, company and location"], ["results", "Add from search results", "Paste a link to LinkedIn search results"], ["file", "Import from file", "Upload LinkedIn profile links in bulk"]] as const).map(([k, title, sub]) => (
          <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k} style={{ textAlign: "left", border: 0, borderRight: "1px solid var(--border)", background: tab === k ? "rgba(124,58,237,.10)" : "none", padding: "14px 16px", cursor: "pointer", color: "inherit", borderBottom: tab === k ? "3px solid var(--accent)" : "3px solid transparent" }}>
            <div style={{ fontWeight: 700, color: tab === k ? "var(--accent)" : undefined }}>{title}</div><div style={hint}>{sub}</div>
          </button>
        ))}
      </div>

      {tab === "filters" ? (
        <div className="card" style={{ padding: 16, background: "linear-gradient(135deg, rgba(124,58,237,.07), rgba(236,72,153,.05))" }}>
          {snap.icps.length ? (
            <label style={{ display: "block", marginBottom: 12 }}>
              <span style={lab}>Start from an ideal customer profile</span>
              <select className="input" aria-label="Start from an ideal customer profile" value="" onChange={(e) => { const i = snap.icps.find((x) => x.id === e.target.value); if (!i) return; const who = [...i.persona.titles, ...i.persona.levels].slice(0, 3).join(" or ") || "people"; const where = i.persona.locations.length ? ` in ${i.persona.locations.slice(0, 2).join(" or ")}` : ""; const ind = i.persona.industryText || i.persona.industries[0]; const field = ind ? ` in the ${ind} industry` : ""; setGoal(`Find ${target} ${who}${field}${where}`); }} style={{ minWidth: 260 }}>
                <option value="">Choose a profile to write the goal from…</option>
                {snap.icps.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
            </label>
          ) : null}
          <label style={{ display: "block", marginBottom: 12 }}>
            <span style={lab}>Goal for the AI Employee</span>
            <textarea className="input" rows={2} aria-label="Goal for the AI Employee" placeholder="Find 50 freelance online digital marketers in India who share an email address and a +91 phone number" value={goal} onChange={(e) => setGoal(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} />
            <span style={hint}>Say who you want and how many. The AI Employee writes the Google search, reads the results and saves the people. Or leave this empty and use the filters below.</span>
          </label>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "10px 12px" }}>
            <label style={{ gridColumn: "1 / -1" }}><span style={lab}>Search by job title or keyword</span><input className="input" aria-label="Job title or keyword" placeholder="Example: CEO, marketing director fintech" value={keyword} onChange={(e) => setKeyword(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} /></label>
            <div title="Your own connections are in My network. Google results do not show how you are connected to someone.">
              <span style={lab}>Connections</span>
              <div style={{ display: "flex" }}>{["1st", "2nd", "3rd+"].map((c) => <button key={c} className="btn btn-secondary" disabled style={{ borderRadius: 0 }}>{c}</button>)}</div>
            </div>
            <label><span style={lab}>Location</span><input className="input" aria-label="Location" placeholder="Choose prospect's location" value={location} onChange={(e) => setLocation(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} /></label>
            <label><span style={lab}>Company</span><input className="input" aria-label="Company" placeholder="Enter company name" value={company} onChange={(e) => setCompany(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} /></label>
            <label style={{ gridColumn: "span 2" }}>
              <span style={lab}>Save to list</span>
              <select className="input" aria-label="Save to list" value={listId} onChange={(e) => setListId(e.target.value)} style={{ width: "100%" }}>
                <option value="">A new list for this search</option>
                {snap.lists.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.count})</option>)}
              </select>
            </label>
            <label><span style={lab}>Number of prospects</span>
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <button className="btn btn-secondary" aria-label="Fewer" onClick={() => setTarget(Math.max(5, target - 10))}>−</button>
                <input className="input" type="number" min={5} max={100} aria-label="Number of prospects" value={target} onChange={(e) => setTarget(Math.min(100, Math.max(5, Number(e.target.value) || 5)))} style={{ width: 80, textAlign: "center" }} />
                <button className="btn btn-secondary" aria-label="More" onClick={() => setTarget(Math.min(100, target + 10))}>+</button>
              </span>
            </label>
          </div>
          <div style={{ ...row, justifyContent: "space-between", marginTop: 12 }}>
            <span style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: "0.8rem" }}>
              <label title="People already saved in any list are never added again"><input type="checkbox" checked disabled readOnly /> Skip profiles you already saved</label>
              <label title="An email or phone number is saved only when the Google result's own text shows one"><input type="checkbox" checked disabled readOnly /> Save without email</label>
              <label><input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} /> Let AI Employee write the search</label>
            </span>
            <button className="btn btn-primary" disabled={running || !text} onClick={() => run(text)}>{running ? "AI Employee is searching…" : "Search"}</button>
          </div>
          {running ? <p role="status" style={{ ...hint, color: "var(--text-primary)" }}>The AI Employee is searching Google page by page and reading each result. A run of 50 can take a few minutes: keep this page open.</p> : null}
          {err ? <p role="alert" style={{ ...hint, color: "#EF4444" }}>{err}</p> : null}
          {out ? (
            <div role="status" className="card" style={{ marginTop: 12 }}>
              {out.stopped === "skipped" ? <p style={{ ...hint, color: "var(--text-primary)", margin: 0 }}>{out.why}</p> : (
                <>
                  <strong>{out.added} new {out.added === 1 ? "person" : "people"} saved to “{out.listName}”</strong>
                  <p style={hint}>{out.pages} Google page{out.pages === 1 ? "" : "s"} searched · {out.found} LinkedIn result{out.found === 1 ? "" : "s"} read{out.readBy ? " by the AI Employee" : ""}{out.duplicates ? ` · ${out.duplicates} already saved` : ""}{out.filtered ? ` · ${out.filtered} left out (place not shown)` : ""}. {STOP[out.stopped]}</p>
                  <p style={hint}>Search used: <code>{out.q}</code></p>
                  <button className="btn btn-secondary" onClick={() => goLists(out.listId)}>Open the list</button>
                </>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === "results" ? (
        <div className="card" style={{ padding: 16 }}>
          <label><span style={lab}>LinkedIn search results link</span><input className="input" aria-label="LinkedIn search results link" placeholder="https://www.linkedin.com/search/results/people/?keywords=…" value={url} onChange={(e) => setUrl(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} /></label>
          <p style={hint}>LinkedIn shows search results only to a signed-in person, so Cluvex can&apos;t fetch them from a link. Open the search in your own browser; the Cluvex extension then saves what you are looking at. In the extension&apos;s panel on the results page, press <b>Capture page</b> (or <b>Capture &amp; next</b>) for each page you want.</p>
          <button className="btn btn-primary" disabled={!/^https:\/\/www\.linkedin\.com\/search\/results\/people\//.test(url.trim())} onClick={() => window.open(url.trim(), "_blank", "noopener,noreferrer")}>Open in LinkedIn</button>
          {url.trim() && !/^https:\/\/www\.linkedin\.com\/search\/results\/people\//.test(url.trim()) ? <p style={{ ...hint, color: "#EAB308" }}>That isn&apos;t a LinkedIn people-search link (linkedin.com/search/results/people/…).</p> : null}
        </div>
      ) : null}

      {tab === "file" ? (
        <div className="card" style={{ padding: 16 }}>
          <label><span style={lab}>A file with LinkedIn profile links</span>
            <input type="file" accept=".csv,.txt,text/csv,text/plain" aria-label="Choose a file of profile links" onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const links = [...new Set(((await f.text()).match(/https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[^\s,;"'<>)]+/gi) ?? []))];
              setFileLinks(links.slice(0, 20000));
              setMsg(links.length ? "" : "No LinkedIn profile links (linkedin.com/in/…) were found in that file.");
            }} />
          </label>
          <p style={hint}>{fileLinks.length ? `${fileLinks.length} profile link${fileLinks.length === 1 ? "" : "s"} found.` : "A CSV or text file with one profile link per row, or links anywhere in it."} Nothing is fetched from LinkedIn: the links are saved as they are.</p>
          <div style={row}>
            <select className="input" aria-label="Save to list" value={listId} onChange={(e) => setListId(e.target.value)}><option value="">Choose a list…</option>{snap.lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
            <select className="input" aria-label="Why you may contact them" value={basis} onChange={(e) => setBasis(e.target.value as Basis)}>{BASES.filter((b) => b !== "unknown").map((b) => <option key={b} value={b}>{BASIS_LABEL[b]}</option>)}</select>
            <button className="btn btn-primary" disabled={!fileLinks.length || !listId} onClick={async () => { const r = await act({ action: "import", listId, basis, links: fileLinks.join("\n") }); setMsg(r.ok ? `Added ${r.data.added}, skipped ${r.data.duplicates} duplicates, ${r.data.rejected} rejected.` : r.error); if (r.ok) setFileLinks([]); }}>Import</button>
          </div>
          {msg ? <p role="status" style={{ ...hint, color: "var(--text-primary)" }}>{msg}</p> : null}
        </div>
      ) : null}

      <h3 style={{ margin: "20px 0 6px", fontSize: "1rem" }}>What the AI Employee searched</h3>
      <div className="card" style={{ padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.82rem" }}>
          <thead><tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)" }}>{["When", "Type", "Goal / search used", "Page", "Found", "Saved", "Read by AI"].map((h, i) => <th key={h} style={{ padding: i ? "10px 8px" : "10px 12px", fontSize: "0.72rem", letterSpacing: ".05em", color: "var(--text-muted)", whiteSpace: "nowrap" }}>{h.toUpperCase()}</th>)}</tr></thead>
          <tbody>
            {stats?.history.map((h) => (
              <tr key={h.id} style={{ borderBottom: "1px solid var(--border)", verticalAlign: "top" }}>
                <td style={{ padding: "8px 12px", whiteSpace: "nowrap", color: "var(--text-muted)" }}>{new Date(h.at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
                <td>{KIND[h.kind]}</td>
                <td style={{ maxWidth: 420, overflowWrap: "anywhere" }}>{h.goal ? <div style={{ fontWeight: 600 }}>{h.goal}</div> : null}<code style={{ fontSize: "0.76rem" }}>{h.q}</code></td>
                <td>{h.kind === "sentence" ? "–" : h.page + 1}</td>
                <td>{h.kind === "sentence" ? "–" : h.found}</td>
                <td>{h.kind === "sentence" ? "–" : h.added}</td>
                <td>{h.kind === "sentence" ? "filters" : h.readBy ? `${h.readBy}` : "rules"}</td>
              </tr>
            ))}
            {stats && !stats.history.length ? <tr><td colSpan={7} style={{ padding: 20, textAlign: "center", color: "var(--text-muted)" }}>No searches yet. Give the AI Employee a goal above.</td></tr> : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
