"use client";

// The Funnel & Website Lead CRM board: header counts, one card per sign-up with how much of the demo they watched, and a drawer with
// their form answers. Cards move forward on their own at 50% and 90%; everything else you drag.

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useNow } from "@/components/reselling/store";
import { WatchBar } from "@/components/websites/funnels/watch-views";
import type { CrmWatching } from "@/lib/websites/funnels/crm-report";
import { FunnelTabs } from "./funnel-tabs";
import { countsOf, FULL_AT, greeting, leadsCsv, personalLink, recordingMessage, share, sourceOf, whatsAppLink } from "./funnel-crm";
import { useMoveAction } from "./move-dialog";
import { addNote, applyFunnelWatching, createManualLead, isCrmLoaded, leadsOf, markRecordingSent, purgeLead, restoreLead, trashLead, useCrm } from "./store";
import { confirmDialog, Modal, toast } from "./ui";
import type { CrmLead, Lane, LeadNote, Pipeline } from "./types";

const DAY = 86_400_000;
const REFRESH_MS = 30_000;
const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;
const muted: React.CSSProperties = { fontSize: "0.72rem", color: "var(--text-muted)" };
const day = (at: number) => new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const whatsAppStyle: React.CSSProperties = { display: "block", textAlign: "center", fontSize: "0.76rem", fontWeight: 800, textDecoration: "none", borderRadius: 10, padding: "0.45rem", background: "#25D366", color: "#062b14" };
const PERIODS = [{ key: "all", label: "All time", days: 0 }, { key: "1", label: "Last 24 hours", days: 1 }, { key: "7", label: "Last 7 days", days: 7 }, { key: "30", label: "Last 30 days", days: 30 }];

const eventOf = (l: CrmLead) => l.sourceMeta?.eventId ?? "";

function matches(l: CrmLead, q: string): boolean {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  const digits = t.replace(/\D/g, "");
  return [l.name, l.email, l.phone].some((v) => v.toLowerCase().includes(t)) || (digits.length >= 3 && l.phone.replace(/\D/g, "").includes(digits));
}

/** The funnels' watch data: read on open, every 30 seconds while the tab is visible, and when you come back to it. */
function useWatching(leadCount: number): { data: CrmWatching | null; failed: boolean } {
  const [data, setData] = useState<CrmWatching | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () => {
      void fetch("/api/funnel-crm/watch", { cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<CrmWatching>) : Promise.reject(new Error(String(r.status)))))
        .then((d) => { if (alive) { setData(d); setFailed(false); } })
        .catch(() => { if (alive) setFailed(true); });
    };
    load();
    const again = () => { if (!document.hidden) load(); };
    const timer = window.setInterval(again, REFRESH_MS);
    document.addEventListener("visibilitychange", again);
    return () => { alive = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", again); };
  }, [leadCount]);
  return { data, failed };
}

