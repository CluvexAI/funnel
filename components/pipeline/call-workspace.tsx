"use client";

// Three-pane call workspace: queue · lead context · dialer/disposition.
// Dispositions suggested from the pipeline's disposition→stage map; required
// stage fields (reason/date/amount) are collected inline before saving.

import { readDraft, subscribeDrafts, writeDraft } from "./call-drafts";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  callScriptOf,
  dispositionMapOf,
  logCall,
  precheckCall,
  saveCallScript,
  timelineOf,
  useAgentConfig,
  useCrm,
} from "./store";
import { render } from "./agent";
import { DISPOSITIONS, type Disposition, type Lane, type Pipeline } from "./types";
import { fmtClock, StageDot, StatusDot, timeAgo, toast } from "./ui";

// Unsaved call notes live in InsForge, per signed-in user (see call-drafts.ts).

export function CallWorkspace({
  pipeline,
  leadIds,
  onClose,
  onOpenLead,
}: {
  pipeline: Pipeline;
  leadIds: string[];
  onClose: () => void;
  onOpenLead: (leadId: string) => void;
}) {
  const db = useCrm();
  const config = useAgentConfig(pipeline.id);
  const lanes = useMemo(
    () => db.lanes.filter((l) => l.pipelineId === pipeline.id).sort((a, b) => a.sortOrder - b.sortOrder),
    [db, pipeline.id],
  );
  const liveIds = useMemo(() => leadIds.filter((id) => db.leads.some((l) => l.id === id)), [leadIds, db.leads]);
  const [idx, setIdx] = useState(0);
  const safeIdx = Math.min(idx, Math.max(0, liveIds.length - 1));
  const lead = db.leads.find((l) => l.id === liveIds[safeIdx]);
  const [logged, setLogged] = useState(0);

  // call timer (user-controlled)
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (startedAt === null) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [startedAt]);

  // per-lead call notes draft
  const [notes, setNotes] = useState("");
  const [disposition, setDisposition] = useState<Disposition | "">("");
  const [extra, setExtra] = useState<{ reason?: string; dueAt?: string; amount?: string }>({});
  const [scriptEdit, setScriptEdit] = useState<string | null>(null);

  const notesRef = useRef<HTMLTextAreaElement>(null);
  const dispRef = useRef<HTMLSelectElement>(null);

  const script = callScriptOf(pipeline.id);
  const dispositionMap = dispositionMapOf(pipeline.id);

  const startCall = () => {
    if (!lead) return;
    if (lead.doNotContact) {
      toast("This lead is marked do-not-contact.", "error");
      return;
    }
    if (!lead.phone) {
      toast("No phone number on this lead.", "warn");
      return;
    }
    if (startedAt === null) {
      const t = Date.now();
      setStartedAt(t);
      setNow(t);
    }
    window.open(`tel:${lead.phone}`, "_self");
  };

  const endCall = () => setStartedAt(null);

  // reset panel state when moving between leads
  useEffect(() => {
    if (!lead) return;
    /* eslint-disable react-hooks/set-state-in-effect */
    setDisposition("");
    setExtra({});
    setStartedAt(null);
    setNotes(readDraft(lead.id));
    /* eslint-enable react-hooks/set-state-in-effect */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead?.id]);

  useEffect(() => {
    if (!lead) return;
    const t = setTimeout(() => {
      writeDraft(lead.id, notes);
    }, 400);
    return () => clearTimeout(t);
  }, [notes, lead]);

  // The saved draft can arrive from the server after the panel opens, or be written on another device:
  // fill the box then, but never overwrite what is being typed.
  useEffect(() => {
    if (!lead) return;
    return subscribeDrafts(() => setNotes((cur) => (cur ? cur : readDraft(lead.id))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead?.id]);

  // keyboard shortcuts (C call · N notes · D disposition · [ ] navigate · Esc close)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) return;
      if (e.key === "Escape") onClose();
      if (e.key === "c" && startedAt === null) startCall();
      if (e.key === "n") {
        e.preventDefault();
        notesRef.current?.focus();
      }
      if (e.key === "d") {
        e.preventDefault();
        dispRef.current?.focus();
      }
      if (e.key === "]" || e.key === "ArrowRight") setIdx((i) => Math.min(i + 1, liveIds.length - 1));
      if (e.key === "[" || e.key === "ArrowLeft") setIdx((i) => Math.max(i - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveIds.length, startedAt]);

  const saveCall = () => {
    if (!lead) return;
    if (!disposition) {
      toast("Pick a disposition first (D).", "warn");
      dispRef.current?.focus();
      return;
    }
    const suggestedLaneId = dispositionMap[disposition] ?? null;
    const lane = lanes.find((l) => l.id === suggestedLaneId);
    const dueAt = extra.dueAt ? new Date(extra.dueAt).getTime() : undefined;
    const amount = extra.amount !== undefined && extra.amount !== "" ? Number(extra.amount.replace(/[^\d.]/g, "")) : undefined;
    const precheck = precheckCall(lead.id);

    const result = logCall({
      leadId: lead.id,
      method: "tel_link",
      numberDialed: lead.phone,
      startedAt: startedAt ?? Date.now() - 60_000,
      endedAt: Date.now(),
      durationS: startedAt ? Math.round((Date.now() - startedAt) / 1000) : undefined,
      disposition,
      notes: notes.trim() || undefined,
      suggestedLaneId,
      dueAt,
      reason: extra.reason?.trim() || undefined,
      amount,
      precheck: {
        dnd: precheck.dnd,
        consent: precheck.consent,
        quietHoursOk: precheck.quietHoursOk,
        localTime: precheck.localTime,
      },
    });

    if (!result.ok) {
      if ("needs" in result) {
        toast(
          result.needs === "reason"
            ? `Stage “${lane?.name}” needs a reason before saving.`
            : result.needs === "datetime"
              ? `Stage “${lane?.name}” needs a date/time before saving.`
              : `Stage “${lane?.name}” needs an amount before saving.`,
          "warn",
        );
        return;
      }
      toast(result.error, "error");
      return;
    }

    // clean up + advance
    writeDraft(lead.id, "");
    setNotes("");
    setDisposition("");
    setExtra({});
    setLogged((n) => n + 1);
    setStartedAt(null);
    toast("Call saved", "success");
    if (safeIdx >= liveIds.length - 1) setIdx(liveIds.length); // finished
    else setIdx(safeIdx + 1);
  };

  const finishQueue = safeIdx >= liveIds.length || !lead;

  return (
    <div
      id="call-workspace"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 900,
        background: "var(--bg-base)",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* top bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "0.8rem",
          padding: "0.6rem 1rem",
          borderBottom: "1px solid var(--border)",
          background: "var(--bg-panel)",
        }}
      >
        <span style={{ fontWeight: 800, fontSize: "0.9rem", color: "var(--text-primary)" }}>📞 Call workspace</span>
        <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
          {pipeline.name} · {liveIds.length} in queue · {logged} logged
        </span>
        <div style={{ flex: 1 }} />
        <span className="badge badge-neutral" title="C = call · N = notes · D = disposition · [ ] = navigate">
          shortcuts
        </span>
        <button type="button" className="btn-ghost" id="workspace-close" onClick={onClose} style={{ fontSize: "0.85rem" }}>
          ✕ Close (Esc)
        </button>
      </div>

      {finishQueue ? (
        <div style={{ flex: 1, display: "grid", placeItems: "center", textAlign: "center", padding: "2rem" }}>
          <div>
            <div style={{ fontSize: "2.2rem", marginBottom: "0.5rem" }}>✅</div>
            <div style={{ fontWeight: 800, color: "var(--text-primary)", fontSize: "1.05rem" }}>Queue complete</div>
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "0.35rem" }}>
              {logged} call{logged === 1 ? "" : "s"} logged this session.
            </div>
            <button type="button" className="btn-primary" style={{ marginTop: "1rem" }} onClick={onClose}>
              Back to board
            </button>
          </div>
        </div>
      ) : (
        <div style={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: "240px minmax(0,1fr) 340px" }}>
          {/* queue */}
          <div style={{ borderRight: "1px solid var(--border)", overflowY: "auto", padding: "0.6rem", background: "var(--bg-panel)" }}>
            <div style={{ fontSize: "0.64rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", marginBottom: "0.4rem", padding: "0 0.3rem" }}>
              Queue
            </div>
            {liveIds.map((id, i) => {
              const l = db.leads.find((x) => x.id === id);
              if (!l) return null;
              return (
                <button
                  key={id}
                  type="button"
                  id={`queue-item-${id}`}
                  onClick={() => setIdx(i)}
                  style={{
                    display: "block",
                    width: "100%",
                    textAlign: "left",
                    padding: "0.45rem 0.5rem",
                    marginBottom: "0.25rem",
                    borderRadius: "var(--radius-md)",
                    border: `1px solid ${i === safeIdx ? "var(--accent)" : "transparent"}`,
                    background: i === safeIdx ? "var(--accent-glow)" : "transparent",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "0.3rem" }}>
                    <StageDot color={lanes.find((x) => x.id === l.laneId)?.color ?? "var(--c-666666)"} size={6} />
                    <span style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--text-primary)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {l.name || "Unnamed"}
                    </span>
                  </div>
                  <div style={{ fontSize: "0.6rem", color: "var(--text-muted)", marginLeft: "0.6rem" }}>
                    {l.phone ? l.phone : "no phone"} · {l.verificationStatus}
                  </div>
                </button>
              );
            })}
          </div>

          {/* lead context */}
          <div style={{ overflowY: "auto", padding: "0.9rem 1.1rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
              <h2 style={{ fontSize: "1.05rem", fontWeight: 800, color: "var(--text-primary)" }}>{lead.name || "Unnamed lead"}</h2>
              <span className={`badge ${lead.verificationStatus === "verified" ? "badge-success" : lead.verificationStatus === "unverified" ? "badge-neutral" : "badge-warning"}`}>
                {lead.verificationStatus}
              </span>
              {lead.doNotContact ? <span className="badge badge-danger">DNC</span> : null}
              <div style={{ flex: 1 }} />
              <button
                type="button"
                className="btn-ghost"
                style={{ fontSize: "0.7rem" }}
                onClick={() => onOpenLead(lead.id)}
                title="Open the full lead drawer"
              >
                Open record →
              </button>
            </div>
            <div style={{ fontSize: "0.76rem", color: "var(--text-secondary)", marginTop: "0.3rem" }}>
              {lead.email || "—"} · <span style={{ fontFamily: "var(--font-mono)" }}>{lead.phone || "no phone"}</span>
            </div>

            {/* precheck */}
            <PrecheckCard leadId={lead.id} />

            {/* snapshot */}
            {lead.formSnapshot.length > 0 ? (
              <div style={{ marginTop: "0.9rem" }}>
                <div style={{ fontSize: "0.64rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", marginBottom: "0.35rem" }}>
                  Their answers
                </div>
                <div style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.6rem", background: "var(--bg-elevated)" }}>
                  {lead.formSnapshot.map((f) => (
                    <div key={f.question + f.order} style={{ fontSize: "0.74rem", marginBottom: "0.3rem" }}>
                      <span style={{ color: "var(--text-muted)" }}>{f.question}</span>
                      <br />
                      <span style={{ color: "var(--text-primary)", fontWeight: 600 }}>{f.answer || "—"}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* recent timeline */}
            <div style={{ marginTop: "0.9rem" }}>
              <div style={{ fontSize: "0.64rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", marginBottom: "0.35rem" }}>
                Recent activity
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.3rem" }}>
                {timelineOf(lead.id)
                  .slice(0, 8)
                  .map((t) => (
                    <div key={t.id} style={{ fontSize: "0.7rem", color: "var(--text-secondary)" }}>
                      <span style={{ color: "var(--text-muted)" }}>{timeAgo(t.at)}</span> · {t.title}
                      {t.detail ? <span style={{ color: "var(--text-muted)" }}> — {t.detail}</span> : null}
                    </div>
                  ))}
                {timelineOf(lead.id).length === 0 ? (
                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>No activity yet.</div>
                ) : null}
              </div>
            </div>

            {/* notes during call */}
            <div style={{ marginTop: "0.9rem" }}>
              <div style={{ fontSize: "0.64rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", marginBottom: "0.35rem" }}>
                Call notes (autosaved draft · N)
              </div>
              <textarea
                ref={notesRef}
                id="call-notes"
                className="input"
                rows={5}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Type what you hear — kept per lead even if you switch."
                style={{ fontSize: "0.76rem", width: "100%" }}
              />
            </div>
          </div>

          {/* dialer / disposition */}
          <div style={{ borderLeft: "1px solid var(--border)", background: "var(--bg-panel)", overflowY: "auto", padding: "0.9rem 1rem" }}>
            {/* dialer */}
            <div
              style={{
                border: "1px solid var(--border)",
                borderRadius: "var(--radius-md)",
                padding: "0.7rem",
                background: "var(--bg-elevated)",
                marginBottom: "0.8rem",
              }}
            >
              <div style={{ fontSize: "0.64rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", marginBottom: "0.4rem" }}>
                Dialer
              </div>
              <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.95rem", color: "var(--text-primary)", marginBottom: "0.5rem" }}>
                {lead.phone || "— no number —"}
              </div>
              <div style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
                {startedAt === null ? (
                  <button type="button" className="btn-primary" id="call-start" style={{ flex: 1 }} onClick={startCall}>
                    ▶ Start call (C)
                  </button>
                ) : (
                  <>
                    <span style={{ fontFamily: "var(--font-mono)", fontSize: "1.1rem", color: "var(--green-400)", fontWeight: 800 }}>
                      {fmtClock((now - startedAt) / 1000)}
                    </span>
                    <button type="button" className="btn-secondary" id="call-end" style={{ flex: 1 }} onClick={endCall}>
                      ■ End
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* script */}
            <div style={{ marginBottom: "0.8rem" }}>
              <div style={{ display: "flex", alignItems: "center", marginBottom: "0.35rem" }}>
                <span style={{ fontSize: "0.64rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase" }}>
                  Script — {script.title}
                </span>
                <div style={{ flex: 1 }} />
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ fontSize: "0.64rem", padding: "0.15rem 0.35rem" }}
                  onClick={() => setScriptEdit(scriptEdit === null ? script.body : null)}
                >
                  {scriptEdit === null ? "Edit" : "Done"}
                </button>
              </div>
              {scriptEdit !== null ? (
                <textarea
                  id="call-script-edit"
                  className="input"
                  rows={8}
                  value={scriptEdit}
                  onChange={(e) => setScriptEdit(e.target.value)}
                  onBlur={() => saveCallScript(pipeline.id, scriptEdit, script.title)}
                  style={{ fontSize: "0.72rem", width: "100%", fontFamily: "var(--font-mono)" }}
                />
              ) : (
                <div
                  style={{
                    whiteSpace: "pre-wrap",
                    fontSize: "0.74rem",
                    lineHeight: 1.6,
                    color: "var(--text-secondary)",
                    border: "1px solid var(--border)",
                    borderRadius: "var(--radius-md)",
                    padding: "0.6rem",
                    background: "var(--bg-elevated)",
                    maxHeight: 220,
                    overflowY: "auto",
                  }}
                >
                  {config
                    ? render(script.body, lead, config)
                    : script.body.replaceAll("{first_name}", lead.name.split(" ")[0] || lead.name)}
                </div>
              )}
            </div>

            {/* disposition */}
            <div>
              <div style={{ fontSize: "0.64rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", marginBottom: "0.35rem" }}>
                Disposition (D)
              </div>
              <select
                ref={dispRef}
                id="call-disposition"
                className="input"
                value={disposition}
                onChange={(e) => setDisposition(e.target.value as Disposition)}
                style={{ fontSize: "0.78rem", width: "100%" }}
              >
                <option value="">— pick outcome —</option>
                {DISPOSITIONS.map((d) => (
                  <option key={d.key} value={d.key}>
                    {d.label}
                    {dispositionMap[d.key] ? ` → ${lanes.find((l) => l.id === dispositionMap[d.key])?.name ?? ""}` : ""}
                  </option>
                ))}
              </select>

              {disposition ? (() => {
                const lane = lanes.find((l) => l.id === dispositionMap[disposition]);
                if (!lane) return null;
                return (
                  <div style={{ marginTop: "0.5rem", fontSize: "0.7rem", color: "var(--text-muted)" }}>
                    Suggested stage:{" "}
                    <span style={{ color: "var(--text-primary)", fontWeight: 700 }}>
                      <StageDot color={lane.color} size={6} /> {lane.name}
                    </span>
                    <RequiredFields lane={lane} extra={extra} setExtra={setExtra} />
                  </div>
                );
              })() : null}

              <button
                type="button"
                className="btn-primary"
                id="call-save-next"
                style={{ width: "100%", marginTop: "0.8rem" }}
                onClick={saveCall}
              >
                Save & next (↵)
              </button>
              <button
                type="button"
                className="btn-ghost"
                style={{ width: "100%", marginTop: "0.35rem", fontSize: "0.72rem" }}
                onClick={() => setIdx((i) => Math.min(i + 1, liveIds.length - 1))}
              >
                Skip without logging
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── precheck ────────────────────────────────────────────────────────────────

function PrecheckCard({ leadId }: { leadId: string }) {
  const pre = precheckCall(leadId);
  const items: { label: string; ok: boolean; warn?: boolean }[] = [
    { label: `DND ${pre.dnd ? "on lead" : "clear"}`, ok: !pre.dnd },
    { label: `call consent ${pre.consent ? "✓ granted" : "✗ missing"}`, ok: pre.consent },
    { label: `quiet hours ${pre.quietHoursOk ? "ok" : "outside"}`, ok: pre.quietHoursOk },
    { label: `local time ${pre.localTime}`, ok: true },
    { label: `agent ${pre.agentActive ? "scheduled" : "not running"}`, ok: true, warn: pre.agentActive },
  ];
  return (
    <div
      style={{
        display: "flex",
        gap: "0.5rem",
        flexWrap: "wrap",
        marginTop: "0.7rem",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius-md)",
        padding: "0.5rem 0.6rem",
        background: "var(--bg-elevated)",
      }}
    >
      <span style={{ fontSize: "0.64rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", width: "100%" }}>
        Precheck
      </span>
      {items.map((it) => (
        <StatusDot
          key={it.label}
          label={it.label}
          color={it.ok ? (it.warn ? "var(--amber-500)" : "var(--emerald-500)") : "var(--rose-500)"}
        />
      ))}
    </div>
  );
}

// ─── required fields for the suggested stage ─────────────────────────────────

function RequiredFields({
  lane,
  extra,
  setExtra,
}: {
  lane: Lane;
  extra: { reason?: string; dueAt?: string; amount?: string };
  setExtra: (fn: (e: { reason?: string; dueAt?: string; amount?: string }) => { reason?: string; dueAt?: string; amount?: string }) => void;
}) {
  if (!lane.requireReason && !lane.requireDatetime && !lane.requireAmount) return null;
  return (
    <div style={{ marginTop: "0.45rem", display: "flex", flexDirection: "column", gap: "0.35rem" }}>
      <span style={{ fontSize: "0.64rem", color: "var(--amber-500)", fontWeight: 700 }}>
        “{lane.name}” requires: {lane.requireReason ? "reason " : ""}
        {lane.requireDatetime ? "date/time " : ""}
        {lane.requireAmount ? "amount" : ""}
      </span>
      {lane.requireReason ? (
        <input
          id="call-required-reason"
          className="input"
          placeholder="Reason (e.g. budget, timing…)"
          value={extra.reason ?? ""}
          onChange={(e) => setExtra((x) => ({ ...x, reason: e.target.value }))}
          style={{ fontSize: "0.74rem" }}
        />
      ) : null}
      {lane.requireDatetime ? (
        <input
          id="call-required-datetime"
          className="input"
          type="datetime-local"
          value={extra.dueAt ?? ""}
          onChange={(e) => setExtra((x) => ({ ...x, dueAt: e.target.value }))}
          style={{ fontSize: "0.72rem" }}
        />
      ) : null}
      {lane.requireAmount ? (
        <input
          id="call-required-amount"
          className="input"
          inputMode="numeric"
          placeholder="Amount ₹"
          value={extra.amount ?? ""}
          onChange={(e) => setExtra((x) => ({ ...x, amount: e.target.value }))}
          style={{ fontSize: "0.74rem" }}
        />
      ) : null}
    </div>
  );
}
