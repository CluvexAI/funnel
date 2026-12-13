"use client";

import { SchedulesPanel } from "./schedules";
import { Reports } from "./reports";
import { AddMailboxDialog } from "./add-mailbox-dialog";
import { Fragment, useEffect, useMemo, useState } from "react";
import { DEFAULT_RULES, type CampaignStatus } from "@/lib/outreach/model";
import { toCsv } from "@/lib/outreach/csv";
import { hint, row, type Act, type Snap } from "./api";
import { CampaignWizard, type Draft } from "./campaign-wizard";
import { LiAccountDialog } from "./li-account-dialog";
import { confirmDialog } from "@/components/ui/dialogs";

type Camp = Snap["campaigns"][number];
const COLS = [["sent", "Sent emails"], ["opens", "Email opens"], ["clicks", "Link clicks"], ["replies", "Email replies"], ["linkedin", "LinkedIn to-dos done"], ["connected", "Connections"]] as const;
type Col = (typeof COLS)[number][0];
const COLS_KEY = "outreach.campaign-columns";
const STATUS: Record<CampaignStatus, { label: string; dot: string }> = { draft: { label: "Draft", dot: "#94A3B8" }, running: { label: "Running", dot: "#65A30D" }, paused: { label: "Paused", dot: "#EAB308" }, done: { label: "Done", dot: "#3B82F6" } };
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "0%");
const stamp = () => new Date().toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
const menuBtn: React.CSSProperties = { display: "block", width: "100%", textAlign: "left" };

function Icon({ d }: { d: string }) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
}