export function FunnelBoard({ pipeline }: { pipeline: Pipeline }) {
  const db = useCrm();
  const now = useNow();
  const ready = isCrmLoaded();
  const { move, dialog } = useMoveAction();
  const [query, setQuery] = useState("");
  const [funnel, setFunnel] = useState("");
  const [source, setSource] = useState("");
  const [period, setPeriod] = useState("all");
  const [openId, setOpenId] = useState("");
  const [adding, setAdding] = useState(false);
  const [dragId, setDragId] = useState("");
  const [overLane, setOverLane] = useState("");
  const [binOpen, setBinOpen] = useState(false);

  const lanes = useMemo(() => db.lanes.filter((l) => l.pipelineId === pipeline.id).sort((a, b) => a.sortOrder - b.sortOrder), [db.lanes, pipeline.id]);
  const all = useMemo(() => leadsOf(db, pipeline.id), [db, pipeline.id]);
  const { data, failed } = useWatching(all.length);

  useEffect(() => {
    if (ready && data) applyFunnelWatching(Object.fromEntries(Object.entries(data.leads).map(([id, w]) => [id, w.percent])));
  }, [ready, data, all]);

  const percentOf = (l: CrmLead) => data?.leads[eventOf(l)]?.percent ?? 0;
  const days = PERIODS.find((p) => p.key === period)!.days;
  const filtered = all.filter((l) => (!funnel || l.sourceMeta?.funnelId === funnel) && (!source || sourceOf(l) === source) && (!days || !now || l.createdAt >= now - days * DAY));
  const shown = filtered.filter((l) => matches(l, query));
  const clickedOf = (l: CrmLead) => !!data?.leads[eventOf(l)]?.clicked;
  const counts = countsOf(filtered, percentOf, clickedOf);
  const sources = [...new Set(all.map(sourceOf))].sort();
  const open = all.find((l) => l.id === openId) ?? null;
  const notesOf = (id: string) => db.notes.filter((n) => n.leadId === id);
  const noTracking = !!data && !data.funnels.some((f) => f.tracking);

  const binned = db.trash.filter((l) => l.pipelineId === pipeline.id);
  const bin = (id: string) => {
    trashLead(id);
    if (openId === id) setOpenId("");
    toast("Moved to the trash bin. You can restore it from there.", "success");
  };
  // The demo link to send: the lead's own funnel, or the only funnel that has one.
  const recordingOf = (l: CrmLead): string => {
    const live = data?.funnels.filter((f) => f.recording) ?? [];
    const path = (live.find((f) => f.id === l.sourceMeta?.funnelId) ?? (live.length === 1 ? live[0] : undefined))?.recording ?? "";
    return personalLink(path.startsWith("/") ? `${window.location.origin}${path}` : path, eventOf(l) || undefined);
  };
  const exportCsv = () => {
    const csv = leadsCsv(shown, {
      stage: (l) => lanes.find((x) => x.id === l.laneId)?.name ?? "",
      funnel: (l) => data?.funnels.find((f) => f.id === l.sourceMeta?.funnelId)?.name ?? "",
      percent: percentOf,
      clicked: clickedOf,
    });
    // The leading mark makes Excel read the file as UTF-8.
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "funnel-leads.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const drop = (laneId: string) => {
    if (dragId) move({ leadIds: [dragId], toLaneId: laneId });
    setDragId("");
    setOverLane("");
  };

  const stats = [
    { label: "Sign-ups", value: counts.signups, note: "Opted in" },
    { label: "Joined demo", value: counts.joined, note: `${share(counts.joined, counts.signups)}% of sign-ups` },
    { label: "Watched 50%", value: counts.half, note: `${share(counts.half, counts.joined)}% of joined` },
    { label: "Watched full", value: counts.full, note: `${share(counts.full, counts.joined)}% of joined` },
    { label: "Button clicks", value: counts.clicks, note: `${share(counts.clicks, counts.signups)}% of sign-ups` },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.7rem", flexWrap: "wrap" }}>
        <Link href="/apps" className="btn-ghost" style={{ fontSize: "0.78rem", textDecoration: "none" }}>← Apps</Link>
        <h1 style={{ fontSize: "1.1rem", fontWeight: 800, flex: 1, margin: 0 }}>{pipeline.name}</h1>
        <Link href={`/pipeline/${pipeline.id}`} className="btn-ghost" style={{ fontSize: "0.76rem", textDecoration: "none" }} title="Add stages, automations and the AI agent">Stages and automations</Link>
        <button type="button" className="btn-primary" style={{ fontSize: "0.8rem" }} onClick={() => setAdding(true)}>+ Add lead</button>
      </div>

      <FunnelTabs on="leads" />

      <dl style={{ display: "flex", flexWrap: "wrap", gap: "1.6rem", margin: 0, padding: "0.75rem 1rem", border: "1px solid var(--border)", borderRadius: 16, background: "var(--bg-panel)" }}>
        {stats.map((s) => (
          <div key={s.label}>
            <dt style={{ ...muted, textTransform: "uppercase", fontWeight: 700 }}>{s.label}</dt>
            <dd style={{ margin: 0, display: "flex", gap: 6, alignItems: "baseline" }}><b style={{ fontSize: "1.35rem" }}>{s.value}</b><span style={muted}>{s.note}</span></dd>
          </div>
        ))}
      </dl>

      <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", alignItems: "center" }}>
        <input className="input" style={{ maxWidth: 300, flex: "1 1 200px" }} type="search" placeholder="Search name, phone or email" aria-label="Search leads" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select className="input" style={{ width: "auto" }} aria-label="Funnel" value={funnel} onChange={(e) => setFunnel(e.target.value)}>
          <option value="">All funnels</option>
          {data?.funnels.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
        <select className="input" style={{ width: "auto" }} aria-label="Source" value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">All sources</option>
          {sources.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className="input" style={{ width: "auto" }} aria-label="Signed up" value={period} onChange={(e) => setPeriod(e.target.value)}>
          {PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
        <span style={muted}>{shown.length} of {all.length} leads</span>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn-secondary" style={{ fontSize: "0.76rem" }} disabled={!shown.length} onClick={exportCsv}>Export CSV</button>
        <button
          type="button"
          className="btn-secondary"
          style={{ fontSize: "0.76rem", borderStyle: "dashed" }}
          title="Drag a card here, or open to view"
          onClick={() => setBinOpen(true)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); if (dragId) bin(dragId); setDragId(""); setOverLane(""); }}
        >
          🗑 Trash bin ({binned.length})
        </button>
      </div>

      {failed || data?.watchError ? <p role="alert" style={{ margin: 0, fontSize: "0.8rem", color: "#F59E0B" }}>⚠ {data?.watchError || "Watch data could not be loaded. Leads are still listed."}</p> : null}
      {noTracking ? <p role="note" style={{ ...muted, margin: 0 }}>Video tracking is off on every funnel. Turn it on in a funnel&apos;s <Link href="/website-builder" style={{ color: "var(--accent)" }}>Publish</Link> dialog to see how much people watch.</p> : null}

      <div style={{ display: "flex", gap: "0.8rem", overflowX: "auto", paddingBottom: "0.75rem", alignItems: "flex-start" }}>
        {lanes.map((lane) => {
          const inLane = shown.filter((l) => l.laneId === lane.id).sort((a, b) => b.createdAt - a.createdAt);
          return (
            <section
              key={lane.id}
              aria-label={`${lane.name} stage`}
              onDragOver={(e) => { e.preventDefault(); setOverLane(lane.id); }}
              onDrop={(e) => { e.preventDefault(); drop(lane.id); }}
              style={{ flex: "0 0 260px", background: tint(lane.color, 7), border: `1px solid ${overLane === lane.id && dragId ? lane.color : tint(lane.color, 35)}`, borderRadius: 16, display: "flex", flexDirection: "column", minHeight: 300, maxHeight: "calc(100vh - 300px)" }}
            >
              <header style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "center", padding: "0.65rem", borderBottom: `1px solid ${tint(lane.color, 22)}` }}>
                <b style={{ fontSize: "0.84rem", color: lane.color }}>{lane.name}</b>
                <span style={{ fontSize: "0.7rem", fontWeight: 700, padding: "0.1rem 0.5rem", borderRadius: 99, background: tint(lane.color, 22) }}>{inLane.length}</span>
              </header>
              <div style={{ padding: "0.55rem", display: "flex", flexDirection: "column", gap: "0.55rem", overflowY: "auto" }}>
                {inLane.map((l) => (
                  <Card key={l.id} lead={l} percent={percentOf(l)} clicked={clickedOf(l)} notes={notesOf(l.id).length} onOpen={() => setOpenId(l.id)} onDrag={setDragId} onBin={() => bin(l.id)} recording={percentOf(l) < 50 && lane.name === "Joined demo" ? recordingOf(l) : ""} />
                ))}
                {!inLane.length ? <p style={{ ...muted, textAlign: "center", padding: "2rem 0", margin: 0 }}>Drop here</p> : null}
              </div>
            </section>
          );
        })}
      </div>

      {open ? <Drawer lead={open} pipeline={pipeline} lanes={lanes} watch={data?.leads[eventOf(open)]} funnelName={data?.funnels.find((f) => f.id === open.sourceMeta?.funnelId)?.name} notes={notesOf(open.id)} onMove={(laneId) => move({ leadIds: [open.id], toLaneId: laneId })} onClose={() => setOpenId("")} onBin={() => bin(open.id)} recording={recordingOf(open)} /> : null}
      {binOpen ? <TrashBin leads={binned} onClose={() => setBinOpen(false)} /> : null}
      {adding ? <AddLead pipelineId={pipeline.id} onClose={() => setAdding(false)} /> : null}
      {dialog}
    </div>
  );
}

