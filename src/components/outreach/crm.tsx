"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { DEAL_STAGES, LOSS_REASONS, STAGE_LABEL, type DealStage } from "@/lib/outreach/model";
import { periodRange, periodStats, type PeriodKind } from "@/lib/outreach/crm-stats";
import { toCsv } from "@/lib/outreach/csv";
import { hint, lab, row, type Act, type Snap } from "./api";
import { confirmDialog } from "@/components/ui/dialogs";

type Deal = Snap["deals"][number];
export type CrmView = "deals" | "import" | "tasks" | "stats" | "team";
export const CRM_ITEMS: [CrmView, string, string][] = [
  ["deals", "Deals", "M12 2v20M17 6.5C17 4.6 14.8 3.5 12 3.5S7 4.6 7 6.5 9.2 9.5 12 10s5 1.4 5 3.5-2.2 3-5 3-5-1.1-5-3"],
  ["import", "Import deals", "M12 3v12m0 0-4-4m4 4 4-4M4 21h16"],
  ["tasks", "Tasks", "M9 11l3 3 8-8M4 5h6M4 12h2M4 19h16"],
  ["stats", "Statistics", "M5 21V11M12 21V4M19 21v-7"],
  ["team", "My Team", "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M19 8v6M22 11h-6"],
];
const money = (n: number) => new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n);
const when = (t: number) => new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
const local = (t: number) => { const d = new Date(t); const p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
const STAGE_COLOR: Record<DealStage, string> = { new: "#FB7185", contacted: "#FB923C", replied: "#FACC15", meeting: "#4ADE80", proposal: "#22D3EE", won: "#16A34A", lost: "#94A3B8" };
const dialog: React.CSSProperties = { position: "fixed", inset: 0, zIndex: 90, background: "rgba(15,23,42,.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 };
const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

function Icon({ d }: { d: string }) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
}

/** The stage bar: seven chevrons, filled up to the current stage. */
function Pipeline({ stage, onChange }: { stage: DealStage; onChange: (s: DealStage) => void }) {
  const at = DEAL_STAGES.indexOf(stage);
  return (
    <div>
      <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>Pipeline</div>
      <div style={{ fontWeight: 700, margin: "2px 0 6px" }}>{STAGE_LABEL[stage]}</div>
      <div role="group" aria-label="Pipeline stage" style={{ display: "flex", gap: 2 }}>
        {DEAL_STAGES.map((s, i) => (
          <button key={s} title={STAGE_LABEL[s]} aria-label={`Move to ${STAGE_LABEL[s]}`} aria-pressed={i === at} onClick={() => onChange(s)}
            style={{ flex: 1, height: 22, border: 0, cursor: "pointer", background: i <= at ? STAGE_COLOR[stage] : "var(--border)", clipPath: "polygon(0 0, 85% 0, 100% 50%, 85% 100%, 0 100%, 12% 50%)" }} />
        ))}
      </div>
    </div>
  );
}

/** One deal, like the deal screen in Snov: details on the left, notes and scheduled tasks on the right. */
function DealDialog({ snap, act, deal, onClose }: { snap: Snap; act: Act; deal: Deal | null; onClose: (msg?: string) => void }) {
  const [id, setId] = useState(deal?.id ?? "");
  const cur = snap.deals.find((d) => d.id === id) ?? null;
  const [f, setF] = useState({
    title: deal?.title ?? "", stage: (deal?.stage ?? "new") as DealStage, value: String(deal?.value ?? 0), tags: (deal?.tags ?? []).join(", "), lossReason: deal?.lossReason ?? "", responsibleId: deal?.responsibleId ?? snap.team[0]?.id ?? "",
    contactName: deal?.contactName ?? deal?.prospect?.name ?? "", contactEmail: deal?.contactEmail ?? deal?.prospect?.email ?? "", contactLinkedin: deal?.contactLinkedin ?? deal?.prospect?.linkedin ?? "", listId: deal?.listId ?? "",
  });
  const [tab, setTab] = useState<"note" | "schedule">("note");
  const [note, setNote] = useState("");
  const [task, setTask] = useState({ title: "", due: local(Date.now() + 86_400_000) });
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", esc); return () => window.removeEventListener("keydown", esc); }, [onClose]);

  async function save() {
    setBusy(true); setMsg("");
    const r = await act({ action: "deal", id: id || undefined, deal: { title: f.title, stage: f.stage, value: f.value, tags: f.tags, lossReason: f.stage === "lost" ? f.lossReason : "", responsibleId: f.responsibleId, contactName: f.contactName, contactEmail: f.contactEmail, contactLinkedin: f.contactLinkedin, listId: f.listId } });
    setBusy(false);
    if (!r.ok) { setMsg(r.error); return null; }
    const made = (r.data.deal as { id: string }).id;
    setId(made); setMsg("Saved.");
    return made;
  }
  async function addNote() {
    const target = id || (await save());
    if (!target || !note.trim()) return;
    const r = await act({ action: "dealNote", id: target, text: note });
    if (r.ok) setNote(""); else setMsg(r.error);
  }
  async function addTask() {
    const target = id || (await save());
    if (!target || !task.title.trim()) return;
    const r = await act({ action: "crmTask", task: { title: task.title, dealId: target, dueAt: new Date(task.due).getTime(), responsibleId: f.responsibleId } });
    if (r.ok) setTask({ title: "", due: local(Date.now() + 86_400_000) }); else setMsg(r.error);
  }

  const tasks = snap.crmTasks.filter((t) => t.dealId === id);
  const feed = [...(cur?.activity ?? []).map((a) => ({ key: a.id, at: a.at, kind: a.kind, text: a.text }))].sort((a, b) => b.at - a.at);
  const label = (k: string) => ({ note: "Note", stage: "Stage", created: "Deal", task: "Task" }[k] ?? k);

  return (
    <div style={dialog} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label="Deal" style={{ position: "relative", background: "var(--bg-panel)", borderRadius: 14, width: "min(1040px, 100%)", height: "min(640px, 92vh)", display: "grid", gridTemplateColumns: "minmax(300px, 360px) 1fr", overflow: "hidden", boxShadow: "0 20px 50px rgba(0,0,0,.35)" }}>
        <button aria-label="Close" title="Close (Esc)" onClick={() => onClose()} style={{ position: "absolute", top: 10, right: 12, zIndex: 2, width: 32, height: 32, borderRadius: 32, border: "1px solid var(--border)", background: "var(--bg-panel)", color: "inherit", fontSize: "1rem", cursor: "pointer" }}>✕</button>
        <div style={{ padding: 18, overflowY: "auto", borderRight: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 12 }}>
          <input aria-label="Deal name" placeholder="Deal name" value={f.title} onChange={(e) => set({ title: e.target.value })} style={{ border: 0, background: "none", fontSize: "1.5rem", fontWeight: 700, color: "inherit", width: "100%" }} />
          <div style={{ fontSize: "0.82rem", display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <span aria-hidden>🏷</span> <span style={{ color: "var(--accent)" }}>Manage tags</span> for this deal
            <input className="input" aria-label="Tags" placeholder="tag one, tag two" value={f.tags} onChange={(e) => set({ tags: e.target.value })} style={{ width: "100%", boxSizing: "border-box" }} />
          </div>
          <Pipeline stage={f.stage} onChange={(s) => set({ stage: s })} />
          {f.stage === "lost" ? (() => {
            const preset = (LOSS_REASONS as readonly string[]).includes(f.lossReason) ? f.lossReason : f.lossReason ? "Other" : "";
            return (
              <div style={{ display: "grid", gap: 6 }}>
                <label style={{ fontSize: "0.8rem", fontWeight: 600 }}>Why was it lost?
                  <select className="input" aria-label="Loss reason" value={preset} onChange={(e) => set({ lossReason: e.target.value })} style={{ display: "block", width: "100%", marginTop: 4 }}><option value="">Choose a reason…</option>{LOSS_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}</select>
                </label>
                {preset === "Other" ? <input className="input" aria-label="Other loss reason" placeholder="Describe the reason" value={f.lossReason === "Other" ? "" : f.lossReason} onChange={(e) => set({ lossReason: e.target.value.trim() ? e.target.value : "Other" })} /> : null}
              </div>
            );
          })() : null}
          <div style={{ borderBottom: "1px solid var(--border)", fontWeight: 600, fontSize: "0.85rem", padding: "4px 0", color: "var(--accent)" }}>Details</div>
          <div className="card" style={{ padding: 0 }}>
            <label style={{ display: "flex", gap: 10, padding: "10px 12px", alignItems: "center", borderBottom: "1px solid var(--border)", fontSize: "0.85rem" }}>Responsible:
              <select className="input" value={f.responsibleId} onChange={(e) => set({ responsibleId: e.target.value })} style={{ flex: 1, border: 0, background: "none" }}><option value="">Unassigned</option>{snap.team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
            </label>
            <label style={{ display: "flex", gap: 10, padding: "10px 12px", alignItems: "center", fontSize: "0.85rem" }}>Value:
              <input className="input" type="number" min={0} aria-label="Value" value={f.value} onChange={(e) => set({ value: e.target.value })} style={{ flex: 1, border: 0, background: "none" }} />
            </label>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.78rem", color: "var(--text-muted)" }}><span style={{ flex: 1, borderTop: "1px solid var(--border)" }} />Main prospect<span style={{ flex: 1, borderTop: "1px solid var(--border)" }} /></div>
          <input aria-label="Prospect name" placeholder="Prospect name" value={f.contactName} onChange={(e) => set({ contactName: e.target.value })} style={{ border: 0, borderBottom: "1px solid var(--border)", background: "none", fontWeight: 700, color: "inherit", padding: "4px 0" }} />
          <div className="card" style={{ padding: 0 }}>
            {([["E-mail", "contactEmail", "Prospect email"], ["LinkedIn", "contactLinkedin", "Profile URL"]] as const).map(([lbl, k, ph]) => (
              <label key={k} style={{ display: "flex", gap: 10, padding: "10px 12px", alignItems: "center", borderBottom: "1px solid var(--border)", fontSize: "0.85rem" }}>{lbl}:
                <input className="input" aria-label={lbl} placeholder={ph} value={f[k]} onChange={(e) => set({ [k]: e.target.value })} style={{ flex: 1, border: 0, background: "none" }} />
              </label>
            ))}
            <label style={{ display: "flex", gap: 10, padding: "10px 12px", alignItems: "center", fontSize: "0.85rem" }}>Prospect list:
              <select className="input" value={f.listId} onChange={(e) => set({ listId: e.target.value })} style={{ flex: 1, border: 0, background: "none" }}><option value="">Prospect list</option>{snap.lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
            </label>
          </div>
          {msg ? <p role="status" style={{ ...hint, color: msg === "Saved." ? "#16A34A" : "#EF4444" }}>{msg}</p> : null}
          <div style={{ ...row, marginTop: "auto" }}>
            <button className="btn btn-primary" style={{ minWidth: 110 }} disabled={busy || !f.title.trim()} onClick={async () => { const made = await save(); if (made) onClose(`Deal "${f.title.trim()}" saved.`); }}>Save</button>
            <button className="btn btn-ghost" onClick={() => onClose()}>Cancel</button>
            {id ? <button className="btn btn-ghost" style={{ color: "#EF4444", marginLeft: "auto" }} onClick={async () => { if ((await confirmDialog("Delete this deal?"))) { await act({ action: "deleteDeal", id }); onClose("Deal deleted."); } }}>Delete</button> : null}
          </div>
        </div>

        <div style={{ padding: 18, overflowY: "auto", background: "var(--bg-app, rgba(127,127,127,.06))" }}>
          <div className="card" style={{ padding: 0 }}>
            <div style={{ display: "flex", gap: 6, padding: "8px 12px", borderBottom: "1px solid var(--border)" }}>
              <button className="btn btn-ghost" aria-pressed={tab === "note"} onClick={() => setTab("note")} style={{ fontWeight: tab === "note" ? 700 : 400 }}>📝 Add note</button>
              <button className="btn btn-ghost" aria-pressed={tab === "schedule"} onClick={() => setTab("schedule")} style={{ fontWeight: tab === "schedule" ? 700 : 400 }}>🗓 Schedule</button>
            </div>
            {tab === "note" ? (
              <div style={{ padding: 12 }}>
                <textarea className="input" rows={3} aria-label="Note" placeholder="Click here to take notes…" value={note} onChange={(e) => setNote(e.target.value)} style={{ width: "100%", boxSizing: "border-box", border: 0, background: "none", resize: "vertical" }} />
                <div style={row}><button className="btn btn-secondary" disabled={!note.trim() || !f.title.trim()} onClick={addNote}>Save note</button>{!id ? <span style={hint}>The deal is saved first.</span> : null}</div>
              </div>
            ) : (
              <div style={{ padding: 12, display: "grid", gap: 8 }}>
                <input className="input" aria-label="Task title" placeholder="What needs doing? (for example, call back)" value={task.title} onChange={(e) => setTask({ ...task, title: e.target.value })} />
                <div style={row}>
                  <input className="input" type="datetime-local" aria-label="Due" value={task.due} onChange={(e) => setTask({ ...task, due: e.target.value })} />
                  <button className="btn btn-secondary" disabled={!task.title.trim() || !f.title.trim()} onClick={addTask}>Schedule</button>
                </div>
              </div>
            )}
          </div>

          {tasks.length ? (
            <div style={{ margin: "14px 0" }}>
              <div style={lab}>Scheduled</div>
              {tasks.map((t) => (
                <label key={t.id} style={{ ...row, padding: "6px 0", textDecoration: t.doneAt ? "line-through" : undefined, color: !t.doneAt && t.dueAt < Date.now() ? "#EF4444" : undefined }}>
                  <input type="checkbox" checked={Boolean(t.doneAt)} onChange={(e) => act({ action: "crmTask", id: t.id, task: { done: e.target.checked } })} /> {t.title} <span style={hint}>{when(t.dueAt)}</span>
                </label>
              ))}
            </div>
          ) : null}

          <div style={{ marginTop: 16 }}>
            {feed.length ? feed.map((a) => (
              <div key={a.key} className="card" style={{ marginBottom: 8, padding: 10 }}>
                <div style={{ ...row, justifyContent: "space-between" }}><strong style={{ fontSize: "0.78rem" }}>{label(a.kind)}</strong><span style={hint}>{when(a.at)}</span></div>
                <div style={{ whiteSpace: "pre-wrap", fontSize: "0.88rem" }}>{a.text}</div>
              </div>
            )) : (
              <div style={{ textAlign: "center", color: "var(--text-muted)", padding: "60px 0", fontWeight: 700 }}>No activities yet</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function DealsView({ snap, act }: { snap: Snap; act: Act }) {
  const [open, setOpen] = useState<Deal | "new" | null>(null);
  const [q, setQ] = useState("");
  const [who, setWho] = useState("");
  const [msg, setMsg] = useState("");
  const person = (id?: string) => snap.team.find((t) => t.id === id)?.name ?? "";
  const shown = snap.deals.filter((d) => (!q.trim() || `${d.title} ${d.contactName ?? ""} ${d.contactEmail ?? ""} ${(d.tags ?? []).join(" ")}`.toLowerCase().includes(q.trim().toLowerCase())) && (!who || (who === "none" ? !d.responsibleId : d.responsibleId === who)));
  const live = typeof open === "object" && open ? snap.deals.find((d) => d.id === open.id) ?? open : open;
  return (
    <div>
      <div style={{ ...row, marginBottom: 12 }}>
        <button className="btn btn-primary" onClick={() => setOpen("new")}>+ Add deal</button>
        <input className="input" aria-label="Search deals" placeholder="Search deals" value={q} onChange={(e) => setQ(e.target.value)} style={{ minWidth: 220 }} />
        <select className="input" aria-label="Responsible" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Everyone</option><option value="none">Unassigned</option>{snap.team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
        <span style={hint}>Open: {snap.dealStats.open.count} deals worth {money(snap.dealStats.open.value)} · Won: {snap.dealStats.won.count} worth {money(snap.dealStats.won.value)}. A deal appears on its own when someone replies or becomes a hot or warm lead.</span>
      </div>
      {msg ? <p role="status" style={hint}>{msg}</p> : null}
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${DEAL_STAGES.length}, minmax(200px, 1fr))`, gap: 10, overflowX: "auto", paddingBottom: 8 }}>
        {DEAL_STAGES.map((stage) => {
          const col = shown.filter((d) => d.stage === stage);
          return (
            <section key={stage} aria-label={STAGE_LABEL[stage]}>
              <div style={{ ...lab, borderBottom: `3px solid ${STAGE_COLOR[stage]}`, paddingBottom: 4 }}>{STAGE_LABEL[stage]} <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>({col.length}{col.length ? ` · ${money(col.reduce((n, d) => n + d.value, 0))}` : ""})</span></div>
              {col.map((d) => (
                <button key={d.id} className="card" onClick={() => setOpen(d)} style={{ display: "block", width: "100%", textAlign: "left", padding: 10, marginBottom: 6, cursor: "pointer" }}>
                  <div style={{ fontWeight: 600, fontSize: "0.88rem" }}>{d.title}</div>
                  {d.contactName || d.contactEmail ? <div style={hint}>{d.contactName || d.contactEmail}</div> : null}
                  <div style={{ ...row, marginTop: 4, justifyContent: "space-between" }}>
                    <span style={{ fontSize: "0.82rem", fontWeight: 600 }}>{d.value ? money(d.value) : ""}</span>
                    {d.responsibleId ? <span title={person(d.responsibleId)} style={{ width: 24, height: 24, borderRadius: 24, background: "var(--accent)", color: "#fff", fontSize: "0.65rem", fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{initials(person(d.responsibleId))}</span> : null}
                  </div>
                  {(d.tags ?? []).length ? <div style={{ marginTop: 4 }}>{(d.tags ?? []).map((t) => <span key={t} style={{ fontSize: "0.68rem", background: "var(--bg-hover, rgba(127,127,127,.15))", borderRadius: 10, padding: "1px 7px", marginRight: 4 }}>{t}</span>)}</div> : null}
                  {d.source === "auto" ? <div style={{ ...hint, marginTop: 2 }}>automatic{d.campaign ? ` · ${d.campaign}` : ""}</div> : null}
                </button>
              ))}
            </section>
          );
        })}
      </div>
      {open ? <DealDialog key={typeof open === "object" ? open.id : "new"} snap={snap} act={act} deal={open === "new" ? null : (live as Deal)} onClose={(m) => { setOpen(null); if (m) setMsg(m); }} /> : null}
    </div>
  );
}

const TEMPLATE = [["Deal name", "Value", "Stage", "Email", "LinkedIn", "Prospect name", "Tags", "Responsible", "Notes"], ["Acme retainer", "50000", "Meeting", "ann@acme.test", "https://www.linkedin.com/in/ann-lee", "Ann Lee", "retainer; priority", "", "Met at the expo"]];

export function ImportDealsView({ act }: { snap: Snap; act: Act }) {
  const [text, setText] = useState("");
  const [file, setFile] = useState("");
  const [over, setOver] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  async function read(f: File) {
    if (/\.(xlsx?|xlsm)$/i.test(f.name)) { setMsg("Excel files can't be read here yet. Save the sheet as CSV and choose that file."); return; }
    setFile(f.name); setText(await f.text()); setMsg("");
  }
  async function go() {
    setBusy(true); setMsg("");
    const r = await act({ action: "importDeals", csv: text });
    setBusy(false);
    setMsg(r.ok ? `Imported ${r.data.added} deals, skipped ${r.data.duplicates} duplicates and ${r.data.rejected} rows without a name.${(r.data.unmapped as string[]).length ? ` Ignored columns: ${(r.data.unmapped as string[]).join(", ")}.` : ""}` : r.error);
    if (r.ok) { setText(""); setFile(""); }
  }
  return (
    <div style={{ maxWidth: 800 }}>
      <h2 style={{ fontSize: "1.1rem", margin: "0 0 4px" }}>Import deals</h2>
      <p style={hint}>Bring deals in from a CSV file. The first row names the columns. Only <strong>Deal name</strong> is required; Value, Stage, Email, LinkedIn, Prospect name, Tags, Responsible (matched to your team) and Notes are used when present.</p>
      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) void read(f); }}
        style={{ border: "2px dashed var(--border)", borderRadius: 10, padding: "30px 16px", textAlign: "center", background: over ? "color-mix(in srgb, var(--accent) 12%, transparent)" : "var(--bg-hover, rgba(127,127,127,.08))" }}>
        <div style={{ fontWeight: 700 }}>Upload or drop a CSV file here</div>
        <button className="btn btn-primary" style={{ margin: "12px 0 6px" }} onClick={() => pick.current?.click()}>⬆ Choose file</button>
        <input ref={pick} type="file" accept=".csv,.txt,text/csv,text/plain" aria-label="Choose a CSV file" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ""; }} />
        {file ? <div style={hint}>{file}</div> : null}
      </div>
      <details style={{ marginTop: 10 }}>
        <summary style={{ cursor: "pointer", fontSize: "0.85rem" }}>Or paste CSV text</summary>
        <textarea className="input" rows={6} aria-label="CSV text" value={text} onChange={(e) => setText(e.target.value)} style={{ width: "100%", boxSizing: "border-box", marginTop: 6 }} />
      </details>
      <div style={{ ...row, marginTop: 12 }}>
        <button className="btn btn-primary" disabled={busy || !text.trim()} onClick={go}>Import deals</button>
        <button className="btn btn-secondary" onClick={() => { const u = URL.createObjectURL(new Blob([toCsv(TEMPLATE)], { type: "text/csv" })); const a = document.createElement("a"); a.href = u; a.download = "deals-template.csv"; a.click(); URL.revokeObjectURL(u); }}>Download a template</button>
      </div>
      {msg ? <p role="status" style={{ ...hint, color: "var(--text-primary)" }}>{msg}</p> : null}
    </div>
  );
}

const KINDS: [import("@/lib/outreach/model").TaskKind, string, string][] = [
  ["task", "Task", "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0"],
  ["email", "Email", "M3 6h18v12H3zM3 7l9 6 9-6"],
  ["meeting", "Meeting", "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"],
  ["call", "Call", "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"],
];
const pad = (n: number) => String(n).padStart(2, "0");
const dateOf = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const timeOf = (t: number) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const stamp = (date: string, time: string, fallback: string) => new Date(`${date}T${time || fallback}`).getTime();
const kindLabel = (k?: string) => KINDS.find(([v]) => v === (k ?? "task"))?.[1] ?? "Task";

/** Create or edit a task, like the task dialog in Snov: a name, the kind of activity, start and end, extra details, availability, who and which deal. */
function TaskDialog({ snap, act, task, dealId, presetDate, onClose }: { snap: Snap; act: Act; task: Snap["crmTasks"][number] | null; dealId?: string; presetDate?: string; onClose: (msg?: string) => void }) {
  const start = task ? task.dueAt : presetDate ? new Date(`${presetDate}T09:00`).getTime() : Date.now();
  const timed = task ? task.allDay !== true : false; // older tasks have a time of day too
  const [f, setF] = useState({
    title: task?.title ?? "", kind: (task?.kind ?? "task") as import("@/lib/outreach/model").TaskKind,
    startDate: dateOf(start), startTime: timed ? timeOf(start) : "", endDate: dateOf(task?.endAt ?? start), endTime: task?.endAt ? timeOf(task.endAt) : "",
    guests: (task?.guests ?? []).join(", "), description: task?.note ?? "", location: task?.location ?? "", videoUrl: task?.videoUrl ?? "",
    busy: task?.busy ?? false, responsibleId: task?.responsibleId ?? snap.team[0]?.id ?? "", deal: task?.dealId ? snap.deals.find((d) => d.id === task.dealId)?.title ?? "" : dealId ? snap.deals.find((d) => d.id === dealId)?.title ?? "" : "",
  });
  const [more, setMore] = useState<Record<string, boolean>>({ guests: Boolean(task?.guests?.length), description: Boolean(task?.note), location: Boolean(task?.location), video: Boolean(task?.videoUrl) });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", esc); return () => window.removeEventListener("keydown", esc); }, [onClose]);

  async function save() {
    setErr("");
    const deal = f.deal.trim() ? snap.deals.find((d) => d.title.toLowerCase() === f.deal.trim().toLowerCase()) : undefined;
    if (!deal && !(task && !task.dealId)) { setErr(f.deal.trim() ? "Pick a deal from the list. Tasks belong to a deal that already exists." : "Choose the deal this task belongs to. Create the deal first if it doesn't exist yet."); return; }
    const allDay = !f.startTime;
    const startAt = stamp(f.startDate, f.startTime, "09:00");
    const endAt = f.endTime || f.endDate !== f.startDate ? stamp(f.endDate, f.endTime, f.endTime ? "00:00" : "23:59") : undefined;
    if (!Number.isFinite(startAt)) { setErr("Choose a start date."); return; }
    setBusy(true);
    const r = await act({ action: "crmTask", id: task?.id, task: { title: f.title, kind: f.kind, startAt, endAt: endAt ?? null, allDay, guests: f.guests, description: f.description, location: f.location, videoUrl: f.videoUrl, busy: f.busy, responsibleId: f.responsibleId, dealId: deal?.id ?? "" } });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    onClose(`${kindLabel(f.kind)} "${f.title.trim()}" saved.`);
  }

  const field: React.CSSProperties = { display: "flex", alignItems: "center", gap: 12, margin: "12px 0" };
  const icon: React.CSSProperties = { width: 22, color: "var(--text-muted)", textAlign: "center", flexShrink: 0 };
  return (
    <div style={dialog} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label={task ? "Edit task" : "New task"} style={{ position: "relative", background: "var(--bg-panel)", borderRadius: 16, width: "min(500px, 100%)", maxHeight: "92vh", overflowY: "auto", padding: "26px 28px 20px", boxShadow: "0 20px 50px rgba(0,0,0,.35)" }}>
        <button aria-label="Close" title="Close (Esc)" onClick={() => onClose()} style={{ position: "absolute", top: 14, right: 16, width: 30, height: 30, border: 0, background: "none", color: "inherit", fontSize: "1.1rem", cursor: "pointer" }}>✕</button>
        <input autoFocus aria-label="Name" placeholder="Enter name" value={f.title} onChange={(e) => set({ title: e.target.value })} style={{ width: "100%", boxSizing: "border-box", border: 0, borderBottom: "1px solid var(--border)", background: "none", color: "inherit", fontSize: "1.6rem", fontWeight: 700, padding: "6px 0 10px", margin: "6px 0 14px" }} />

        <div role="group" aria-label="Type" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", border: "1px solid var(--border)", borderRadius: 10, overflow: "hidden" }}>
          {KINDS.map(([v, label, d]) => (
            <button key={v} aria-pressed={f.kind === v} onClick={() => set({ kind: v })} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "9px 4px", border: 0, borderLeft: v === "task" ? 0 : "1px solid var(--border)", cursor: "pointer", fontWeight: 600, fontSize: "0.85rem", background: f.kind === v ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "none", color: f.kind === v ? "var(--accent)" : "inherit" }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>{label}
            </button>
          ))}
        </div>

        <div style={field}>
          <span style={icon} aria-hidden>🗓</span>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", flex: 1 }}>
            <input className="input" type="date" aria-label="Start date" value={f.startDate} onChange={(e) => set({ startDate: e.target.value, endDate: f.endDate < e.target.value ? e.target.value : f.endDate })} style={{ width: 138 }} />
            <input className="input" type="time" aria-label="Start time" value={f.startTime} onChange={(e) => set({ startTime: e.target.value })} style={{ width: 98 }} />
            <span aria-hidden>–</span>
            <input className="input" type="time" aria-label="End time" value={f.endTime} onChange={(e) => set({ endTime: e.target.value })} style={{ width: 98 }} />
            <input className="input" type="date" aria-label="End date" min={f.startDate} value={f.endDate} onChange={(e) => set({ endDate: e.target.value })} style={{ width: 138 }} />
          </div>
        </div>

        <div style={{ ...field, alignItems: "flex-start" }}>
          <span style={icon} aria-hidden>＋</span>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: "0.85rem" }}>Add{" "}
              {([["guests", "guests"], ["description", "description"], ["location", "location"], ["video", "video call"]] as const).map(([k, label], i, all) => (
                <span key={k}><button onClick={() => setMore({ ...more, [k]: !more[k] })} aria-expanded={more[k]} style={{ border: 0, background: "none", padding: 0, color: "var(--accent)", fontWeight: 600, cursor: "pointer" }}>{label}</button>{i < all.length - 1 ? ", " : ""}</span>
              ))}
            </div>
            {more.guests ? <input className="input" aria-label="Guests" placeholder="Guests: names or emails, separated by commas" value={f.guests} onChange={(e) => set({ guests: e.target.value })} style={{ width: "100%", boxSizing: "border-box", marginTop: 8 }} /> : null}
            {more.description ? <textarea className="input" rows={3} aria-label="Description" placeholder="Description" value={f.description} onChange={(e) => set({ description: e.target.value })} style={{ width: "100%", boxSizing: "border-box", marginTop: 8 }} /> : null}
            {more.location ? <input className="input" aria-label="Location" placeholder="Location" value={f.location} onChange={(e) => set({ location: e.target.value })} style={{ width: "100%", boxSizing: "border-box", marginTop: 8 }} /> : null}
            {more.video ? <input className="input" aria-label="Video call link" placeholder="Video call link (https://…)" value={f.videoUrl} onChange={(e) => set({ videoUrl: e.target.value })} style={{ width: "100%", boxSizing: "border-box", marginTop: 8 }} /> : null}
          </div>
        </div>

        <div style={field}>
          <span style={icon} aria-hidden>🗓</span>
          <select className="input" aria-label="Availability" value={f.busy ? "busy" : "free"} onChange={(e) => set({ busy: e.target.value === "busy" })} style={{ width: 120 }}><option value="free">Free</option><option value="busy">Busy</option></select>
          <span title="Whether this takes up the person's time in your team's lists. It is not synced to Google, Outlook or any outside calendar." aria-label="About availability" style={{ width: 20, height: 20, borderRadius: 20, border: "1px solid var(--text-muted)", color: "var(--text-muted)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: "0.7rem", cursor: "help" }}>i</span>
        </div>

        <div style={field}>
          <span style={icon} aria-hidden>👤</span>
          <select className="input" aria-label="Responsible" value={f.responsibleId} onChange={(e) => set({ responsibleId: e.target.value })} style={{ flex: 1 }}><option value="">Unassigned</option>{snap.team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
        </div>

        <div style={field}>
          <span style={icon} aria-hidden>＄</span>
          <input className="input" list="crm-deals" aria-label="Deal" placeholder="Deal (required)" value={f.deal} onChange={(e) => set({ deal: e.target.value })} style={{ flex: 1 }} />
          <datalist id="crm-deals">{snap.deals.map((d) => <option key={d.id} value={d.title} />)}</datalist>
        </div>

        {err ? <p role="alert" style={{ ...hint, color: "#EF4444" }}>{err}</p> : null}
        <div style={{ borderTop: "1px solid var(--border)", marginTop: 8, paddingTop: 16, display: "flex", justifyContent: "flex-end", gap: 10 }}>
          <button className="btn btn-secondary" style={{ minWidth: 100 }} onClick={() => onClose()}>Cancel</button>
          <button className="btn btn-primary" style={{ minWidth: 100 }} disabled={busy || !f.title.trim() || (!f.deal.trim() && !(task && !task.dealId))} onClick={save}>Save</button>
        </div>
      </div>
    </div>
  );
}

type CrmTaskRow = Snap["crmTasks"][number];
type Period = "today" | "tomorrow" | "week" | "next7" | "overdue" | "all";
const PERIODS: [Period, string][] = [["today", "Today"], ["tomorrow", "Tomorrow"], ["week", "This week"], ["next7", "Next 7 days"], ["overdue", "Overdue"], ["all", "All time"]];
const TASK_COLS = [["status", "Status"], ["title", "Title"], ["type", "Type"], ["deal", "Deal"], ["stage", "Stage"], ["pipeline", "Pipeline"], ["prospect", "Prospect"], ["creator", "Creator"], ["responsible", "Responsible"], ["duration", "Duration"], ["due", "Due date"], ["added", "Added"]] as const;
type TaskCol = (typeof TASK_COLS)[number][0];
const TASK_COLS_KEY = "outreach.task-columns", TASK_NOTE_KEY = "outreach.task-note-closed";
const DAY = 86_400_000;
const dayStart = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

function inPeriod(t: CrmTaskRow, period: Period, now: number): boolean {
  const today = dayStart(now);
  if (period === "all") return true;
  if (period === "overdue") return !t.doneAt && t.dueAt < now;
  if (period === "today") return t.dueAt >= today && t.dueAt < today + DAY;
  if (period === "tomorrow") return t.dueAt >= today + DAY && t.dueAt < today + 2 * DAY;
  if (period === "next7") return t.dueAt >= now && t.dueAt < now + 7 * DAY;
  const monday = today - ((new Date(today).getDay() + 6) % 7) * DAY;
  return t.dueAt >= monday && t.dueAt < monday + 7 * DAY;
}
const duration = (t: CrmTaskRow): string => {
  if (!t.endAt) return "—";
  const m = Math.round((t.endAt - t.dueAt) / 60000);
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
  const d = Math.round(m / 1440);
  return `${d} day${d === 1 ? "" : "s"}`;
};

export function TasksView({ snap, act, goDeals }: { snap: Snap; act: Act; goDeals: () => void }) {
  const [view, setView] = useState<"list" | "calendar">("list");
  const [period, setPeriod] = useState<Period>("today");
  const [type, setType] = useState<"" | import("@/lib/outreach/model").TaskKind>("");
  const [edit, setEdit] = useState<CrmTaskRow | { date?: string } | null>(null);
  const [needDeal, setNeedDeal] = useState(false);
  const [msg, setMsg] = useState("");
  const [note, setNote] = useState(true);
  const [showCols, setShowCols] = useState(false);
  const [cols, setCols] = useState<TaskCol[]>(TASK_COLS.map(([k]) => k));
  const [month, setMonth] = useState(() => { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); return d.getTime(); });
  const [sel, setSel] = useState<Set<string>>(new Set());
  useEffect(() => {
    try { setNote(localStorage.getItem(TASK_NOTE_KEY) !== "1"); const v = JSON.parse(localStorage.getItem(TASK_COLS_KEY) ?? "null"); if (Array.isArray(v)) setCols(v.filter((c): c is TaskCol => TASK_COLS.some(([k]) => k === c))); } catch { /* defaults */ }
  }, []);
  const closeNote = () => { setNote(false); try { localStorage.setItem(TASK_NOTE_KEY, "1"); } catch { /* not remembered */ } };
  const saveCols = (next: TaskCol[]) => { setCols(next); try { localStorage.setItem(TASK_COLS_KEY, JSON.stringify(next)); } catch { /* not remembered */ } };

  const now = Date.now();
  const byType = useMemo(() => snap.crmTasks.filter((t) => !type || (t.kind ?? "task") === type), [snap.crmTasks, type]);
  const rows = useMemo(() => byType.filter((t) => inPeriod(t, period, now)), [byType, period, now]);
  const dealOf = (id: string) => snap.deals.find((d) => d.id === id);
  const who = (id?: string) => snap.team.find((t) => t.id === id)?.name ?? "";
  const kindIcon = (k?: string) => KINDS.find(([v]) => v === (k ?? "task"))?.[2] ?? KINDS[0][2];
  const status = (t: CrmTaskRow) => (t.doneAt ? { label: "Done", color: "#16A34A" } : t.dueAt < now ? { label: "Overdue", color: "#EF4444" } : { label: "Open", color: "#94A3B8" });
  const range = (t: CrmTaskRow) => (t.allDay === true && !t.endAt ? new Date(t.dueAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : new Date(t.dueAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }));
  const add = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const create = (date?: string) => { if (!snap.deals.length) { setNeedDeal(true); return; } setNeedDeal(false); setEdit({ date }); };
  const picked = [...sel].filter((id) => snap.crmTasks.some((t) => t.id === id));
  const btn: React.CSSProperties = { display: "inline-flex", alignItems: "center", gap: 6 };
  const show = (c: TaskCol) => cols.includes(c);
  const otherPeriods = byType.filter((t) => !t.doneAt).length;

  const monthDays = useMemo(() => {
    const first = new Date(month);
    const lead = (first.getDay() + 6) % 7;
    const startDay = month - lead * DAY;
    return Array.from({ length: 42 }, (_, i) => startDay + i * DAY);
  }, [month]);

  return (
    <div>
      {note ? (
        <div role="note" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, background: "color-mix(in srgb, var(--accent) 8%, transparent)", border: "1px solid var(--border)", borderRadius: 8, padding: "10px 14px", marginBottom: 12, fontSize: "0.85rem", position: "relative" }}>
          <span aria-hidden>ⓘ</span> Tasks, events and meetings are kept here in Outreach. They are not synced to Google Calendar or any outside calendar.
          <button aria-label="Dismiss" onClick={closeNote} style={{ position: "absolute", right: 10, border: 0, background: "none", color: "inherit", cursor: "pointer" }}>✕</button>
        </div>
      ) : null}
      <div style={{ ...row, justifyContent: "space-between", marginBottom: 12 }}>
        <div style={row}>
          <button className="btn btn-primary" style={btn} onClick={() => create()}><span aria-hidden>⊕</span> Create task</button>
          <div role="group" aria-label="View" style={{ display: "inline-flex", border: "1px solid var(--border)", borderRadius: 8, overflow: "hidden" }}>
            <button aria-pressed={view === "calendar"} aria-label="Calendar view" title="Calendar" onClick={() => setView("calendar")} style={{ padding: "7px 10px", border: 0, cursor: "pointer", background: view === "calendar" ? "color-mix(in srgb, var(--accent) 18%, transparent)" : "none", color: "inherit" }}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg></button>
            <button aria-pressed={view === "list"} aria-label="List view" title="List" onClick={() => setView("list")} style={{ padding: "7px 10px", border: 0, borderLeft: "1px solid var(--border)", cursor: "pointer", background: view === "list" ? "color-mix(in srgb, var(--accent) 18%, transparent)" : "none", color: "inherit" }}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M4 6h16M4 12h16M4 18h16" /></svg></button>
          </div>
          {view === "list" ? <select className="input" aria-label="Period" value={period} onChange={(e) => setPeriod(e.target.value as Period)} style={{ minWidth: 190 }}>{PERIODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select> : (
            <span style={row}>
              <button className="btn btn-secondary" aria-label="Previous month" onClick={() => setMonth(new Date(new Date(month).getFullYear(), new Date(month).getMonth() - 1, 1).getTime())}>‹</button>
              <strong style={{ minWidth: 130, textAlign: "center" }}>{new Date(month).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</strong>
              <button className="btn btn-secondary" aria-label="Next month" onClick={() => setMonth(new Date(new Date(month).getFullYear(), new Date(month).getMonth() + 1, 1).getTime())}>›</button>
              <button className="btn btn-ghost" onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1).getTime()); }}>Today</button>
            </span>
          )}
        </div>
        <select className="input" aria-label="Activities" value={type} onChange={(e) => setType(e.target.value as typeof type)} style={{ minWidth: 180 }}><option value="">All activities</option>{KINDS.map(([v, l]) => <option key={v} value={v}>{l === "Task" ? "Tasks" : `${l}s`}</option>)}</select>
      </div>
      {needDeal ? (
        <div className="card" role="alert" style={{ marginBottom: 12, borderColor: "#EAB308" }}>
          <strong>Create a deal first.</strong> <span style={hint}>A task belongs to a deal, so the deal has to exist before you can add a task to it.</span>
          <div style={{ ...row, marginTop: 8 }}><button className="btn btn-primary" onClick={goDeals}>Go to Deals</button><button className="btn btn-ghost" onClick={() => setNeedDeal(false)}>Not now</button></div>
        </div>
      ) : null}
      {msg ? <p role="status" style={hint}>{msg}</p> : null}
      {picked.length ? (
        <div style={{ ...row, marginBottom: 8 }}>
          <strong style={{ fontSize: "0.84rem" }}>{picked.length} selected</strong>
          <button className="btn btn-secondary" onClick={async () => { for (const id of picked) await act({ action: "crmTask", id, task: { done: true } }); setSel(new Set()); }}>Mark done</button>
          <button className="btn btn-ghost" style={{ color: "#EF4444" }} onClick={async () => { if (!(await confirmDialog(`Delete ${picked.length} task(s)?`))) return; for (const id of picked) await act({ action: "deleteCrmTask", id }); setSel(new Set()); }}>Delete</button>
        </div>
      ) : null}

      {view === "list" ? (
        <div className="card" style={{ padding: 0, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.82rem" }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)", fontSize: "0.68rem", letterSpacing: ".04em", textTransform: "uppercase" }}>
                <th style={{ padding: 12, width: 28 }}><input type="checkbox" aria-label="Select all tasks" checked={rows.length > 0 && rows.every((t) => sel.has(t.id))} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((t) => t.id)) : new Set())} /></th>
                {TASK_COLS.filter(([k]) => show(k)).map(([k, l]) => <th key={k}>{l}</th>)}
                <th style={{ position: "relative", width: 36 }}>
                  <button className="btn btn-ghost" aria-label="Choose columns" aria-expanded={showCols} onClick={() => setShowCols(!showCols)}>⋮</button>
                  {showCols ? (
                    <div role="dialog" aria-label="Columns" className="card" style={{ position: "absolute", right: 0, top: "100%", zIndex: 20, minWidth: 190, textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>
                      {TASK_COLS.map(([k, l]) => <label key={k} style={{ display: "block", fontSize: "0.84rem" }}><input type="checkbox" checked={show(k)} disabled={k === "title"} onChange={(e) => saveCols(e.target.checked ? [...cols, k] : cols.filter((x) => x !== k))} /> {l}</label>)}
                    </div>
                  ) : null}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const d = dealOf(t.dealId);
                const st = status(t);
                return (
                  <tr key={t.id} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: 12 }}><input type="checkbox" aria-label={`Select ${t.title}`} checked={sel.has(t.id)} onChange={() => setSel((x) => { const n = new Set(x); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n; })} /></td>
                    {show("status") ? <td><label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}><input type="checkbox" aria-label={`Done: ${t.title}`} checked={Boolean(t.doneAt)} onChange={(e) => act({ action: "crmTask", id: t.id, task: { done: e.target.checked } })} /><span style={{ color: st.color, fontWeight: 600 }}>{st.label}</span></label></td> : null}
                    {show("title") ? <td><button onClick={() => setEdit(t)} style={{ border: 0, background: "none", padding: 0, cursor: "pointer", color: "var(--accent)", fontWeight: 600, textAlign: "left", textDecoration: t.doneAt ? "line-through" : undefined }}>{t.title}</button>{t.location ? <div style={hint}>📍 {t.location}</div> : null}{t.videoUrl ? <div style={hint}><a href={t.videoUrl} target="_blank" rel="noopener noreferrer">Video call</a></div> : null}</td> : null}
                    {show("type") ? <td><span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={kindIcon(t.kind)} /></svg>{kindLabel(t.kind)}</span></td> : null}
                    {show("deal") ? <td>{d?.title ?? "—"}</td> : null}
                    {show("stage") ? <td>{d ? STAGE_LABEL[d.stage] : "—"}</td> : null}
                    {show("pipeline") ? <td>{d ? "Sales pipeline" : "—"}</td> : null}
                    {show("prospect") ? <td>{d?.contactName || d?.contactEmail || "—"}</td> : null}
                    {show("creator") ? <td>{t.createdBy || "—"}</td> : null}
                    {show("responsible") ? <td>{who(t.responsibleId) || "—"}</td> : null}
                    {show("duration") ? <td>{duration(t)}</td> : null}
                    {show("due") ? <td style={{ color: !t.doneAt && t.dueAt < now ? "#EF4444" : undefined, fontWeight: !t.doneAt && t.dueAt < now ? 600 : 400, whiteSpace: "nowrap" }}>{range(t)}{t.busy ? <span style={hint}> · busy</span> : null}</td> : null}
                    {show("added") ? <td style={{ whiteSpace: "nowrap" }}>{add(t.createdAt)}</td> : null}
                    <td><button className="btn btn-ghost" aria-label={`Delete ${t.title}`} style={{ color: "#EF4444" }} onClick={() => act({ action: "deleteCrmTask", id: t.id })}>×</button></td>
                  </tr>
                );
              })}
              {!rows.length ? (
                <tr><td colSpan={TASK_COLS.length + 2} style={{ padding: "40px 12px", textAlign: "center", color: "var(--text-muted)" }}>
                  {snap.crmTasks.length ? `No ${PERIODS.find(([k]) => k === period)?.[1].toLowerCase()} tasks.${otherPeriods && period !== "all" ? ` ${otherPeriods} open task${otherPeriods === 1 ? "" : "s"} have other dates: choose All time.` : ""}` : "No tasks yet. Press Create task to add one to a deal."}
                </td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="card" style={{ padding: 0 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", borderBottom: "1px solid var(--border)", fontSize: "0.7rem", textTransform: "uppercase", textAlign: "center", padding: "8px 0", color: "var(--text-muted)" }}>{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <span key={d}>{d}</span>)}</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)" }}>
            {monthDays.map((d) => {
              const key = dateOf(d);
              const mine = byType.filter((t) => dateOf(t.dueAt) === key);
              const inMonth = new Date(d).getMonth() === new Date(month).getMonth();
              const isToday = key === dateOf(now);
              return (
                <div key={d} onClick={(e) => { if (e.target === e.currentTarget) create(key); }} style={{ minHeight: 92, padding: 4, borderRight: "1px solid var(--border)", borderBottom: "1px solid var(--border)", opacity: inMonth ? 1 : 0.45, cursor: "pointer" }}>
                  <div style={{ fontSize: "0.72rem", fontWeight: isToday ? 800 : 500, color: isToday ? "var(--accent)" : "inherit", pointerEvents: "none" }}>{new Date(d).getDate()}</div>
                  {mine.slice(0, 3).map((t) => <button key={t.id} onClick={() => setEdit(t)} title={t.title} style={{ display: "block", width: "100%", textAlign: "left", border: 0, borderRadius: 4, margin: "2px 0", padding: "1px 5px", fontSize: "0.7rem", cursor: "pointer", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", background: t.doneAt ? "rgba(22,163,74,.2)" : t.dueAt < now ? "rgba(239,68,68,.2)" : "color-mix(in srgb, var(--accent) 18%, transparent)", color: "inherit", textDecoration: t.doneAt ? "line-through" : undefined }}>{t.title}</button>)}
                  {mine.length > 3 ? <div style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>+{mine.length - 3} more</div> : null}
                </div>
              );
            })}
          </div>
        </div>
      )}
      {edit ? <TaskDialog key={"id" in edit ? edit.id : `new-${edit.date ?? ""}`} snap={snap} act={act} task={"id" in edit ? edit : null} presetDate={"id" in edit ? undefined : edit.date} onClose={(m) => { setEdit(null); if (m) setMsg(m); }} /> : null}
    </div>
  );
}

const PERIOD_TABS: [PeriodKind, string][] = [["month", "Month"], ["week", "Week"], ["today", "Today"], ["custom", "Custom period"]];

export function StatsView({ snap }: { snap: Snap }) {
  const [kind, setKind] = useState<PeriodKind>("today");
  const [custom, setCustom] = useState({ from: dateOf(Date.now() - 6 * 86_400_000), to: dateOf(Date.now()) });
  const [pipeline, setPipeline] = useState("sales");
  const range = useMemo(() => periodRange(kind, Date.now(), custom), [kind, custom]);
  const st = useMemo(() => periodStats(snap.deals, range), [snap.deals, range]);
  const names = (id: string) => snap.team.find((t) => t.id === id)?.name ?? "Unassigned";
  const ticks = Math.max(6, ...st.lossReasons.map((r) => r.count));
  const stageMax = Math.max(1, ...snap.dealStats.byStage.map((x) => x.count));
  const open = snap.dealStats;

  const tile = (icon: string, title: string, big: string, caption: string) => (
    <div className="card" style={{ padding: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "14px 16px", borderBottom: "1px solid var(--border)", fontWeight: 700 }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="12" cy="12" r="9" /><path d={icon} /></svg>{title}
      </div>
      <div style={{ textAlign: "center", padding: "34px 10px 38px" }}>
        <div style={{ fontSize: "3rem", lineHeight: 1.1 }}>{big}</div>
        <div style={hint}>{caption}</div>
      </div>
    </div>
  );

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", margin: "0 0 14px", padding: "10px 4px", borderBottom: "1px solid var(--border)" }}>
        <div role="tablist" aria-label="Period" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          {PERIOD_TABS.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={kind === k} onClick={() => setKind(k)} style={{ padding: "8px 22px", borderRadius: 8, border: kind === k ? "1px solid var(--border)" : "1px solid transparent", cursor: "pointer", background: kind === k ? "var(--bg-panel)" : "none", color: kind === k ? "var(--accent)" : "inherit", fontWeight: 600, boxShadow: kind === k ? "0 1px 3px rgba(0,0,0,.15)" : "none" }}>{label}</button>
          ))}
          {kind === "custom" ? (
            <span style={row}>
              <input className="input" type="date" aria-label="From" value={custom.from} max={custom.to} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
              <span aria-hidden>–</span>
              <input className="input" type="date" aria-label="To" value={custom.to} min={custom.from} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
            </span>
          ) : null}
        </div>
        <select className="input" aria-label="Pipeline" value={pipeline} onChange={(e) => setPipeline(e.target.value)} style={{ minWidth: 200 }}><option value="sales">Pipeline: Sales pipeline</option></select>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12 }}>
        {tile("M12 8v8M8 12h8", "Deals created", String(st.created), "deals created")}
        {tile("M8.5 12.5l2.5 2.5 4.5-5", "Deals won", String(st.won), "deals successfully closed")}
        {tile("M14.5 9a2.5 2 0 0 0-5 0c0 3 5 2 5 5a2.5 2 0 0 1-5 0M12 6v12", "Value", money(st.wonValue), "total value of won deals")}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 12, marginTop: 12 }}>
        <div className="card" style={{ padding: 0 }}>
          <div style={{ padding: "14px 16px", borderBottom: "1px solid var(--border)", fontWeight: 700 }}>Deal loss reasons</div>
          <div style={{ padding: "14px 16px 10px" }}>
            <div role="img" aria-label={st.lossReasons.length ? `Deal loss reasons: ${st.lossReasons.map((r) => `${r.reason} ${r.count}`).join(", ")}` : "No lost deals in this period"} style={{ position: "relative", minHeight: 170, paddingLeft: 130 }}>
              {Array.from({ length: ticks + 1 }, (_, i) => <div key={i} aria-hidden style={{ position: "absolute", top: 0, bottom: 18, left: `calc(130px + (100% - 130px) * ${i / ticks})`, borderLeft: `1px solid ${i === 0 ? "#93C5FD" : "var(--border)"}` }} />)}
              <div style={{ position: "relative", paddingBottom: 18 }}>
                {st.lossReasons.map((r) => (
                  <div key={r.reason} style={{ display: "flex", alignItems: "center", height: 30, marginLeft: -130 }}>
                    <span title={r.reason} style={{ width: 124, paddingRight: 6, fontSize: "0.8rem", textAlign: "right", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.reason}</span>
                    <div style={{ flex: 1, position: "relative", height: 18 }}><div style={{ width: `${(r.count / ticks) * 100}%`, height: "100%", background: "#EF4444", borderRadius: 4 }} /><span style={{ position: "absolute", left: `calc(${(r.count / ticks) * 100}% + 6px)`, top: 0, fontSize: "0.75rem" }}>{r.count}</span></div>
                  </div>
                ))}
                {!st.lossReasons.length ? <div style={{ textAlign: "center", color: "var(--text-muted)", paddingTop: 60, marginLeft: -130 }}>No lost deals in this period.</div> : null}
              </div>
              <div aria-hidden style={{ position: "absolute", left: 130, right: 0, bottom: 0, display: "flex", justifyContent: "space-between", fontSize: "0.7rem", color: "#2563EB" }}>{Array.from({ length: ticks + 1 }, (_, i) => <span key={i}>{i}</span>)}</div>
            </div>
          </div>
        </div>

        <div className="card" style={{ padding: 0 }}>
          <div style={{ padding: "14px 16px", borderBottom: "1px solid var(--border)", fontWeight: 700 }}>This period at a glance</div>
          <div style={{ padding: 16, display: "grid", gap: 8, fontSize: "0.9rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between" }}><span>Deals lost</span><strong>{st.lost}</strong></div>
            <div style={{ display: "flex", justifyContent: "space-between" }}><span>Win rate <span style={hint}>(of deals closed)</span></span><strong>{st.winRate === null ? "—" : `${st.winRate}%`}</strong></div>
            <div style={{ display: "flex", justifyContent: "space-between" }}><span>Average won deal</span><strong>{money(st.averageWon)}</strong></div>
            <div style={{ borderTop: "1px solid var(--border)", paddingTop: 8 }}>
              <div style={{ ...lab, marginBottom: 4 }}>Won by responsible</div>
              {st.wonByPerson.map((w) => <div key={w.id || "none"} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.85rem" }}><span>{names(w.id)}</span><span>{w.won} · {money(w.value)}</span></div>)}
              {!st.wonByPerson.length ? <span style={hint}>No won deals in this period.</span> : null}
            </div>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 12 }}>
        <div style={{ fontWeight: 700, marginBottom: 4 }}>Pipeline right now</div>
        <p style={hint}>Not limited to the period above: {open.open.count} open deals worth {money(open.open.value)} · {open.tasks.open} open tasks, {open.tasks.overdue} overdue.</p>
        {open.byStage.map((x) => (
          <div key={x.stage} style={{ display: "grid", gridTemplateColumns: "90px 1fr 120px", gap: 8, alignItems: "center", margin: "5px 0", fontSize: "0.82rem" }}>
            <span>{STAGE_LABEL[x.stage]}</span>
            <div style={{ background: "var(--border)", borderRadius: 6, height: 14 }}><div style={{ width: `${(x.count / stageMax) * 100}%`, height: "100%", background: STAGE_COLOR[x.stage], borderRadius: 6 }} /></div>
            <span style={hint}>{x.count} · {money(x.value)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function TeamView({ snap, act }: { snap: Snap; act: Act }) {
  const [f, setF] = useState({ name: "", email: "", role: "member" });
  const [msg, setMsg] = useState("");
  return (
    <div style={{ maxWidth: 760 }}>
      <h2 style={{ fontSize: "1.1rem", margin: "0 0 4px" }}>My Team</h2>
      <p style={hint}>The people deals and tasks can be given to (the Responsible field). This is an assignment list: it does not create sign-in accounts or send invitations.</p>
      <div className="card" style={{ marginBottom: 12 }}>
        <div style={row}>
          <input className="input" aria-label="Name" placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <input className="input" aria-label="Email" placeholder="Email (optional)" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          <select className="input" aria-label="Role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="member">Member</option><option value="manager">Manager</option><option value="owner">Owner</option></select>
          <button className="btn btn-primary" disabled={!f.name.trim()} onClick={async () => { const r = await act({ action: "member", member: f }); setMsg(r.ok ? "" : r.error); if (r.ok) setF({ name: "", email: "", role: "member" }); }}>Add person</button>
        </div>
        {msg ? <p role="alert" style={{ ...hint, color: "#EF4444" }}>{msg}</p> : null}
      </div>
      <div className="card" style={{ padding: 0 }}>
        {snap.team.map((t) => {
          const mine = snap.deals.filter((d) => d.responsibleId === t.id).length;
          return (
            <div key={t.id} style={{ ...row, justifyContent: "space-between", padding: "10px 14px", borderBottom: "1px solid var(--border)" }}>
              <span style={row}>
                <span style={{ width: 32, height: 32, borderRadius: 32, background: "var(--accent)", color: "#fff", fontWeight: 700, fontSize: "0.75rem", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{initials(t.name)}</span>
                <span><strong>{t.name}</strong> <span style={hint}>{t.role}</span><div style={hint}>{t.email || "no email"} · {mine} deal{mine === 1 ? "" : "s"}</div></span>
              </span>
              <span style={row}>
                <select className="input" aria-label={`Role of ${t.name}`} value={t.role} onChange={(e) => act({ action: "member", id: t.id, member: { role: e.target.value } })}><option value="member">Member</option><option value="manager">Manager</option><option value="owner">Owner</option></select>
                <button className="btn btn-ghost" style={{ color: "#EF4444" }} onClick={async () => (await confirmDialog(`Remove ${t.name}? Their deals and tasks stay, unassigned.`)) && act({ action: "deleteMember", id: t.id })}>Remove</button>
              </span>
            </div>
          );
        })}
        {!snap.team.length ? <p style={{ ...hint, padding: 14 }}>No one yet. Add yourself and your teammates.</p> : null}
      </div>
    </div>
  );
}
