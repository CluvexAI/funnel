"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IcpWizard } from "./icp-wizard";
import { ScheduleDialog } from "./schedule-dialog";
import { describeSchedule } from "@/lib/outreach/schedule";
import { LINKEDIN_DAILY, MAX_LI_ACCOUNTS, launchProblems, type Rules, type Step } from "@/lib/outreach/model";
import { render, variablesFor } from "@/lib/outreach/template";
import { hint, lab, row, type Act, type Snap } from "./api";
import { addStepAt, nextStepId, normalize, removeStepKeepFlow, type Slot } from "./canvas-model";
import { FlowCanvas, KINDS, KindIcon, summary } from "./flow";
import { StepEditor } from "./step-editor";
import { LiAccountDialog } from "./li-account-dialog";
import { ImportFileDialog } from "./import-file-dialog";
import { confirmDialog } from "@/components/ui/dialogs";

export type Draft = { id?: string; name: string; steps: Step[]; listIds: string[]; senderIds: string[]; liAccountIds?: string[]; icpId?: string; scheduleId?: string; folderId?: string; trigger?: { kind: "search"; searchId: string; listId?: string } | null; rules: Rules };
const STEPS = ["Sequence", "Recipients", "Sending options", "Review"] as const;
const SKIPS = [["invalid", "Invalid"], ["risky", "Risky"], ["catch_all", "Catch-all domain"], ["unknown", "Not checked"], ["guessed", "Guessed (not confirmed)"]] as const;
const PALETTE: Step["type"][] = ["email", "linkedin", "condition", "delay", "goal"];
const ACTION_LABEL: Record<string, string> = { "view-profile": "View profile", "like-post": "Like a recent post", follow: "Follow", connect: "Send connection request", message: "Send a message", endorse: "Endorse a skill" };

const newStep = (type: Step["type"], id: string): Step => {
  if (type === "email") return { id, type, subject: "", body: "\n\n{{unsubscribe}}" };
  if (type === "linkedin") return { id, type, note: "" };
  if (type === "delay") return { id, type, days: 2, hours: 0 };
  if (type === "condition") return { id, type, waitDays: 3 };
  return { id, type: "goal", goal: "warm" };
};