function Progress({ percent }: { percent: number }) {
  if (!percent) return <p style={{ ...muted, margin: 0 }}>Not watched yet</p>;
  const full = percent >= FULL_AT;
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.72rem", fontWeight: 700 }}>
        <span style={{ color: full ? "#22C55E" : "#F43F5E" }}>{full ? "Watched till the end" : "Left the demo"}</span><span>{percent}%</span>
      </div>
      <div role="progressbar" aria-label="Watched" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} style={{ height: 4, borderRadius: 4, background: "var(--border)", marginTop: 3 }}>
        <div style={{ width: `${percent}%`, height: "100%", borderRadius: 4, background: full ? "#22C55E" : "var(--accent)" }} />
      </div>
    </div>
  );
}

function WhatsApp({ lead, message }: { lead: CrmLead; message: string }) {
  const href = whatsAppLink(lead.phone, message);
  if (!href || lead.doNotContact) return <p style={{ ...muted, margin: 0, textAlign: "center" }}>{lead.doNotContact ? "Marked do not contact" : "No phone number"}</p>;
  return <a href={href} target="_blank" rel="noopener noreferrer" style={whatsAppStyle}>Send on WhatsApp</a>;
}

/** Opens WhatsApp with the demo link and moves the card to "Recording sent". */
function SendRecording({ lead, message }: { lead: CrmLead; message: string }) {
  const href = whatsAppLink(lead.phone, message);
  if (!href || lead.doNotContact) return null;
  return <a href={href} target="_blank" rel="noopener noreferrer" className="btn-secondary" style={{ fontSize: "0.74rem", textAlign: "center", textDecoration: "none" }} onClick={() => markRecordingSent(lead.id)}>Send recording</a>;
}