export function Campaigns({ snap, act, goMailboxes }: { snap: Snap; act: Act; goMailboxes: () => void }) {
  const [mounted, setMounted] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [showSchedules, setShowSchedules] = useState(false);
  const [showReports, setShowReports] = useState(false);
  const [mailDialog, setMailDialog] = useState(false);
  const [mailMsg, setMailMsg] = useState("");
  const [msg, setMsg] = useState("");
  const [folder, setFolder] = useState("all");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"" | CampaignStatus>("");
  const [showFilters, setShowFilters] = useState(false);
  const [showCols, setShowCols] = useState(false);
  const [cols, setCols] = useState<Col[]>(["sent", "opens", "clicks", "replies"]);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState("");
  const [open, setOpen] = useState("");
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const [liDialog, setLiDialog] = useState(false);

  useEffect(() => {
    setMounted(true);
    try { const v = JSON.parse(localStorage.getItem(COLS_KEY) ?? "null"); if (Array.isArray(v)) setCols(v.filter((c): c is Col => COLS.some(([k]) => k === c))); } catch { /* default columns */ }
  }, []);
  const saveCols = (next: Col[]) => { setCols(next); try { localStorage.setItem(COLS_KEY, JSON.stringify(next)); } catch { /* not remembered */ } };

  const listNames = (c: Camp) => c.listIds.map((id) => snap.lists.find((l) => l.id === id)?.name).filter(Boolean).join(", ") || "none";
  const shown = useMemo(() => snap.campaigns.filter((c) => (folder === "all" || c.folderId === folder) && (!status || c.status === status) && (!q.trim() || c.name.toLowerCase().includes(q.trim().toLowerCase()))), [snap.campaigns, folder, status, q]);
  const picked = [...sel].filter((id) => snap.campaigns.some((c) => c.id === id));

  if (draft) return <CampaignWizard snap={snap} act={act} initial={draft} onClose={(note) => { setDraft(null); setMsg(note ?? ""); }} />;
  if (!mounted) return null;

  const run = async (body: Record<string, unknown>, ok: string) => { const r = await act(body); setMsg(r.ok ? ok : r.error); return r; };
  const exportStats = () => {
    const rows = [["Campaign", "Status", "Folder", "Lists", "In sequence", "Emails sent", "Opens", "Clicks", "Replies", "Reply rate", "Bounced", "Unsubscribed", "LinkedIn to-dos done", "LinkedIn to-dos open", "Connections", "Hot", "Warm", "Cold"],
      ...snap.campaigns.map((c) => [c.name, c.status, snap.folders.find((f) => f.id === c.folderId)?.name ?? "", listNames(c), c.stats.enrolled, c.stats.sent, c.rules.trackOpens ? c.stats.opens : "", c.rules.trackClicks ? c.stats.clicks : "", c.stats.replies, pct(c.stats.replies, c.stats.enrolled), c.stats.bounces, c.stats.unsubscribes, c.stats.liDone, c.stats.tasksOpen, c.stats.connected, c.stats.hot, c.stats.warm, c.stats.cold].map(String))];
    const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = "campaign-statistics.csv"; a.click();
    URL.revokeObjectURL(url);
  };
  const edit = (c: Camp) => setDraft({ id: c.id, name: c.name, steps: c.steps, listIds: c.listIds, senderIds: c.senderIds, liAccountIds: c.liAccountIds, icpId: c.icpId, scheduleId: c.scheduleId, folderId: c.folderId, rules: c.rules });
  const cell = (c: Camp, k: Col) => {
    const s = c.stats;
    if (k === "sent") return <strong style={{ fontSize: "1.2rem", color: "#84CC16" }}>{s.sent}</strong>;
    if (k === "opens") return c.rules.trackOpens && s.sent ? <span>{s.opens} <span style={hint}>{pct(s.opens, s.sent)}</span></span> : <span style={{ color: "var(--text-muted)" }}>—</span>;
    if (k === "clicks") return c.rules.trackClicks && s.sent ? <span>{s.clicks} <span style={hint}>{pct(s.clicks, s.sent)}</span></span> : <span style={{ color: "var(--text-muted)" }}>—</span>;
    if (k === "replies") return <span><strong style={{ fontSize: "1.2rem", color: "#EAB308" }}>{s.replies}</strong> <span style={hint}>{pct(s.replies, s.enrolled)}</span></span>;
    if (k === "linkedin") return <span>{s.liDone}{s.tasksOpen ? <span style={hint}> ({s.tasksOpen} open)</span> : null}</span>;
    return <span>{s.connected}</span>;
  };
  const btn: React.CSSProperties = { display: "inline-flex", alignItems: "center", gap: 6 };
  const visible = COLS.filter(([k]) => cols.includes(k));

  if (showReports) return <Reports snap={snap} onBack={() => setShowReports(false)} />;

  return (
    <div>
      <div style={{ ...row, marginBottom: 12, justifyContent: "space-between" }}>
        <div style={row}>
          <button className="btn btn-primary" style={btn} onClick={() => { setDraft({ name: `Draft (${stamp()})`, steps: [], listIds: [], senderIds: [], liAccountIds: [], rules: { ...DEFAULT_RULES } }); setMsg(""); }}><Icon d="M12 5v14M5 12h14" /> Create campaign</button>
          <button className="btn btn-secondary" style={btn} onClick={() => setShowReports(true)}><Icon d="M4 20V10M10 20V4M16 20v-8M22 20H2" /> Reports</button>
          <button className="btn btn-secondary" style={btn} aria-expanded={showSchedules} onClick={() => setShowSchedules(!showSchedules)}><Icon d="M12 8v4l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0" /> Schedules{snap.schedules.length ? ` (${snap.schedules.length})` : ""}</button>
          <button className="btn btn-secondary" style={btn} onClick={exportStats} disabled={!snap.campaigns.length}><Icon d="M12 3v12m0 0-4-4m4 4 4-4M4 21h16" /> Export statistics</button>
          <button className="btn btn-secondary" style={btn} onClick={() => setMailDialog(true)}><Icon d="M4 6h16v12H4zM4 7l8 6 8-6" /> Add email account</button>
          <button className="btn btn-secondary" style={btn} onClick={() => setLiDialog(true)}><Icon d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M19 8v6M22 11h-6" /> Add LinkedIn account</button>
        </div>
        <div style={{ ...row, position: "relative" }}>
          <input className="input" aria-label="Search for campaign" placeholder="Search for campaign" value={q} onChange={(e) => setQ(e.target.value)} style={{ minWidth: 240 }} />
          <button className="btn btn-secondary" style={btn} aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}><Icon d="M3 5h18M6 12h12M10 19h4" /> Filters{status ? " (1)" : ""}</button>
          {showFilters ? (
            <div role="dialog" aria-label="Filters" className="card" style={{ position: "absolute", right: 0, top: "calc(100% + 6px)", zIndex: 20, minWidth: 200 }}>
              <div style={{ fontSize: "0.78rem", fontWeight: 700, marginBottom: 4 }}>Status</div>
              {(["", "draft", "running", "paused", "done"] as const).map((s) => <label key={s || "all"} style={{ display: "block", fontSize: "0.84rem" }}><input type="radio" name="status" checked={status === s} onChange={() => setStatus(s)} /> {s ? STATUS[s].label : "All"}</label>)}
            </div>
          ) : null}
        </div>
      </div>
      {mailMsg ? <p role="status" style={{ ...hint, color: "var(--text-primary)" }}>{mailMsg} <button className="btn btn-ghost" style={{ padding: 0, color: "var(--accent)" }} onClick={goMailboxes}>Manage mailboxes</button></p> : null}
      {mailDialog ? <AddMailboxDialog act={act} onClose={(added) => { setMailDialog(false); if (added) setMailMsg(`${added} is connected and its login works.`); }} /> : null}
      {showSchedules ? <SchedulesPanel snap={snap} act={act} onClose={() => setShowSchedules(false)} /> : null}
      {msg ? <p role="status" style={{ ...hint, color: "var(--text-primary)" }}>{msg}</p> : null}

      <div style={{ display: "grid", gridTemplateColumns: "minmax(200px, 240px) 1fr", gap: 14, alignItems: "start" }}>
        <aside className="card" style={{ padding: 0 }}>
          <div style={{ ...row, justifyContent: "space-between", padding: "10px 12px", borderBottom: "1px solid var(--border)" }}>
            <strong style={{ fontSize: "0.9rem" }}>Folders</strong>
            <button className="btn btn-ghost" aria-label="Create folder" onClick={() => setNewFolder(newFolder === null ? "" : null)}><Icon d="M3 7h6l2 2h10v10H3zM12 12v5M9.5 14.5h5" /></button>
          </div>
          {newFolder !== null ? (
            <div style={{ ...row, padding: 10 }}>
              <input className="input" autoFocus aria-label="Folder name" placeholder="Folder name" value={newFolder} onChange={(e) => setNewFolder(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
              <button className="btn btn-secondary" disabled={!newFolder.trim()} onClick={async () => { const r = await run({ action: "createFolder", name: newFolder }, "Folder created."); if (r.ok) { setNewFolder(null); if (typeof r.data.id === "string") setFolder(r.data.id); } }}>Add</button>
            </div>
          ) : null}
          <div style={{ padding: 8 }}>
            {([["all", "All campaigns", snap.campaigns.length], ...snap.folders.map((f) => [f.id, f.name, snap.campaigns.filter((c) => c.folderId === f.id).length] as const)] as readonly (readonly [string, string, number])[]).map(([id, name, n]) => (
              <div key={id} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <button onClick={() => setFolder(id)} aria-current={folder === id} style={{ flex: 1, display: "flex", justifyContent: "space-between", border: 0, borderRadius: 8, padding: "9px 10px", cursor: "pointer", background: folder === id ? "var(--bg-hover, rgba(127,127,127,.14))" : "none", fontWeight: 600, fontSize: "0.86rem", color: "inherit" }}><span>{name}</span><span>{n}</span></button>
                {id !== "all" ? <button className="btn btn-ghost" aria-label={`Delete folder ${name}`} title="Delete folder (its campaigns are kept)" onClick={async () => { if ((await confirmDialog(`Delete the folder "${name}"? Its campaigns stay in All campaigns.`))) { await run({ action: "deleteFolder", id }, "Folder deleted."); setFolder("all"); } }}>×</button> : null}
              </div>
            ))}
          </div>
          {!snap.folders.length ? (
            <div style={{ textAlign: "center", padding: "14px 14px 20px", borderTop: "1px solid var(--border)" }}>
              <div style={{ margin: "6px auto 10px", color: "var(--text-muted)" }}><svg width="56" height="48" viewBox="0 0 56 48" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M6 12h16l4 5h24v25H6z" /><path d="M28 24v12M22 30h12" /></svg></div>
              <strong style={{ fontSize: "0.9rem" }}>Create new folder</strong>
              <p style={hint}>Organize your campaigns into folders for easier access.</p>
              <button className="btn btn-secondary" onClick={() => setNewFolder("")}>Create folder</button>
            </div>
          ) : null}
        </aside>

        <section className="card" style={{ padding: 0, overflow: "visible" }}>
          {picked.length ? (
            <div style={{ ...row, padding: "8px 12px", borderBottom: "1px solid var(--border)" }}>
              <strong style={{ fontSize: "0.84rem" }}>{picked.length} selected</strong>
              <button className="btn btn-secondary" onClick={async () => { for (const id of picked) await act({ action: "pause", id }); setMsg("Paused the running ones."); setSel(new Set()); }}>Pause</button>
              <button className="btn btn-secondary" onClick={async () => { for (const id of picked) await act({ action: "resume", id }); setMsg("Resumed the paused ones."); setSel(new Set()); }}>Resume</button>
              <button className="btn btn-ghost" style={{ color: "#EF4444" }} onClick={async () => { if (!(await confirmDialog(`Delete ${picked.length} campaign(s) and their results? Running ones are skipped.`))) return; for (const id of picked) await act({ action: "deleteCampaign", id }); setMsg("Deleted."); setSel(new Set()); }}>Delete</button>
            </div>
          ) : null}
          <div style={{ overflowX: "auto", minHeight: 150 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)", fontSize: "0.7rem", letterSpacing: ".04em", textTransform: "uppercase" }}>
                  <th style={{ padding: 12, width: 28 }}><input type="checkbox" aria-label="Select all campaigns" checked={shown.length > 0 && shown.every((c) => sel.has(c.id))} onChange={(e) => setSel(e.target.checked ? new Set(shown.map((c) => c.id)) : new Set())} /></th>
                  <th>Campaign</th><th>Status</th>
                  {visible.map(([k, label]) => <th key={k}>{label}</th>)}
                  <th style={{ position: "relative", width: 36 }}>
                    <button className="btn btn-ghost" aria-label="Choose columns" aria-expanded={showCols} onClick={() => setShowCols(!showCols)}><Icon d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M14 4v4M8 10v4M16 16v4" /></button>
                    {showCols ? (
                      <div role="dialog" aria-label="Columns" className="card" style={{ position: "absolute", right: 0, top: "100%", zIndex: 20, minWidth: 210, textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>
                        {COLS.map(([k, label]) => <label key={k} style={{ display: "block", fontSize: "0.84rem" }}><input type="checkbox" checked={cols.includes(k)} onChange={(e) => saveCols(e.target.checked ? [...cols, k] : cols.filter((x) => x !== k))} /> {label}</label>)}
                      </div>
                    ) : null}
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((c) => {
                  const st = STATUS[c.status];
                  const canEdit = c.status !== "running";
                  return (
                    <Fragment key={c.id}>
                      <tr style={{ borderBottom: "1px solid var(--border)" }}>
                        <td style={{ padding: 12 }}><input type="checkbox" aria-label={`Select ${c.name}`} checked={sel.has(c.id)} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })} /></td>
                        <td>
                          <button onClick={() => (canEdit ? edit(c) : setOpen(open === c.id ? "" : c.id))} style={{ border: 0, background: "none", padding: 0, cursor: "pointer", color: "var(--accent)", fontWeight: 600, textAlign: "left" }}>{c.name}</button>
                          <div style={hint}>List: {listNames(c)}{c.folderId ? ` · ${snap.folders.find((f) => f.id === c.folderId)?.name ?? ""}` : ""}</div>
                          {c.status === "draft" && c.problems.length ? <div style={{ ...hint, color: "#EAB308" }}>To launch: {c.problems[0]}</div> : null}
                        </td>
                        <td><span style={{ display: "inline-flex", alignItems: "center", gap: 6, border: "1px solid var(--border)", borderRadius: 14, padding: "2px 10px", fontSize: "0.76rem", fontWeight: 600 }}><span aria-hidden style={{ width: 8, height: 8, borderRadius: 8, background: st.dot }} />{st.label}</span></td>
                        {visible.map(([k]) => <td key={k}>{cell(c, k)}</td>)}
                        <td style={{ position: "relative", textAlign: "right", paddingRight: 8 }}>
                          <button className="btn btn-ghost" aria-label={`Actions for ${c.name}`} aria-expanded={menu === c.id} onClick={() => setMenu(menu === c.id ? "" : c.id)}>⋮</button>
                          {menu === c.id ? (
                            <div role="menu" className="card" style={{ position: "absolute", right: 8, top: "100%", zIndex: 25, minWidth: 190, textAlign: "left", padding: 6 }}>
                              {canEdit ? <button role="menuitem" className="btn btn-ghost" style={menuBtn} onClick={() => { setMenu(""); edit(c); }}>Edit</button> : <button role="menuitem" className="btn btn-ghost" style={menuBtn} onClick={() => { setMenu(""); setOpen(c.id); }}>View statistics</button>}
                              {c.status === "draft" ? <button role="menuitem" className="btn btn-ghost" style={menuBtn} disabled={c.problems.length > 0} title={c.problems[0]} onClick={async () => { setMenu(""); const r = await act({ action: "launch", id: c.id }); setMsg(r.ok ? `Launched: ${r.data.enrolled} prospects entered.` : r.error); }}>Launch</button> : null}
                              {c.status === "running" ? <button role="menuitem" className="btn btn-ghost" style={menuBtn} onClick={() => { setMenu(""); void run({ action: "pause", id: c.id }, "Paused."); }}>Pause</button> : null}
                              {c.status === "paused" ? <button role="menuitem" className="btn btn-ghost" style={menuBtn} onClick={() => { setMenu(""); void run({ action: "resume", id: c.id }, "Resumed."); }}>Resume</button> : null}
                              <button role="menuitem" className="btn btn-ghost" style={menuBtn} onClick={() => { setMenu(""); void run({ action: "duplicateCampaign", id: c.id }, "Duplicated as a new draft."); }}>Duplicate</button>
                              <div style={{ padding: "4px 8px" }}><select className="input" aria-label={`Move ${c.name} to folder`} value={c.folderId ?? ""} onChange={(e) => { setMenu(""); void run({ action: "moveCampaign", id: c.id, folderId: e.target.value }, "Moved."); }} style={{ width: "100%" }}><option value="">No folder</option>{snap.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></div>
                              {canEdit ? <button role="menuitem" className="btn btn-ghost" style={{ ...menuBtn, color: "#EF4444" }} onClick={async () => { setMenu(""); if ((await confirmDialog(`Delete ${c.name} and its results?`))) void run({ action: "deleteCampaign", id: c.id }, "Deleted."); }}>Delete</button> : null}
                            </div>
                          ) : null}
                        </td>
                      </tr>
                      {open === c.id ? (
                        <tr style={{ borderBottom: "1px solid var(--border)" }}>
                          <td />
                          <td colSpan={3 + visible.length} style={{ padding: "6px 0 14px" }}>
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 8, fontSize: "0.82rem" }}>
                              {[["In sequence", c.stats.enrolled], ["Emails sent", c.stats.sent], ["Replies", `${c.stats.replies} (${pct(c.stats.replies, c.stats.enrolled)})`], ["Bounced", c.stats.bounces], ["Unsubscribed", c.stats.unsubscribes], ["LinkedIn to-dos open", c.stats.tasksOpen], ["LinkedIn to-dos done", c.stats.liDone], ["Connections", c.stats.connected], ["Hot / warm / cold", `${c.stats.hot} / ${c.stats.warm} / ${c.stats.cold}`], ["Skipped", c.stats.skipped]].map(([k, v]) => <div key={String(k)}><div style={{ color: "var(--text-muted)" }}>{k}</div><strong>{v}</strong></div>)}
                            </div>
                            {c.steps.some((s) => s.variantB) ? <p style={hint}>A/B: version A sent {c.stats.variants.A}, version B sent {c.stats.variants.B}.</p> : null}
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
                {!shown.length ? <tr><td colSpan={4 + visible.length} style={{ padding: 24, color: "var(--text-muted)", textAlign: "center" }}>{snap.campaigns.length ? "No campaign matches." : "No campaigns yet. Press Create campaign to build your first sequence."}</td></tr> : null}
              </tbody>
            </table>
          </div>
        </section>
      </div>
      <p style={hint}>Campaigns run on the platform's schedule. <button className="btn btn-ghost" onClick={async () => { const r = await act({ action: "runNow" }); setMsg(r.ok ? `Ran a pass: ${(r.data.report as { sent: number })?.sent ?? 0} sent, ${(r.data.report as { tasks: number })?.tasks ?? 0} LinkedIn to-dos created.` : r.error); }}>Run a pass now</button></p>
      {liDialog ? <LiAccountDialog act={act} onClose={() => setLiDialog(false)} /> : null}
    </div>
  );
}