const dialog: React.CSSProperties = { position: "fixed", inset: 0, zIndex: 80, background: "rgba(15,23,42,.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 };
const sheet: React.CSSProperties = { background: "var(--bg-panel)", borderRadius: 14, width: "min(760px, 100%)", maxHeight: "88vh", overflowY: "auto", padding: 18, boxShadow: "0 20px 50px rgba(0,0,0,.35)" };

export function CampaignWizard({ snap, act, initial, onClose }: { snap: Snap; act: Act; initial: Draft; onClose: (note?: string) => void }) {
  const [draft, setDraft] = useState<Draft>({ ...initial, liAccountIds: initial.liAccountIds ?? [], steps: normalize(initial.steps) });
  const bodyRef = useRef<HTMLDivElement>(null);
  const scrollBody = (top: number) => bodyRef.current?.scrollBy({ top, behavior: "smooth" });
  const [addAccount, setAddAccount] = useState(false);
  const [defineIcp, setDefineIcp] = useState(false);
  const [newSchedule, setNewSchedule] = useState(false);
  const [importing, setImporting] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const peopleSearches = useMemo(() => snap.searches.filter((s) => s.kind === "people").map((s) => ({ id: s.id, name: s.name, count: counts[s.id] })), [snap.searches, counts]);
  useEffect(() => { if (snap.searches.some((s) => s.kind === "people")) void act({ action: "liSearchCounts" }).then((r) => { if (r.ok) setCounts(r.data.counts as Record<string, number>); }); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap.searches.length]);
  const [stepNo, setStepNo] = useState(0);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [editing, setEditing] = useState("");
  const [preview, setPreview] = useState(false);
  const [msg, setMsg] = useState("");
  // What was last saved (or opened), so leaving only asks "discard changes?" when something actually changed.
  const clean = useRef(JSON.stringify({ n: initial.name, s: normalize(initial.steps), l: initial.listIds.filter((x) => x !== initial.trigger?.listId), m: initial.senderIds, a: initial.liAccountIds ?? [], p: initial.icpId ?? "", z: initial.scheduleId ?? "", t: initial.trigger?.searchId ?? null, r: initial.rules }));
  const sig = (d: Draft) => JSON.stringify({ n: d.name, s: d.steps, l: d.listIds.filter((x) => x !== d.trigger?.listId), m: d.senderIds, a: d.liAccountIds ?? [], p: d.icpId ?? "", z: d.scheduleId ?? "", t: d.trigger?.searchId ?? null, r: d.rules });
  const dirty = sig(draft) !== clean.current;
  const leave = async () => { if (!dirty || (await confirmDialog("Go back to your campaigns? Changes you haven't saved will be lost."))) onClose(); };
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));
  useEffect(() => {
    const saved = snap.campaigns.find((x) => x.id === draft.id);
    if (saved?.trigger && JSON.stringify(saved.trigger) !== JSON.stringify(draft.trigger)) setDraft((d) => ({ ...d, trigger: saved.trigger, listIds: saved.listIds }));
  }, [snap.campaigns, draft.id, draft.trigger]);
  const rule = <K extends keyof Rules>(k: K, v: Rules[K]) => setDraft((d) => ({ ...d, rules: { ...d.rules, [k]: v } }));

  const hasEmail = draft.steps.some((s) => s.type === "email");
  const liActions = [...new Set(draft.steps.filter((s) => s.type === "linkedin" && s.action).map((s) => s.action!))];
  const hasLinkedin = draft.steps.some((s) => s.type === "linkedin");
  const problems = useMemo(() => {
    const p = launchProblems({ steps: draft.steps, listIds: draft.listIds, senderIds: draft.senderIds, liAccountIds: draft.liAccountIds, icpId: draft.icpId }, snap.senders, undefined, snap.liAccounts, snap.icps.map((i) => i.id));
    return draft.name.trim() ? p : ["Name the campaign.", ...p];
  }, [draft, snap.senders, snap.liAccounts, snap.icps]);

  // What each page still needs before Next
  const needs = [
    [!draft.steps.length && "Add at least one step from the panel on the right.", !draft.listIds.length && !draft.trigger && "Choose the list, LinkedIn search or file to send to."].filter(Boolean) as string[],
    draft.listIds.length || draft.trigger ? [] : ["Pick at least one list or a LinkedIn search."],
    [...(hasLinkedin && !(draft.liAccountIds ?? []).some((id) => snap.liAccounts.some((a) => a.id === id && !a.paused)) ? ["Pick a LinkedIn account for the LinkedIn steps."] : [])],
    problems,
  ];
  const done = [!needs[0].length && draft.steps.every((s) => !(s.type === "email" && !s.subject) && !(s.type === "linkedin" && !s.action) && !(s.type === "condition" && !s.condition)), !needs[1].length, !needs[2].length, false];

  async function save(): Promise<string | null> {
    setBusy(true);
    const r = await act({ action: "saveCampaign", id: draft.id, campaign: { name: draft.name, steps: draft.steps, listIds: draft.listIds, senderIds: draft.senderIds, liAccountIds: draft.liAccountIds, icpId: draft.icpId ?? "", scheduleId: draft.scheduleId ?? "", folderId: draft.folderId ?? "", trigger: draft.trigger ? { kind: "search", searchId: draft.trigger.searchId } : null, rules: draft.rules } });
    setBusy(false);
    if (!r.ok) { setMsg(r.error); return null; }
    const id = typeof r.data.id === "string" ? r.data.id : draft.id ?? null;
    if (id) set({ id });
    clean.current = sig({ ...draft, id: id ?? undefined });
    setMsg("Saved.");
    return id;
  }
  async function next() {
    if (stepNo < 3) { if (needs[stepNo].length) { setMsg(needs[stepNo][0]); return; } setMsg(""); setStepNo(stepNo + 1); return; }
    if (problems.length) { setMsg(problems[0]); return; }
    const id = await save();
    if (!id) return;
    setBusy(true);
    const r = await act({ action: "launch", id });
    setBusy(false);
    if (!r.ok) { setMsg(r.error); return; }
    onClose(`Launched "${draft.name}": ${r.data.enrolled} prospects entered the sequence.`);
  }

  const addNode = (type: Step["type"]) => {
    const made = newStep(type, nextStepId(draft.steps));
    set({ steps: addStepAt(draft.steps, slot, made) });
    setSlot(null);
    setEditing(made.id);
  };
  const patch = (id: string, p: Partial<Step>) => setDraft((d) => ({ ...d, steps: d.steps.map((s) => (s.id === id ? { ...s, ...p } : s)) }));
  const editingStep = draft.steps.find((s) => s.id === editing);
  const listId = draft.listIds[0] ?? "";

  const sample = snap.prospects.find((p) => draft.listIds.includes(p.listId)) ?? snap.prospects[0];
  const vars = variablesFor(sample ? { ...sample } : { firstName: "Sam", lastName: "Sample", company: "Sample Co", title: "Owner", domain: "example.com", icebreaker: "" }, snap.senders.find((s) => draft.senderIds.includes(s.id))?.fromName ?? "");

  const ui = (
    <div role="dialog" aria-label="Campaign builder" style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0, height: "100dvh", zIndex: 1000, background: "var(--bg-base, #F1F4F9)", color: "var(--text-primary, inherit)", display: "flex", flexDirection: "column" }}>
      <style>{`
        .cx-scroll, .cx-sheet { scrollbar-width: auto; scrollbar-color: #0B0B0F #CBD5E1; }
        .cx-scroll::-webkit-scrollbar, .cx-sheet::-webkit-scrollbar { width: 16px; height: 16px; }
        .cx-scroll::-webkit-scrollbar-track, .cx-sheet::-webkit-scrollbar-track { background: #CBD5E1; }
        .cx-scroll::-webkit-scrollbar-thumb, .cx-sheet::-webkit-scrollbar-thumb { background: #0B0B0F; border-radius: 10px; border: 3px solid #CBD5E1; min-height: 48px; }
        .cx-scroll::-webkit-scrollbar-thumb:hover, .cx-sheet::-webkit-scrollbar-thumb:hover { background: #000; }
        .cx-scroll::-webkit-scrollbar-corner { background: #CBD5E1; }
      `}</style>
      <header style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 20px", background: "var(--bg-panel)", borderBottom: "1px solid var(--border)", flexWrap: "wrap" }}>
        <button className="btn btn-ghost" aria-label="Back to campaigns" title="Back to campaigns" onClick={leave}>← <span style={{ fontSize: "0.82rem", marginLeft: 4 }}>Back to campaigns</span></button>
        <input aria-label="Campaign name" value={draft.name} onChange={(e) => set({ name: e.target.value })} style={{ border: 0, background: "none", fontWeight: 700, fontSize: "0.9rem", minWidth: 220, color: "inherit" }} />
        <nav aria-label="Steps" style={{ display: "flex", alignItems: "center", gap: 6, margin: "0 auto" }}>
          {STEPS.map((label, i) => {
            const current = i === stepNo, ok = done[i] && i < stepNo;
            return (
              <span key={label} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <button onClick={() => { if (i <= stepNo || needs.slice(0, i).every((n) => !n.length)) setStepNo(i); }} aria-current={current ? "step" : undefined} style={{ border: 0, background: "none", display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer", color: current ? "inherit" : "var(--text-muted)", fontSize: "0.8rem", fontWeight: current ? 700 : 500 }}>
                  <span style={{ width: 30, height: 30, borderRadius: 30, display: "inline-flex", alignItems: "center", justifyContent: "center", background: ok ? "#65A30D" : current ? "var(--accent)" : "var(--bg-hover, rgba(127,127,127,.18))", color: ok || current ? "#fff" : "inherit", fontWeight: 700 }}>{ok ? "✓" : i + 1}</span>{label}
                </button>
                {i < STEPS.length - 1 ? <span aria-hidden style={{ width: 28, borderTop: `2px solid ${ok ? "#65A30D" : "var(--border)"}` }} /> : null}
              </span>
            );
          })}
        </nav>
        <span style={row}>
          <button className="btn btn-secondary" disabled={busy} onClick={save}>Save</button>
          <button className="btn btn-secondary" disabled={!draft.steps.length} onClick={() => setPreview(true)}>Preview messages</button>
          {stepNo > 0 ? <button className="btn btn-secondary" disabled={busy} onClick={() => { setMsg(""); setStepNo(stepNo - 1); }}>← Back</button> : null}
          <button className="btn btn-primary" disabled={busy} onClick={next}>{stepNo === 3 ? "Launch" : "Next →"}</button>
        </span>
      </header>
      {msg ? <p role="status" style={{ ...hint, margin: "6px 20px", color: "var(--text-primary)" }}>{msg}</p> : null}

      <div ref={bodyRef} className="cx-scroll"
        onPointerDown={(e) => {
          // On the Sequence page, dragging any empty area moves the page around (like grabbing the workflow).
          if (stepNo !== 0 || e.button !== 0 || (e.target as HTMLElement).closest("button,input,select,textarea,a,label,[role=button],[role=option],[role=listbox],[role=dialog],details,[title]")) return;
          const el = bodyRef.current;
          if (!el) return;
          let lx = e.clientX, ly = e.clientY;
          el.style.cursor = "grabbing";
          const move = (m: PointerEvent) => { el.scrollBy({ left: lx - m.clientX, top: ly - m.clientY }); lx = m.clientX; ly = m.clientY; };
          const up = () => { el.style.cursor = ""; window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
          window.addEventListener("pointermove", move);
          window.addEventListener("pointerup", up);
        }}
        style={{ flex: 1, minHeight: 0, overflowX: "auto", overflowY: "scroll", position: "relative", cursor: stepNo === 0 ? "grab" : undefined }}>
        {stepNo === 0 ? (
          <div style={{ padding: "24px 110px 60px 20px", minHeight: "100%" }}>
            <div style={{ textAlign: "center", marginBottom: 26 }}>
              <h1 style={{ fontSize: "1.3rem", margin: 0 }}>Automate your outreach</h1>
              <p style={hint}>Build a sequence of steps you want your campaign to follow. Click a step to edit it; use the + under a step to choose where the next one goes.</p>
            </div>
            {!draft.steps.length ? (
              <div style={{ maxWidth: 760, margin: "0 auto 24px" }}>
                <div style={lab}>Start from a template</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 8 }}>
                  {snap.starters.map((t) => <button key={t.id} className="card" style={{ textAlign: "left", cursor: "pointer" }} onClick={() => set({ steps: normalize(t.steps.map((x) => ({ ...x }))), name: draft.name.startsWith("Draft (") ? t.name : draft.name })}><strong>{t.name}</strong><p style={hint}>{t.summary}</p></button>)}
                </div>
              </div>
            ) : null}
            {draft.steps.length ? (
              <div style={{ ...row, justifyContent: "center", marginBottom: 10 }}>
                <span style={hint}>Drag a step to move it, or drag the background to move around.</span>
                <button className="btn btn-secondary" disabled={!draft.steps.some((st) => st.x !== undefined)} onClick={() => setDraft((d) => ({ ...d, steps: d.steps.map((st) => ({ ...st, x: undefined, y: undefined })) }))}>Auto-arrange</button>
              </div>
            ) : null}
            <div style={{ overflowX: "auto" }}>
              <FlowCanvas steps={draft.steps} lists={snap.lists} listId={listId} searches={peopleSearches} searchId={draft.trigger?.searchId ?? ""} onSearch={(id) => set({ trigger: { kind: "search", searchId: id }, listIds: draft.listIds.filter((x) => x !== draft.trigger?.listId) })} onImport={() => setImporting(true)}
                onList={(id) => set({ trigger: null, listIds: id ? [id, ...draft.listIds.filter((x) => x !== id && x !== draft.trigger?.listId)] : [] })} onCreateList={async (name) => { const r = await act({ action: "createList", name }); return r.ok && typeof r.data.id === "string" ? r.data.id : null; }} slot={slot} onSlot={setSlot} onOpen={setEditing}
                onMove={(id, x, y) => setDraft((d) => ({ ...d, steps: d.steps.map((st) => (st.id === id ? { ...st, x: Math.round(x), y: Math.round(y) } : st)) }))}
                onMoveMany={(to) => setDraft((d) => ({ ...d, steps: d.steps.map((st) => (to[st.id] ? { ...st, x: Math.round(to[st.id].x), y: Math.round(to[st.id].y) } : st)) }))}
                onToggleAB={(id) => { const s = draft.steps.find((x) => x.id === id); if (s) patch(id, { variantB: s.variantB ? undefined : { subject: s.subject ?? "", body: s.body ?? "" } }); }} />
            </div>
            <aside aria-label="Add a step" style={{ position: "absolute", right: 14, top: 14, display: "grid", gap: 8 }}>
              {slot ? <div style={{ ...hint, width: 96, textAlign: "center", color: "var(--accent)" }}>Pick the step to add here</div> : null}
              {PALETTE.map((t) => (
                <button key={t} onClick={() => addNode(t)} aria-label={`Add ${KINDS[t].label}`} style={{ width: 96, padding: "12px 6px 8px", background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 12, cursor: "pointer", boxShadow: "0 1px 2px rgba(0,0,0,.08)" }}>
                  <span style={{ display: "inline-flex", width: 40, height: 40, borderRadius: 40, alignItems: "center", justifyContent: "center", background: KINDS[t].bubble }}><KindIcon type={t} size={20} /></span>
                  <div style={{ fontSize: "0.78rem", fontWeight: 600, marginTop: 4 }}>{KINDS[t].label}</div>
                </button>
              ))}
            </aside>
          </div>
        ) : null}

        {stepNo === 1 ? (
          <div style={{ maxWidth: 760, margin: "0 auto", padding: "28px 20px" }}>
            <h1 style={{ fontSize: "1.3rem", margin: "0 0 4px" }}>Who gets this campaign</h1>
            <p style={hint}>Everyone on the chosen lists joins, and people added to them later join automatically.</p>
            <div className="card">
              <div style={lab}>Lists</div>
              {snap.lists.map((l) => {
                const ready = hasEmail ? l.readyEmail : l.readyLinkedin;
                return <label key={l.id} style={{ display: "flex", gap: 8, alignItems: "center", padding: "4px 0" }}><input type="checkbox" checked={draft.listIds.includes(l.id)} onChange={(e) => set({ listIds: e.target.checked ? [...draft.listIds, l.id] : draft.listIds.filter((x) => x !== l.id) })} /> {l.name} <span style={hint}>({l.count} people · <span style={{ color: "#65A30D" }}>●</span> {ready} will be contacted · <span style={{ color: "#EAB308" }}>●</span> {l.count - ready} skipped)</span></label>;
              })}
              {!snap.lists.length ? <p style={hint}>Create a list under Prospects first.</p> : null}
            </div>
            <div className="card" style={{ marginTop: 12 }}>
              <label style={{ display: "block", fontWeight: 600 }}><input type="checkbox" checked={!!draft.rules.verifiedOnly} onChange={(e) => rule("verifiedOnly", e.target.checked)} /> Only send to verified emails (recommended)</label>
              <p style={{ ...hint, margin: "2px 0 10px 22px" }}>{draft.rules.verifiedOnly ? "Only people whose email came back valid in Verify emails get a message. Unverified, guessed, catch-all, risky and invalid emails are not eligible. Verify a list first, under Verify emails." : "Off: people are emailed unless their email matches one of the statuses ticked below."}</p>
              <div style={{ ...lab, opacity: draft.rules.verifiedOnly ? 0.5 : 1 }}>Skip people whose email is</div>
              {SKIPS.map(([k, label]) => <label key={k} style={{ display: "block", opacity: draft.rules.verifiedOnly ? 0.5 : 1 }}><input type="checkbox" disabled={draft.rules.verifiedOnly} checked={draft.rules.skipStatuses.includes(k)} onChange={(e) => rule("skipStatuses", e.target.checked ? [...draft.rules.skipStatuses, k] : draft.rules.skipStatuses.filter((x) => x !== k))} /> {label}</label>)}
              <label style={{ display: "block", marginTop: 8 }}><input type="checkbox" checked={draft.rules.skipDuplicates} onChange={(e) => rule("skipDuplicates", e.target.checked)} /> Skip people already in another running campaign</label>
              <label style={{ display: "block", marginTop: 4 }}>When a variable has no value: <select className="input" value={draft.rules.missing} onChange={(e) => rule("missing", e.target.value as Rules["missing"])}><option value="skip">skip that person</option><option value="blank">send with it blank</option></select></label>
              <p style={hint}>People with no recorded reason for contact, or on the do-not-contact list, are always skipped.</p>
            </div>
          </div>
        ) : null}

        {stepNo === 2 ? (
          <div style={{ maxWidth: 760, margin: "0 auto", padding: "28px 20px", display: "grid", gap: 12 }}>
            <h1 style={{ fontSize: "1.3rem", margin: 0 }}>Sending options</h1>
            {hasEmail ? (
              <div className="card">
                <div style={lab}>Send emails from (rotates between mailboxes)</div>
                {snap.senders.map((s) => <label key={s.id} style={{ display: "block" }}><input type="checkbox" checked={draft.senderIds.includes(s.id)} onChange={(e) => set({ senderIds: e.target.checked ? [...draft.senderIds, s.id] : draft.senderIds.filter((x) => x !== s.id) })} /> {s.label} ({s.dailyLimit}/day){s.paused ? " · paused" : ""}{s.connected ? "" : " · not connected (check it under Mailboxes)"}</label>)}
                {!snap.senders.length ? <p style={hint}>Connect a mailbox under Mailboxes.</p> : null}
                {!draft.senderIds.some((id) => snap.senders.some((s) => s.id === id && !s.paused && s.connected)) ? (
                  <p role="status" style={{ color: "#D97706", fontSize: "0.82rem", margin: "6px 0 0" }}>No connected mailbox is chosen yet. You can still go on to Review, but you can't launch until a mailbox is connected: Mailboxes, Add email account, then Check connection.</p>
                ) : null}
                <div style={{ ...row, marginTop: 8 }}>Emails per day <input className="input" type="number" min={1} aria-label="Daily limit" value={draft.rules.dailyLimit} onChange={(e) => rule("dailyLimit", Number(e.target.value))} style={{ width: 90 }} /> New people per day <input className="input" type="number" min={1} aria-label="New per day" value={draft.rules.newPerDay} onChange={(e) => rule("newPerDay", Number(e.target.value))} style={{ width: 90 }} /></div>
                <label style={{ display: "block", marginTop: 6 }}><input type="checkbox" checked={draft.rules.trackOpens} onChange={(e) => rule("trackOpens", e.target.checked)} /> Track opens (off by default: it can hurt deliverability and is unreliable)</label>
                <label style={{ display: "block" }}><input type="checkbox" checked={draft.rules.trackClicks} onChange={(e) => rule("trackClicks", e.target.checked)} /> Track link clicks</label>
              </div>
            ) : null}
            {hasLinkedin ? (
              <div className="card">
                <div style={lab}>Ideal customer profile (ICP)</div>
                <p style={hint}>Who this campaign is for. A campaign with LinkedIn steps cannot start without one.</p>
                <div style={{ ...row, marginBottom: 12 }}>
                  <select className="input" aria-label="Ideal customer profile" value={draft.icpId ?? ""} onChange={(e) => set({ icpId: e.target.value || undefined })} style={{ minWidth: 240 }}>
                    <option value="">Choose an ideal customer profile…</option>
                    {snap.icps.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                  </select>
                  <button className="btn btn-secondary" onClick={() => setDefineIcp(true)}>{snap.icps.length ? "+ New profile" : "Add your company"}</button>
                </div>
                <div style={lab}>LinkedIn accounts</div>
                <p style={hint}>Up to {MAX_LI_ACCOUNTS}. To-dos are handed to these accounts in turn, so no single account does more than its daily numbers.</p>
                {snap.liAccounts.map((a) => <label key={a.id} style={{ display: "block" }}><input type="checkbox" checked={(draft.liAccountIds ?? []).includes(a.id)} disabled={!(draft.liAccountIds ?? []).includes(a.id) && (draft.liAccountIds ?? []).length >= MAX_LI_ACCOUNTS} onChange={(e) => set({ liAccountIds: e.target.checked ? [...(draft.liAccountIds ?? []), a.id] : (draft.liAccountIds ?? []).filter((x) => x !== a.id) })} /> {a.name} <span style={hint}>{a.paused ? "paused" : a.url.replace("https://www.linkedin.com/in/", "")}</span></label>)}
                <button className="btn btn-secondary" style={{ margin: "6px 0 12px" }} onClick={() => setAddAccount(true)}>+ Add LinkedIn account</button>
                <div style={lab}>LinkedIn steps, automatically scheduled</div>
                <p style={hint}>Each connection request is scheduled on its own, in the working window below and up to the daily numbers here, and handed to one of the accounts above. The Cluvex extension sends them from your own signed-in LinkedIn when you press <strong>Send connection requests</strong> in it, one at a time. LinkedIn's terms restrict automated activity, so keep the numbers low.</p>
                {liActions.length ? liActions.map((a) => (
                  <div key={a} style={{ ...row, marginBottom: 4 }}><span style={{ minWidth: 190 }}>{ACTION_LABEL[a]}</span><input className="input" type="number" min={1} max={LINKEDIN_DAILY[a]} aria-label={`${ACTION_LABEL[a]} per day`} value={draft.rules.linkedinDaily[a] ?? LINKEDIN_DAILY[a]} onChange={(e) => rule("linkedinDaily", { ...draft.rules.linkedinDaily, [a]: Math.min(LINKEDIN_DAILY[a], Math.max(1, Number(e.target.value) || 1)) })} style={{ width: 90 }} /><span style={hint}>per account per day, at most {LINKEDIN_DAILY[a]}</span></div>
                )) : <p style={hint}>Choose the action on each LinkedIn step to set its daily number.</p>}
              </div>
            ) : null}
            <div className="card">
              <div style={lab}>Schedule</div>
              <p style={hint}>Choose a schedule to run this campaign on certain days and times in a time zone, or use the simple working window below.</p>
              <div style={{ ...row, marginBottom: 8 }}>
                <select className="input" aria-label="Schedule" value={draft.scheduleId ?? ""} onChange={(e) => set({ scheduleId: e.target.value || undefined })} style={{ minWidth: 260 }}>
                  <option value="">No schedule: use the working window below</option>
                  {snap.schedules.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.timezone})</option>)}
                </select>
                <button className="btn btn-secondary" onClick={() => setNewSchedule(true)}>+ New schedule</button>
              </div>
              {draft.scheduleId && snap.schedules.find((s) => s.id === draft.scheduleId) ? <p style={{ ...hint, color: "var(--text-primary)" }}>Runs {describeSchedule(snap.schedules.find((s) => s.id === draft.scheduleId)!)} ({snap.schedules.find((s) => s.id === draft.scheduleId)!.timezone}). The working window below is not used.</p> : null}
              <div style={{ ...row, opacity: draft.scheduleId ? 0.45 : 1, pointerEvents: draft.scheduleId ? "none" : undefined }}>Between <input className="input" type="number" min={0} max={23} aria-label="Window start" value={draft.rules.windowStart} onChange={(e) => rule("windowStart", Number(e.target.value))} style={{ width: 70 }} /> and <input className="input" type="number" min={1} max={24} aria-label="Window end" value={draft.rules.windowEnd} onChange={(e) => rule("windowEnd", Number(e.target.value))} style={{ width: 70 }} /> o'clock <label><input type="checkbox" checked={draft.rules.weekdaysOnly} onChange={(e) => rule("weekdaysOnly", e.target.checked)} /> weekdays only</label></div>
              <div style={{ ...row, marginTop: 6, opacity: draft.scheduleId ? 0.45 : 1, pointerEvents: draft.scheduleId ? "none" : undefined }}>Time zone, minutes from UTC <input className="input" type="number" aria-label="Time zone offset" value={draft.rules.timezoneOffsetMin} onChange={(e) => rule("timezoneOffsetMin", Number(e.target.value))} style={{ width: 90 }} /><span style={hint}>India is 330.</span></div>
              <label style={{ display: "block", marginTop: 6 }}><input type="checkbox" checked={draft.rules.stopOnReply} onChange={(e) => rule("stopOnReply", e.target.checked)} /> Stop the sequence when they reply</label>
              <label style={{ display: "block" }}><input type="checkbox" checked={draft.rules.stopOnCompanyReply} onChange={(e) => rule("stopOnCompanyReply", e.target.checked)} /> Stop for everyone at the same company when one replies</label>
              <label style={{ display: "block" }}><input type="checkbox" checked={draft.rules.autoDeal} onChange={(e) => rule("autoDeal", e.target.checked)} /> Create a deal when someone replies or becomes a hot or warm lead</label>
            </div>
          </div>
        ) : null}

        {stepNo === 3 ? (
          <div style={{ maxWidth: 760, margin: "0 auto", padding: "28px 20px" }}>
            <h1 style={{ fontSize: "1.3rem", margin: "0 0 8px" }}>Review</h1>
            <div className="card">
              <p style={{ margin: 0 }}><strong>{draft.name || "Untitled"}</strong></p>
              <p style={hint}>{draft.steps.length} steps ({draft.steps.filter((s) => s.type === "email").length} emails, {draft.steps.filter((s) => s.type === "linkedin").length} LinkedIn) · {draft.listIds.reduce((n, id) => n + (snap.lists.find((l) => l.id === id)?.count ?? 0), 0)} people on {draft.listIds.length} list(s){hasEmail ? ` · ${draft.senderIds.length} mailbox(es), up to ${draft.rules.dailyLimit} emails a day` : ""} · {draft.rules.windowStart}:00–{draft.rules.windowEnd}:00{draft.rules.weekdaysOnly ? ", weekdays" : ""}</p>
              <ol style={{ paddingLeft: 18, margin: "8px 0" }}>{draft.steps.map((s) => <li key={s.id} style={{ fontSize: "0.85rem" }}><strong>{KINDS[s.type].label}</strong>: {summary(s).text}</li>)}</ol>
              {problems.length ? <ul style={{ color: "#EF4444" }}>{problems.map((p) => <li key={p}>{p}</li>)}</ul> : <p style={{ color: "#16A34A" }}>Ready to launch.</p>}
            </div>
          </div>
        ) : null}
      </div>

      <div style={{ position: "fixed", right: 18, bottom: 76, zIndex: 5, display: "grid", gap: 6 }}>
        <button className="btn btn-secondary" aria-label="Scroll up" title="Scroll up" onClick={() => scrollBody(-360)} style={{ width: 40, height: 40, borderRadius: 40, padding: 0 }}>▲</button>
        <button className="btn btn-secondary" aria-label="Scroll down" title="Scroll down" onClick={() => scrollBody(360)} style={{ width: 40, height: 40, borderRadius: 40, padding: 0 }}>▼</button>
      </div>

      <footer style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 20px", background: "var(--bg-panel)", borderTop: "1px solid var(--border)" }}>
        {stepNo > 0 ? <button className="btn btn-secondary" disabled={busy} onClick={() => { setMsg(""); setStepNo(stepNo - 1); }}>← Back</button> : <button className="btn btn-secondary" onClick={leave}>← Back to campaigns</button>}
        <span style={hint}>{dirty ? "Unsaved changes" : draft.id ? "Saved" : ""}</span>
        <span style={row}>
          <button className="btn btn-secondary" disabled={busy} onClick={save}>Save</button>
          <button className="btn btn-primary" disabled={busy} onClick={next}>{stepNo === 3 ? "Launch" : "Next →"}</button>
        </span>
      </footer>

      {importing ? <ImportFileDialog act={act} onClose={(id) => { setImporting(false); if (id) set({ trigger: null, listIds: [id, ...draft.listIds.filter((x) => x !== draft.trigger?.listId)] }); }} /> : null}
      {newSchedule ? <ScheduleDialog act={act} onClose={(saved) => { setNewSchedule(false); if (saved) set({ scheduleId: saved.id }); }} /> : null}
      {defineIcp ? <IcpWizard act={act} onClose={(saved) => { setDefineIcp(false); if (saved?.length) set({ icpId: saved[0].id }); }} /> : null}
      {addAccount ? <LiAccountDialog act={act} onClose={(id) => { setAddAccount(false); if (id) set({ liAccountIds: [...(draft.liAccountIds ?? []), id].slice(0, MAX_LI_ACCOUNTS) }); }} /> : null}

      {editingStep ? (
        <div style={dialog} onMouseDown={(e) => { if (e.target === e.currentTarget) setEditing(""); }}>
          <div className="cx-sheet" style={sheet} role="dialog" aria-label={`Edit ${KINDS[editingStep.type].label} step`}>
            <StepEditor step={editingStep} steps={draft.steps} patch={(p) => patch(editingStep.id, p)} snap={snap} act={act} />
            <div style={{ ...row, justifyContent: "space-between", marginTop: 14 }}>
              <button className="btn btn-ghost" style={{ color: "#EF4444" }} onClick={() => { set({ steps: removeStepKeepFlow(draft.steps, editingStep.id) }); setEditing(""); }}>Remove step</button>
              <button className="btn btn-primary" onClick={() => setEditing("")}>Done</button>
            </div>
          </div>
        </div>
      ) : null}

      {preview ? (
        <div style={dialog} onMouseDown={(e) => { if (e.target === e.currentTarget) setPreview(false); }}>
          <div className="cx-sheet" style={sheet} role="dialog" aria-label="Preview messages">
            <div style={{ ...row, justifyContent: "space-between" }}><strong>Preview messages</strong><button className="btn btn-ghost" onClick={() => setPreview(false)}>Close</button></div>
            <p style={hint}>Filled in for {sample ? `${sample.firstName} ${sample.lastName}`.trim() || sample.email : "a sample person"}. {sample ? "" : "Add prospects to see real ones."}</p>
            {draft.steps.filter((s) => s.type === "email" || (s.type === "linkedin" && (s.action === "connect" || s.action === "message"))).map((s) => {
              if (s.type === "linkedin") return <div key={s.id} className="card" style={{ marginBottom: 8 }}><span style={hint}>LinkedIn · {ACTION_LABEL[s.action!]}</span><pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", margin: "4px 0 0" }}>{render(s.note ?? "", vars).text || "(no note)"}</pre></div>;
              return (
                <div key={s.id} className="card" style={{ marginBottom: 8 }}>
                  <span style={hint}>Email {s.id}{s.variantB ? " · version A" : ""}</span>
                  <div style={{ fontWeight: 700 }}>{render(s.subject ?? "", vars).text || "(no subject)"}</div>
                  <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", margin: "4px 0 0" }}>{render(s.body ?? "", vars).text}</pre>
                  {s.variantB ? <><hr /><span style={hint}>Version B</span><div style={{ fontWeight: 700 }}>{render(s.variantB.subject, vars).text}</div><pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", margin: "4px 0 0" }}>{render(s.variantB.body, vars).text}</pre></> : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
  // Drawn straight into the page body so no part of the console layout (its scrolling area, its header) can cover or push away the top bar.
  return typeof document === "undefined" ? ui : createPortal(ui, document.body);
}