function Card({ lead, percent, clicked, notes, onOpen, onDrag, onBin, recording }: { lead: CrmLead; percent: number; clicked: boolean; notes: number; onOpen: () => void; onDrag: (id: string) => void; onBin: () => void; recording: string }) {
  return (
    <article
      draggable
      onDragStart={(e) => { onDrag(lead.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", lead.id); }}
      onDragEnd={() => onDrag("")}
      style={{ border: "1px solid var(--border)", borderRadius: 14, padding: "0.65rem 0.7rem", background: "var(--bg-elevated)", cursor: "grab", display: "flex", flexDirection: "column", gap: 7 }}
    >
      <div style={{ position: "relative", paddingRight: 20 }}>
        <button type="button" className="btn-ghost" aria-label={`Move ${lead.name} to the trash bin`} title="Move to trash" onClick={onBin} style={{ position: "absolute", right: -4, top: -4, padding: "0 0.3rem", fontSize: "0.9rem" }}>×</button>
        <button type="button" onClick={onOpen} style={{ all: "unset", cursor: "pointer", fontWeight: 800, fontSize: "0.84rem", overflowWrap: "anywhere" }}>{lead.name}</button>
        <div style={muted}>{day(lead.createdAt)}</div>
      </div>
      <div style={{ ...muted, overflowWrap: "anywhere" }}>
        {lead.phone ? <div>{lead.phone}</div> : null}
        {lead.email ? <div>{lead.email}</div> : null}
      </div>
      <Progress percent={percent} />
      {clicked ? <span style={{ fontSize: "0.74rem", fontWeight: 700 }}>Clicked your button</span> : null}
      <span className="badge badge-neutral" style={{ fontSize: "0.62rem", alignSelf: "flex-start" }}>{sourceOf(lead)}</span>
      <WhatsApp lead={lead} message={greeting(lead.name)} />
      {recording ? <SendRecording lead={lead} message={recordingMessage(lead.name, recording)} /> : null}
      <button type="button" className="btn-ghost" style={{ fontSize: "0.72rem" }} onClick={onOpen}>{notes ? `Notes (${notes})` : "Add note"}</button>
    </article>
  );
}

const section: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 6 };
const heading: React.CSSProperties = { fontSize: "0.8rem", fontWeight: 800, margin: 0 };

function Rows({ rows }: { rows: [string, string][] }) {
  return (
    <dl style={{ display: "grid", gridTemplateColumns: "minmax(90px, 150px) 1fr", gap: "4px 10px", margin: 0, fontSize: "0.8rem" }}>
      {rows.flatMap(([k, v], i) => [<dt key={`k${i}`} style={{ color: "var(--text-muted)" }}>{k}</dt>, <dd key={`v${i}`} style={{ margin: 0, overflowWrap: "anywhere" }}>{v || "–"}</dd>])}
    </dl>
  );
}

function Drawer({ lead, pipeline, lanes, watch, funnelName, notes, onMove, onClose, onBin, recording }: {
  lead: CrmLead; pipeline: Pipeline; lanes: Lane[]; watch: CrmWatching["leads"][string] | undefined; funnelName: string | undefined;
  notes: LeadNote[]; onMove: (laneId: string) => void; onClose: () => void; onBin: () => void; recording: string;
}) {
  const [note, setNote] = useState("");
  const [message, setMessage] = useState(() => greeting(lead.name));
  const touch = lead.sourceMeta?.attribution?.lastTouch ?? lead.sourceMeta?.attribution?.firstTouch;
  const answers = [...lead.formSnapshot].sort((a, b) => a.order - b.order);

  return (
    <Modal title={lead.name} subtitle={`Signed up ${day(lead.createdAt)}`} onClose={onClose} width={620}>
      <div style={{ display: "flex", flexDirection: "column", gap: "1.1rem" }}>
        <div style={section}>
          <Rows rows={[["Phone", lead.phone], ["Email", lead.email]]} />
          <label style={{ fontSize: "0.8rem", display: "flex", gap: 8, alignItems: "center" }}>Stage
            <select className="input" style={{ width: "auto" }} value={lead.laneId} onChange={(e) => onMove(e.target.value)}>
              {lanes.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
        </div>

        <div style={section}>
          <h3 style={heading}>Form answers</h3>
          {answers.length ? <Rows rows={answers.map((a) => [a.question, a.answer])} /> : <p style={{ ...muted, margin: 0 }}>No form answers.</p>}
        </div>

        <div style={section}>
          <h3 style={heading}>Where they came from</h3>
          <Rows rows={[
            ["Source", sourceOf(lead)], ["Funnel", funnelName ?? ""], ["Campaign", touch?.utm_campaign ?? ""], ["Ad", touch?.utm_content ?? ""],
            ["Keyword or audience", touch?.utm_term ?? ""], ["Page", lead.sourceMeta?.url?.split("?")[0] ?? ""],
          ]} />
        </div>

        <div style={section}>
          <h3 style={heading}>Video watched</h3>
          {watch?.videos.length ? watch.videos.map((v) => (
            <div key={v.label}>
              <div style={{ ...muted, marginBottom: 3 }}>{v.label}: {v.percent}% watched</div>
              <WatchBar parts={v.parts} label={`${v.label}: ${v.percent}% watched`} />
            </div>
          )) : <p style={{ ...muted, margin: 0 }}>Nothing recorded. They have not watched, or watched on another device or browser.</p>}
        </div>

        <div style={section}>
          <h3 style={heading}>WhatsApp message</h3>
          <textarea className="input" rows={3} aria-label="WhatsApp message" value={message} onChange={(e) => setMessage(e.target.value)} />
          <WhatsApp lead={lead} message={message} />
        </div>

        <div style={section}>
          <h3 style={heading}>Recording</h3>
          {recording ? (
            <>
              <p style={{ ...muted, margin: 0, overflowWrap: "anywhere" }}>{recording}</p>
              <SendRecording lead={lead} message={recordingMessage(lead.name, recording)} />
              <p style={{ ...muted, margin: 0 }}>Moves the card to Recording sent. This link is theirs: if they forward it, that viewing counts as them.</p>
            </>
          ) : <p style={{ ...muted, margin: 0 }}>Publish the funnel with a video to get a link you can send.</p>}
        </div>

        <form style={section} onSubmit={(e) => { e.preventDefault(); if (!note.trim()) return; addNote(lead.id, note); setNote(""); }}>
          <h3 style={heading}>Notes</h3>
          {notes.map((n) => <p key={n.id} style={{ margin: 0, fontSize: "0.8rem", overflowWrap: "anywhere" }}><span style={muted}>{day(n.createdAt)} · {n.authorName}: </span>{n.body}</p>)}
          <textarea className="input" rows={2} aria-label="New note" placeholder="Write a note" value={note} onChange={(e) => setNote(e.target.value)} />
          <button type="submit" className="btn-secondary" style={{ fontSize: "0.76rem", alignSelf: "flex-start" }} disabled={!note.trim()}>Save note</button>
        </form>

        <Link href={`/pipeline/${pipeline.id}?lead=${lead.id}`} style={{ fontSize: "0.76rem", color: "var(--accent)" }}>Open the full record (calls, tasks, history)</Link>
        <button type="button" className="btn-ghost" style={{ fontSize: "0.76rem", alignSelf: "flex-start", color: "#F43F5E" }} onClick={onBin}>Move to trash</button>
      </div>
    </Modal>
  );
}

function TrashBin({ leads, onClose }: { leads: CrmLead[]; onClose: () => void }) {
  const remove = async (l: CrmLead) => {
    if (!(await confirmDialog(`Delete ${l.name} for good? Their details, notes and history are removed. This can't be undone.`, { title: "Delete for good", confirmLabel: "Delete" }))) return;
    const eventId = purgeLead(l.id);
    if (!eventId) return;
    const ok = await fetch("/api/funnel-crm/watch", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ eventIds: [eventId] }) }).then((r) => r.ok).catch(() => false);
    if (!ok) toast("Lead deleted. Its link to watch data could not be removed now; it expires within 180 days.", "warn");
  };
  return (
    <Modal title="Trash bin" subtitle="Binned leads are left out of the board and the counts." onClose={onClose} width={560}>
      {!leads.length ? <p style={{ ...muted, margin: 0 }}>The trash bin is empty.</p> : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          {leads.map((l) => (
            <li key={l.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontSize: "0.82rem" }}>
              <span style={{ flex: "1 1 200px", overflowWrap: "anywhere" }}><b>{l.name}</b> <span style={muted}>{[l.phone, l.email].filter(Boolean).join(" · ")}</span></span>
              <button type="button" className="btn-secondary" style={{ fontSize: "0.74rem" }} onClick={() => restoreLead(l.id)}>Restore</button>
              <button type="button" className="btn-ghost" style={{ fontSize: "0.74rem", color: "#F43F5E" }} onClick={() => void remove(l)}>Delete for good</button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

function AddLead({ pipelineId, onClose }: { pipelineId: string; onClose: () => void }) {
  const [form, setForm] = useState({ name: "", phone: "", email: "" });
  const field = (key: keyof typeof form, label: string, type: string) => (
    <label style={{ fontSize: "0.8rem", fontWeight: 700, display: "flex", flexDirection: "column", gap: 4 }}>{label}
      <input className="input" type={type} value={form[key]} required={key === "name"} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </label>
  );
  return (
    <Modal title="Add lead" onClose={onClose} width={440} persistent>
      <form
        style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!form.name.trim() || (!form.phone.trim() && !form.email.trim())) { toast("Add a name and a phone number or email.", "warn"); return; }
          if (!createManualLead({ pipelineId, ...form, consentSource: "manual", consentGranted: false })) { toast("That lead could not be added.", "error"); return; }
          toast(`${form.name.trim()} added.`, "success");
          onClose();
        }}
      >
        {field("name", "Name", "text")}
        {field("phone", "Phone (with country code)", "tel")}
        {field("email", "Email", "email")}
        <button type="submit" className="btn-primary">Add lead</button>
      </form>
    </Modal>
  );
}
