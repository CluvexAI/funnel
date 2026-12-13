"use client";

// Lead drawer: full record on the right side of the board — information,
// timeline, notes, tasks, related leads (merge). Stage changes go through
// the shared move flow so required-stage fields are collected.

import { useMemo, useState, type ReactNode } from "react";
import {
  addNote,
  addTask,
  assignLead,
  callsForLead,
  can,
  consentOf,
  currentUser,
  deleteLead,
  deleteNote,
  duplicatesOf,
  editLeadField,
  ensureTag,
  handleOptOut,
  isSuppressed,
  mergeLeads,
  precheckCall,
  pushAction,
  recordConsent,
  setDoNotContact,
  setOrgAgentPause,
  setVerification,
  timelineOf,
  togglePinNote,
  toggleTagOnLead,
  updateNote,
  updateTask,
  useAgentConfig,
  useCrm,
  useLead,
} from "./store";
import { forceRunLead, handleInboundReply, resumeAgentPipeline, resumeLeadAgent, takeoverLead } from "./agent";
import { nextChannelForLead, precheckChipsFor, stopReasonFor, type StopReason } from "./readiness";
import { deniedReason } from "./permissions";
import { useMoveAction } from "./move-dialog";
import {
  Field,
  StageDot,
  StatusDot,
  confirmDialog,
  dateTimeLocal,
  fmtMoney,
  maskPhone,
  Modal,
  timeAgo,
  toast,
} from "./ui";
import { CHANNEL_LABEL, type Channel, type ConsentRecord, type CrmLead, type Pipeline, type ReadinessCheck, type VerificationStatus } from "./types";
import type { TimelineKind } from "./store";
import { promptDialog } from "@/components/ui/dialogs";

const TABS = ["info", "timeline", "notes", "tasks", "related"] as const;
type Tab = (typeof TABS)[number];

function isTaskOverdue(t: { status: string; dueAt: number }): boolean {
  return t.status !== "done" && t.dueAt < Date.now();
}

export function LeadDrawer({
  leadId,
  pipeline,
  onClose,
  onOpenWorkspace,
  onConfigureAgent,
}: {
  leadId: string;
  pipeline: Pipeline;
  onClose: () => void;
  onOpenWorkspace: (leadId: string) => void;
  /** §9.3 — optional deep link into a specific agent settings tab. */
  onConfigureAgent: (tab?: ReadinessCheck["fix"]) => void;
}) {
  const db = useCrm();
  const lead = useLead(leadId);
  const config = useAgentConfig(pipeline.id);
  const { move } = useMoveAction();
  const [tab, setTab] = useState<Tab>("info");
  const [compose, setCompose] = useState<Channel | null>(null);

  if (!lead) return null;

  const lanes = db.lanes.filter((l) => l.pipelineId === pipeline.id).sort((a, b) => a.sortOrder - b.sortOrder);
  const notes = db.notes.filter((n) => n.leadId === lead.id).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt - a.createdAt);
  const tasks = db.tasks
    .filter((t) => t.leadId === lead.id && t.status !== "cancelled")
    .sort((a, b) => Number(a.status === "done") - Number(b.status === "done") || a.dueAt - b.dueAt);
  const calls = callsForLead(lead.id);
  const duplicates = duplicatesOf(lead);
  const precheck = precheckCall(lead.id);
  // §9.3 — one machine-readable stop reason drives the chip + button states.
  const stop: StopReason | null = stopReasonFor(lead.id);
  const userRole = currentUser(db).role;
  const canRun = can("agent.configure");

  return (
    <>
      <div
        onClick={onClose}
        style={{ position: "fixed", inset: 0, zIndex: 700, background: "color-mix(in srgb, var(--black) 55%, transparent)", backdropFilter: "blur(3px)" }}
      />
      <aside
        id="lead-drawer"
        data-lead-id={lead.id}
        role="dialog"
        aria-label={`Lead ${lead.name}`}
        className="animate-fade-up"
        style={{
          position: "fixed",
          top: 0,
          right: 0,
          bottom: 0,
          width: "min(100%, 460px)",
          zIndex: 800,
          background: "var(--bg-panel)",
          borderLeft: "1px solid var(--border)",
          boxShadow: "-20px 0 60px color-mix(in srgb, var(--black) 50%, transparent)",
          display: "flex",
          flexDirection: "column",
        }}
      >
        {/* header */}
        <div style={{ padding: "0.9rem 1rem 0.6rem", borderBottom: "1px solid var(--border)" }}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: "0.5rem" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                <input
                  id="drawer-name"
                  className="input"
                  defaultValue={lead.name}
                  key={`name-${lead.id}-${lead.version}`}
                  onBlur={(e) => editLeadField(lead.id, "name", e.target.value.trim())}
                  style={{ fontWeight: 800, fontSize: "0.95rem", padding: "0.3rem 0.5rem", border: "1px solid transparent", background: "transparent" }}
                  placeholder="Lead name"
                />
                <VerificationSelect lead={lead} />
              </div>
              <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: "0.25rem" }}>
                {lead.sourcePageId ? (
                  <>From: {lead.sourceMeta?.pageTitle ?? lead.sourcePageId} · {timeAgo(lead.createdAt)}</>
                ) : (
                  <>Added manually · {timeAgo(lead.createdAt)}</>
                )}
              </div>
            </div>
            <button type="button" className="btn-ghost" id="drawer-close" aria-label="Close drawer" onClick={onClose} style={{ padding: "0.3rem 0.5rem" }}>
              ✕
            </button>
          </div>

          {/* stage + owner + quick actions */}
          <div style={{ display: "flex", gap: "0.4rem", marginTop: "0.55rem", flexWrap: "wrap" }}>
            <select
              id="drawer-stage"
              className="input"
              value={lead.laneId}
              onChange={(e) => move({ leadIds: [lead.id], toLaneId: e.target.value })}
              style={{ width: 130, padding: "0.35rem 0.45rem", fontSize: "0.74rem" }}
            >
              {lanes.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
            <select
              id="drawer-owner"
              className="input"
              value={lead.ownerId ?? ""}
              onChange={(e) => assignLead(lead.id, e.target.value || null)}
              style={{ width: 100, padding: "0.35rem 0.45rem", fontSize: "0.74rem" }}
            >
              <option value="">Unassigned</option>
              {db.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
            <div style={{ flex: 1 }} />
            <button
              type="button"
              className="btn-primary"
              id="drawer-call-btn"
              style={{ fontSize: "0.74rem", padding: "0.4rem 0.7rem" }}
              onClick={() => onOpenWorkspace(lead.id)}
              title="Open call workspace (C)"
            >
              📞 Call
            </button>
            {lead.phone ? (
              <a
                id="drawer-whatsapp-btn"
                href={`https://wa.me/${lead.phone.replace(/\D/g, "")}`}
                target="_blank"
                rel="noreferrer"
                className="btn-secondary"
                style={{ fontSize: "0.74rem", padding: "0.4rem 0.7rem", textDecoration: "none" }}
                title="Open WhatsApp chat"
              >
                WA
              </a>
            ) : null}
            <button
              type="button"
              className="btn-secondary"
              id="drawer-sms-btn"
              style={{ fontSize: "0.74rem", padding: "0.4rem 0.7rem" }}
              onClick={() => setCompose("sms")}
            >
              SMS
            </button>
            <button
              type="button"
              className="btn-secondary"
              id="drawer-email-btn"
              style={{ fontSize: "0.74rem", padding: "0.4rem 0.7rem" }}
              onClick={() => setCompose("email")}
            >
              Email
            </button>
          </div>

          {/* agent precedence row */}
          <div style={{ display: "flex", gap: "0.4rem", marginTop: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
            {lead.agentPaused ? (
              <button
                type="button"
                className="btn-secondary"
                id="drawer-resume-agent"
                style={{ fontSize: "0.7rem", padding: "0.3rem 0.6rem" }}
                onClick={() => {
                  resumeLeadAgent(lead.id);
                  toast("Agent resumed on this lead", "success");
                }}
              >
                ▶ Resume agent
              </button>
            ) : (
              <button
                type="button"
                className="btn-secondary"
                id="drawer-takeover"
                style={{ fontSize: "0.7rem", padding: "0.3rem 0.6rem" }}
                onClick={() => {
                  takeoverLead(lead.id);
                  toast("You have the lead — agent is holding", "success");
                }}
              >
                ✋ Take over
              </button>
            )}
            <button
              type="button"
              className="btn-ghost"
              id="drawer-run-agent"
              style={{
                fontSize: "0.7rem",
                padding: "0.3rem 0.6rem",
                opacity: stop || !canRun ? 0.45 : 1,
                cursor: stop || !canRun ? "not-allowed" : "pointer",
              }}
              disabled={!!stop || !canRun}
              title={
                !canRun
                  ? deniedReason("agent.configure", userRole)
                  : stop
                    ? `Blocked: ${stop.message}`
                    : "Run the next playbook step immediately (still policy-gated)"
              }
              onClick={() => {
                const res = forceRunLead(lead.id);
                if (!res.ok) {
                  toast(res.error ?? "Run blocked", "warn");
                  return;
                }
                toast(res.alreadyQueued ? "Already queued — no duplicate send" : "Agent queued the next step for this lead", "success");
              }}
            >
              ⚡ Run agent now
            </button>
            <button
              type="button"
              className="btn-ghost"
              id="drawer-add-note"
              style={{ fontSize: "0.7rem", padding: "0.3rem 0.6rem" }}
              onClick={() => setTab("notes")}
            >
              + Note
            </button>
            <button
              type="button"
              className="btn-ghost"
              id="drawer-add-task"
              style={{ fontSize: "0.7rem", padding: "0.3rem 0.6rem" }}
              onClick={() => setTab("tasks")}
            >
              + Task
            </button>
          </div>

          {/* tabs */}
          <div style={{ display: "flex", gap: "0.15rem", marginTop: "0.6rem" }}>
            {TABS.map((t) => (
              <button
                key={t}
                type="button"
                id={`drawer-tab-${t}`}
                onClick={() => setTab(t)}
                style={{
                  padding: "0.35rem 0.7rem",
                  fontSize: "0.72rem",
                  fontWeight: 700,
                  textTransform: "capitalize",
                  color: tab === t ? "var(--text-primary)" : "var(--text-muted)",
                  background: "transparent",
                  border: "none",
                  borderBottom: `2px solid ${tab === t ? "var(--accent)" : "transparent"}`,
                  cursor: "pointer",
                }}
              >
                {t}
                {t === "notes" && notes.length ? ` (${notes.length})` : ""}
                {t === "tasks" && tasks.filter((x) => x.status !== "done").length ? ` (${tasks.filter((x) => x.status !== "done").length})` : ""}
                {t === "related" && duplicates.length ? ` (${duplicates.length})` : ""}
              </button>
            ))}
          </div>
        </div>

        {/* body */}
        <div style={{ flex: 1, overflowY: "auto", padding: "0.8rem 1rem 1.5rem" }}>
          {tab === "info" ? (
            <InfoTab lead={lead} pipeline={pipeline} lanes={lanes} config={config} precheck={precheck} onConfigureAgent={onConfigureAgent} />
          ) : null}
          {tab === "timeline" ? <TimelineTab lead={lead} /> : null}
          {tab === "notes" ? <NotesTab leadId={lead.id} notes={notes} /> : null}
          {tab === "tasks" ? <TasksTab leadId={lead.id} tasks={tasks} /> : null}
          {tab === "related" ? <RelatedTab lead={lead} duplicates={duplicates} calls={calls} /> : null}
        </div>
      </aside>

      {compose ? <ComposeModal lead={lead} channel={compose} onClose={() => setCompose(null)} /> : null}
    </>
  );
}

// ─── verification select ─────────────────────────────────────────────────────

function VerificationSelect({ lead }: { lead: CrmLead }) {
  const meta: Record<VerificationStatus, { label: string; color: string }> = {
    unverified: { label: "Unverified", color: "var(--slate-400)" },
    verified: { label: "Verified", color: "var(--green-500)" },
    invalid: { label: "Invalid", color: "var(--rose-500)" },
    wrong_person: { label: "Wrong person", color: "var(--amber-500)" },
  };
  const m = meta[lead.verificationStatus];
  return (
    <select
      id="drawer-verification"
      className="input"
      value={lead.verificationStatus}
      onChange={(e) => setVerification(lead.id, e.target.value as VerificationStatus)}
      style={{
        width: 120,
        padding: "0.3rem 0.4rem",
        fontSize: "0.68rem",
        fontWeight: 700,
        color: m.color,
        border: `1px solid color-mix(in srgb, ${m.color} 33.3333%, transparent)`,
      }}
      title="Verification status"
    >
      {Object.entries(meta).map(([k, v]) => (
        <option key={k} value={k} style={{ color: "var(--text-primary)" }}>
          {v.label}
        </option>
      ))}
    </select>
  );
}

// ─── info tab ────────────────────────────────────────────────────────────────

function InfoTab({
  lead,
  pipeline,
  lanes,
  config,
  precheck,
  onConfigureAgent,
}: {
  lead: CrmLead;
  pipeline: Pipeline;
  lanes: { id: string; name: string; color: string }[];
  config: ReturnType<typeof useAgentConfig>;
  precheck: { dnd: boolean; consent: boolean; quietHoursOk: boolean; localTime: string; agentActive: boolean };
  onConfigureAgent: (tab?: ReadinessCheck["fix"]) => void;
}) {
  const db = useCrm();
  const [grantFor, setGrantFor] = useState<Channel | null>(null);
  const [clearDnc, setClearDnc] = useState(false);
  const canGrant = can("consent.grant");
  const stopForInfo = stopReasonFor(lead.id);
  const lane = lanes.find((l) => l.id === lead.laneId);
  const wonLane = lanes.find((l) => l.name.toLowerCase() === "won" || (l as { stageKind?: string }).stageKind === "won");
  const isWon = lead.wonAt !== undefined || (wonLane && lead.laneId === wonLane.id);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
      {/* contact */}
      <Section title="Contact">
        <EditField label="Email" value={lead.email} onSave={(v) => editLeadField(lead.id, "email", v)} id="drawer-email" />
        <EditField label="Phone" value={lead.phone} onSave={(v) => editLeadField(lead.id, "phone", v)} id="drawer-phone" />
        {lead.timezone ? <KV k="Timezone" v={lead.timezone} /> : null}
      </Section>

      {/* stage info */}
      <Section title="Stage">
        <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.78rem", color: "var(--text-primary)", fontWeight: 700 }}>
          <StageDot color={lane?.color ?? "var(--c-666666)"} />
          {lane?.name ?? "—"}
        </div>
        {lead.lostReason ? <KV k="Lost reason" v={lead.lostReason} /> : null}
        {isWon ? <KV k="Won amount" v={lead.wonAmount ? fmtMoney(lead.wonAmount) : "—"} /> : null}
        <KV k="Calls so far" v={String(lead.callAttempts)} />
        <KV k="Last contacted" v={lead.lastContactedAt ? timeAgo(lead.lastContactedAt) : "never"} />
        <KV k="Local time" v={precheck.localTime} />
      </Section>

      {/* consent matrix */}
      <Section title="Consent">
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          {(["sms", "call", "email"] as Channel[]).map((ch) => {
            const st = consentOf(lead.id, ch);
            const suppressed = isSuppressed(db, ch, lead);
            const color = st === "granted" ? "var(--green-500)" : st === "withdrawn" ? "var(--rose-500)" : "var(--slate-400)";
            const recs = db.consentRecords.filter((r) => r.leadId === lead.id && r.channel === ch).sort((a, b) => a.at - b.at);
            const rec = recs[recs.length - 1];
            return (
              <div
                key={ch}
                style={{
                  flex: 1,
                  minWidth: 110,
                  border: `1px solid color-mix(in srgb, ${color} 26.6667%, transparent)`,
                  background: `color-mix(in srgb, ${color} 6.2745%, transparent)`,
                  borderRadius: "var(--radius-md)",
                  padding: "0.5rem",
                }}
              >
                <div style={{ fontSize: "0.66rem", fontWeight: 800, color, textTransform: "uppercase" }}>{CHANNEL_LABEL[ch]}</div>
                <div style={{ fontSize: "0.72rem", color: "var(--text-secondary)", marginTop: "0.15rem" }}>
                  {st === "granted" ? "Granted" : st === "withdrawn" ? "Withdrawn" : "No record"}
                  {suppressed ? " · suppressed" : ""}
                  {rec ? ` · ${timeAgo(rec.at)}` : ""}
                </div>
                {rec?.consentText ? (
                  <div style={{ fontSize: "0.62rem", color: "var(--text-muted)", marginTop: "0.15rem", fontStyle: "italic" }}>
                    “{rec.consentText}”{rec.method ? ` · ${rec.method}` : ""}
                    {rec.grantedBy ? ` · by ${rec.grantedBy}` : ""}
                  </div>
                ) : null}
                <div style={{ display: "flex", gap: "0.3rem", marginTop: "0.35rem" }}>
                  <button
                    type="button"
                    className="btn-ghost"
                    id={`consent-grant-${ch}`}
                    disabled={!canGrant}
                    title={canGrant ? "Record consent with source, evidence and attestation" : deniedReason("consent.grant", currentUser(db).role)}
                    style={{ fontSize: "0.64rem", padding: "0.2rem 0.4rem", opacity: canGrant ? 1 : 0.5, cursor: canGrant ? "pointer" : "not-allowed" }}
                    onClick={() => setGrantFor(ch)}
                  >
                    Grant
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    id={`consent-revoke-${ch}`}
                    disabled={!canGrant}
                    title={canGrant ? "Revoke consent — queued actions on this channel are cancelled" : deniedReason("consent.grant", currentUser(db).role)}
                    style={{
                      fontSize: "0.64rem",
                      padding: "0.2rem 0.4rem",
                      color: "var(--rose-500)",
                      opacity: canGrant ? 1 : 0.5,
                      cursor: canGrant ? "pointer" : "not-allowed",
                    }}
                    onClick={() => {
                      const res = recordConsent({
                        leadId: lead.id,
                        channel: ch,
                        status: "withdrawn",
                        source: "manual",
                        actor: "user",
                        text: "Withdrawn manually by user",
                      });
                      if (!res.ok) toast(res.error ?? "Revoke denied", "error");
                      else toast(`${CHANNEL_LABEL[ch]} consent revoked — queued actions cancelled`, "success");
                    }}
                  >
                    Revoke
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        {lead.phone ? (
          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap", marginTop: "0.6rem" }}>
            <button
              type="button"
              className="btn-ghost"
              id="simulate-optout"
              style={{ fontSize: "0.68rem", padding: "0.25rem 0.55rem", color: "var(--rose-500)", border: "1px dashed color-mix(in srgb, var(--rose-500) 45%, transparent)" }}
              onClick={() => {
                const res = handleOptOut(lead.id, "STOP", "sms");
                if (!res.ok) toast(res.error ?? "Keyword not tracked", "warn");
                else toast(`Auto-reply sent: “${res.reply}”`, "success");
              }}
            >
              Simulate inbound “STOP”
            </button>
            <span style={{ fontSize: "0.64rem", color: "var(--text-muted)" }}>
              §7.1.4 — keyword list → auto-reply → suppression write
            </span>
          </div>
        ) : null}
        <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.76rem", color: "var(--text-secondary)", marginTop: "0.6rem", cursor: "pointer" }}>
          <input
            id="drawer-dnc"
            type="checkbox"
            checked={lead.doNotContact}
            onChange={(e) => {
              if (e.target.checked) {
                setDoNotContact(lead.id, true, "call");
                toast("Marked do-not-contact", "warn");
              } else {
                // AC10 — clearing is admin-only and needs a written reason.
                setClearDnc(true);
              }
            }}
          />
          Do not contact (hard stop for agent + team)
        </label>
        {clearDnc ? <ClearDncDialog lead={lead} onClose={() => setClearDnc(false)} /> : null}
      </Section>

      {/* agent state — §9 */}
      <Section title="AI agent">
        {!config ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
            <div style={{ fontSize: "0.76rem", fontWeight: 700, color: "var(--text-primary)" }}>No agent configured for this pipeline</div>
            <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>
              Nothing will contact this lead automatically. Configure the agent to run a consent-aware cadence.
            </div>
            <button
              type="button"
              className="btn-primary"
              id="drawer-configure-agent"
              style={{ alignSelf: "flex-start", fontSize: "0.74rem", padding: "0.4rem 0.8rem" }}
              onClick={() => onConfigureAgent("setup")}
            >
              ⚙ Configure agent
            </button>
          </div>
        ) : (
          <AgentStateSection lead={lead} config={config} precheck={precheck} stop={stopForInfo} onConfigureAgent={onConfigureAgent} onGrantConsent={setGrantFor} />
        )}
      </Section>

      {/* source snapshot */}
      <Section title="Source">
        {lead.auditId ? (
          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap", fontSize: "0.74rem", marginBottom: "0.2rem" }}>
            <span style={{ color: "var(--text-muted)", minWidth: 90 }}>AI Audit</span>
            {lead.auditScore != null ? <span className={`badge ${lead.auditScore >= 65 ? "badge-success" : lead.auditScore >= 40 ? "badge-warning" : "badge-danger"}`} style={{ fontSize: "0.62rem" }}>Score {lead.auditScore}</span> : null}
            <a href={`/ai-audit/${lead.auditId}`} style={{ color: "var(--accent-light)" }}>View report</a>
            {lead.sourceMeta?.url ? <a href={lead.sourceMeta.url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent-light)" }}>Maps</a> : null}
          </div>
        ) : null}
        {lead.origin ? <KV k="Origin" v={lead.origin === "lead_finder" ? "Lead Finder" : lead.origin === "ai_audit" ? "AI Audit" : lead.origin === "form" ? "Form" : "Manual"} /> : null}
        {lead.sourceMeta?.pageTitle ? <KV k="Page" v={lead.sourceMeta.pageTitle} /> : null}
        {lead.sourceMeta?.url ? <KV k="URL" v={lead.sourceMeta.url} /> : null}
        {lead.sourceMeta?.referrer ? <KV k="Referrer" v={lead.sourceMeta.referrer} /> : null}
        {lead.sourceMeta?.device ? <KV k="Device" v={lead.sourceMeta.device} /> : null}
        {lead.sourceMeta?.utm && Object.keys(lead.sourceMeta.utm).length > 0 ? (
          <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap", marginTop: "0.3rem" }}>
            {Object.entries(lead.sourceMeta.utm).map(([k, v]) => (
              <span key={k} className="badge badge-neutral" style={{ fontSize: "0.58rem" }}>
                {k}={v}
              </span>
            ))}
          </div>
        ) : null}
        {lead.formSnapshot.length > 0 ? (
          <div style={{ marginTop: "0.4rem", display: "flex", flexDirection: "column", gap: "0.3rem" }}>
            {lead.formSnapshot.map((f) => (
              <div key={f.question + f.order} style={{ fontSize: "0.72rem" }}>
                <span style={{ color: "var(--text-muted)" }}>{f.question}</span>{" "}
                <span style={{ color: "var(--text-primary)", fontWeight: 600 }}>{f.answer || "—"}</span>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>No form snapshot captured.</div>
        )}
      </Section>

      {/* tags */}
      <Section title="Tags">
        <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap", alignItems: "center" }}>
          {db.tags.map((t) => {
            const on = lead.tagIds.includes(t.id);
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => toggleTagOnLead(lead.id, t.id)}
                style={{
                  fontSize: "0.64rem",
                  fontWeight: 700,
                  padding: "0.2rem 0.5rem",
                  borderRadius: "var(--radius-pill)",
                  border: `1px solid ${on ? t.color : "var(--border)"}`,
                  background: on ? `color-mix(in srgb, ${t.color} 13.3333%, transparent)` : "transparent",
                  color: on ? t.color : "var(--text-muted)",
                  cursor: "pointer",
                }}
              >
                {t.name}
              </button>
            );
          })}
          <button
            type="button"
            className="btn-ghost"
            style={{ fontSize: "0.66rem", padding: "0.2rem 0.4rem" }}
            onClick={async () => {
              const name = (await promptDialog("Tag name?"));
              if (!name?.trim()) return;
              const id = ensureTag(name.trim(), "var(--indigo-500)");
              toggleTagOnLead(lead.id, id);
            }}
          >
            + tag
          </button>
        </div>
      </Section>

      {/* danger zone */}
      <Section title="Danger zone">
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn-ghost"
            id="drawer-delete"
            style={{ fontSize: "0.72rem", color: "var(--rose-500)" }}
            onClick={async () => {
              const ok = await confirmDialog(`Delete ${lead.name}? Notes, tasks and history are removed.`, {
                title: "Delete lead",
                confirmLabel: "Delete",
                danger: true,
              });
              if (!ok) return;
              deleteLead(lead.id);
              toast("Lead deleted", "success");
            }}
          >
            Delete lead
          </button>
          <button
            type="button"
            className="btn-ghost"
            id="drawer-anonymize"
            style={{ fontSize: "0.72rem", color: "var(--amber-500)" }}
            onClick={async () => {
              const ok = await confirmDialog(
                `Anonymize ${lead.name}? PII is erased; a suppression hash keeps them uncontactable.`,
                { title: "Anonymize lead", confirmLabel: "Anonymize" },
              );
              if (!ok) return;
              deleteLead(lead.id, { anonymize: true });
              toast("Lead anonymized", "success");
            }}
          >
            Anonymize (GDPR)
          </button>
        </div>
      </Section>
      <span hidden data-pipeline-id={pipeline.id} />
      {grantFor ? <GrantConsentDialog lead={lead} defaultChannel={grantFor} onClose={() => setGrantFor(null)} /> : null}
    </div>
  );
}

// ─── §9 agent state (stop reason · precheck chips · CTAs) ───────────────────

function AgentStateSection({
  lead,
  config,
  precheck,
  stop,
  onConfigureAgent,
  onGrantConsent,
}: {
  lead: CrmLead;
  config: NonNullable<ReturnType<typeof useAgentConfig>>;
  precheck: { dnd: boolean; consent: boolean; quietHoursOk: boolean; localTime: string; agentActive: boolean };
  stop: StopReason | null;
  onConfigureAgent: (tab?: ReadinessCheck["fix"]) => void;
  onGrantConsent: (ch: Channel) => void;
}) {
  const db = useCrm();
  const chips = precheckChipsFor(lead.id);
  const nextChannel = nextChannelForLead(db, lead, config);
  const stepCount = Math.max(1, db.playbookSteps.filter((s) => s.agentConfigId === config.id).length);
  const nextConsent = nextChannel ? consentOf(lead.id, nextChannel) : "granted";

  const runStopCta = (s: StopReason) => {
    if (s.cta === "Grant consent") {
      onGrantConsent(nextChannel ?? "call");
      return;
    }
    if (s.cta === "Resume agent") {
      resumeLeadAgent(lead.id);
      toast("Agent resumed on this lead", "success");
      return;
    }
    if (s.code === "agent_paused_org") {
      const res = setOrgAgentPause(false, "Resumed from the lead drawer");
      toast(res.ok ? "Org-wide pause lifted" : res.error ?? "Resume denied", res.ok ? "success" : "warn");
      return;
    }
    if (s.code === "agent_paused_pipeline") {
      // Permission-gated at the store; the overview surfaces the reason when denied.
      const res = resumeAgentPipeline(lead.pipelineId);
      toast(res.ok ? "Agent resumed" : res.error ?? "Resume denied", res.ok ? "success" : "warn");
      return;
    }
    if (s.code === "handoff_needed") {
      takeoverLead(lead.id);
      toast("You have the lead — the agent is holding", "success");
      return;
    }
    // §9.2 — every other reason deep-links to the tab that fixes it.
    onConfigureAgent(s.fixTab);
  };

  const chipClick = (chip: { id: string; action?: string }) => {
    if (chip.action === "consent") {
      onGrantConsent(chip.id as Channel);
      return;
    }
    if (chip.action === "unpause") {
      resumeLeadAgent(lead.id);
      return;
    }
    onConfigureAgent("overview");
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
        <StatusDot
          color={lead.doNotContact || lead.agentPaused ? "var(--amber-500)" : lead.agentRunStatus === "scheduled" ? "var(--emerald-500)" : "var(--gray-500)"}
          label={
            lead.doNotContact
              ? "DNC"
              : lead.agentPaused
                ? "Held by human"
                : lead.agentRunStatus === "scheduled"
                  ? `Next step ${lead.agentNextRunAt ? timeAgo(lead.agentNextRunAt) : "soon"}`
                  : lead.agentStoppedReason ?? "Idle"
          }
        />
        <span style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>
          step {Math.min(lead.agentStepIndex + 1, stepCount)}/{stepCount} · {precheck.localTime}
        </span>
      </div>

      {/* §9.3 — one stop reason, with a CTA that resolves it */}
      {stop ? (
        <div
          id="drawer-stop-reason"
          style={{
            display: "flex",
            gap: "0.4rem",
            alignItems: "center",
            border: "1px solid color-mix(in srgb, var(--amber-500) 40%, transparent)",
            background: "color-mix(in srgb, var(--amber-500) 8%, transparent)",
            borderRadius: "var(--radius-md)",
            padding: "0.45rem 0.6rem",
            flexWrap: "wrap",
          }}
        >
          <span className="badge badge-warning" style={{ fontSize: "0.56rem" }}>
            {stop.code}
          </span>
          <span style={{ fontSize: "0.72rem", color: "var(--text-primary)", flex: 1, minWidth: 130 }}>{stop.message}</span>
          {stop.cta ? (
            <button
              type="button"
              className="btn-secondary"
              id="drawer-stop-cta"
              style={{ fontSize: "0.66rem", padding: "0.25rem 0.55rem" }}
              onClick={() => runStopCta(stop)}
            >
              {stop.cta}
            </button>
          ) : null}
        </div>
      ) : (
        <div style={{ fontSize: "0.72rem", color: "var(--emerald-500)", fontWeight: 700 }}>✓ Active — following the playbook cadence</div>
      )}

      {/* §9.2 — precheck chips (failing ones are clickable) */}
      <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap" }} id="drawer-precheck">
        {chips.map((chip) => (
          <button
            key={chip.id}
            type="button"
            id={`precheck-chip-${chip.id}`}
            onClick={() => {
              if (!chip.ok && chip.action) chipClick(chip);
            }}
            title={
              chip.ok
                ? `${chip.label}: OK`
                : chip.action === "consent"
                  ? `${chip.label} missing — click to record consent with evidence`
                  : chip.action === "agent"
                    ? `${chip.label} failing — click to open agent settings`
                    : chip.note ?? `${chip.label}: failing`
            }
            style={{
              fontSize: "0.64rem",
              fontWeight: 700,
              padding: "0.2rem 0.5rem",
              borderRadius: "var(--radius-pill)",
              border: `1px solid ${chip.ok ? "color-mix(in srgb, var(--green-500) 45%, transparent)" : "color-mix(in srgb, var(--rose-500) 50%, transparent)"}`,
              background: chip.ok ? "color-mix(in srgb, var(--green-500) 10%, transparent)" : "color-mix(in srgb, var(--rose-500) 10%, transparent)",
              color: chip.ok ? "var(--green-500)" : "var(--rose-500)",
              cursor: !chip.ok && chip.action ? "pointer" : "default",
            }}
          >
            {chip.ok ? "✓" : "✗"} {chip.label}
            {chip.note ? ` ${chip.note}` : ""}
          </button>
        ))}
      </div>

      {/* §9.5 — compliance-safe wording (never suggests contacting "at your own risk") */}
      {nextChannel && nextConsent !== "granted" && !lead.doNotContact ? (
        <div style={{ fontSize: "0.7rem", color: "var(--amber-500)", lineHeight: 1.5 }}>
          {nextChannel === "call"
            ? "No call consent on record — the agent will not call this lead. Record consent with evidence, or contact the lead through a channel you have consent for."
            : `No ${CHANNEL_LABEL[nextChannel]} consent on record — the agent will not contact this lead on ${CHANNEL_LABEL[nextChannel]}. Record consent with evidence, or contact the lead through a channel you have consent for.`}
        </div>
      ) : null}
      {lead.agentStoppedReason ? <KV k="Why stopped" v={lead.agentStoppedReason} /> : null}
    </div>
  );
}

// ─── §9.4 — grant consent with source + evidence + attestation ───────────────

function GrantConsentDialog({ lead, defaultChannel, onClose }: { lead: CrmLead; defaultChannel: Channel; onClose: () => void }) {
  const db = useCrm();
  const [channel, setChannel] = useState<Channel>(defaultChannel);
  const [source, setSource] = useState<ConsentRecord["source"]>("manual");
  const [method, setMethod] = useState<NonNullable<ConsentRecord["method"]>>("verbal");
  const [note, setNote] = useState("");
  const [url, setUrl] = useState("");
  const [attested, setAttested] = useState(false);
  const user = currentUser(db);

  const submit = () => {
    if (!attested) {
      toast("Confirm the attestation before recording consent", "warn");
      return;
    }
    if ((source === "manual" || source === "verbal") && !note.trim()) {
      toast("Add an evidence note — how was consent obtained?", "warn");
      return;
    }
    const res = recordConsent({
      leadId: lead.id,
      channel,
      status: "granted",
      source,
      actor: "user",
      method,
      evidenceNote: note.trim() || undefined,
      evidenceUrl: url.trim() || undefined,
      attested,
      grantedBy: user.name,
      text: `${method === "verbal" ? "Verbal consent" : "Written consent"}${note.trim() ? ` — ${note.trim()}` : ""}`,
    });
    if (!res.ok) {
      toast(res.error ?? "Consent not recorded", "error");
      return;
    }
    toast(`${CHANNEL_LABEL[channel]} consent recorded (source: ${source}, by ${user.name})`, "success");
    onClose();
  };

  return (
    <Modal
      id="grant-consent-dialog"
      title={`Grant ${CHANNEL_LABEL[channel]} consent`}
      subtitle={`${lead.name} · ${lead.phone || lead.email}`}
      onClose={onClose}
      width={470}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-primary" id="grant-consent-confirm" onClick={submit}>
            Record consent
          </button>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <Field label="Channel" htmlFor="grant-channel">
            <select id="grant-channel" className="input" value={channel} onChange={(e) => setChannel(e.target.value as Channel)}>
              <option value="sms">SMS</option>
              <option value="call">Call</option>
              <option value="email">Email</option>
            </select>
          </Field>
          <Field label="Source" htmlFor="grant-source">
            <select id="grant-source" className="input" value={source} onChange={(e) => setSource(e.target.value as ConsentRecord["source"])}>
              <option value="manual">Entered manually</option>
              <option value="verbal">Verbal (call/WhatsApp)</option>
              <option value="page_form">Page form (already linked)</option>
              <option value="import">Imported list</option>
              <option value="api">API</option>
            </select>
          </Field>
        </div>
        <Field label="How was consent obtained?" htmlFor="grant-method">
          <select id="grant-method" className="input" value={method} onChange={(e) => setMethod(e.target.value as NonNullable<ConsentRecord["method"]>)}>
            <option value="form">Signed/ticked form</option>
            <option value="verbal">Verbal agreement (recorded)</option>
            <option value="written">Written (email/WhatsApp)</option>
            <option value="import">List import with proof</option>
            <option value="other">Other</option>
          </select>
        </Field>
        <Field label="Evidence note" htmlFor="grant-evidence" hint="Stored with the record — who, when, in what words.">
          <textarea
            id="grant-evidence"
            className="input"
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder='e.g. "Lead said yes, call me on this number" — recorded on call, 14:05'
            style={{ fontSize: "0.74rem", width: "100%" }}
          />
        </Field>
        <Field label="Evidence link (optional)" htmlFor="grant-evidence-url">
          <input id="grant-evidence-url" className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://… recording / form / doc" style={{ fontSize: "0.74rem" }} />
        </Field>
        <label style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start", fontSize: "0.74rem", color: "var(--text-secondary)", cursor: "pointer", border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.5rem 0.6rem" }}>
          <input id="grant-attest" type="checkbox" checked={attested} onChange={(e) => setAttested(e.target.checked)} style={{ marginTop: 2 }} />
          <span>
            I attest this lead actually gave consent for <strong>{CHANNEL_LABEL[channel]}</strong> outreach, and the evidence above is accurate.
          </span>
        </label>
        <div style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>
          Records: channel · status · source · method · evidence · attestation · granted by <strong>{user.name}</strong> · timestamp — shown on the Consent card.
        </div>
      </div>
    </Modal>
  );
}

// ─── AC10 — clearing do-not-contact: admin-only, reason required ─────────────

function ClearDncDialog({ lead, onClose }: { lead: CrmLead; onClose: () => void }) {
  const db = useCrm();
  const user = currentUser(db);
  const isAdmin = user.role === "owner" || user.role === "admin";
  const [reason, setReason] = useState("");

  const submit = () => {
    if (!isAdmin) {
      toast("Only an owner or admin can clear do-not-contact", "error");
      return;
    }
    if (!reason.trim()) {
      toast("A written reason is required to clear DNC", "warn");
      return;
    }
    setDoNotContact(lead.id, false, "call", { reason: reason.trim(), actor: user.name, actorRole: user.role });
    toast(`DNC cleared by ${user.name} — logged to the lead timeline`, "success");
    onClose();
  };

  return (
    <Modal
      id="clear-dnc-dialog"
      title="Clear do-not-contact"
      subtitle={`${lead.name} · ${lead.phone || lead.email}`}
      onClose={onClose}
      width={440}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Keep blocked
          </button>
          <button type="button" className="btn-danger" id="clear-dnc-confirm" style={{ opacity: !isAdmin || !reason.trim() ? 0.5 : 1 }} onClick={submit}>
            Clear DNC
          </button>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
        {!isAdmin ? (
          <div style={{ fontSize: "0.74rem", color: "var(--rose-500)", fontWeight: 700 }}>
            Your role ({user.role}) cannot clear do-not-contact — an owner or admin must do this.
          </div>
        ) : null}
        <div style={{ fontSize: "0.74rem", color: "var(--text-secondary)" }}>
          Clearing removes the suppression and allows the agent and team to contact this lead again. The reason and your name are written to the lead timeline.
        </div>
        <Field label="Reason (required)" htmlFor="clear-dnc-reason" hint="Auditable — visible on the Timeline.">
          <textarea
            id="clear-dnc-reason"
            className="input"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder='e.g. "Lead confirmed via WhatsApp they still want quotes — 20 Oct"'
            style={{ fontSize: "0.74rem", width: "100%" }}
          />
        </Field>
        <div style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>
          Cleared by: <strong>{user.name}</strong> ({user.role})
        </div>
      </div>
    </Modal>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      style={{
        border: "1px solid var(--border)",
        borderRadius: "var(--radius-md)",
        padding: "0.7rem 0.8rem",
        background: "var(--bg-elevated)",
      }}
    >
      <div style={{ fontSize: "0.66rem", fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--text-label)", marginBottom: "0.5rem" }}>
        {title}
      </div>
      {children}
    </section>
  );
}

function KV({ k, v }: { k: string; v: string }) {
  return (
    <div style={{ display: "flex", gap: "0.5rem", fontSize: "0.74rem", marginTop: "0.25rem" }}>
      <span style={{ color: "var(--text-muted)", minWidth: 90 }}>{k}</span>
      <span style={{ color: "var(--text-primary)", wordBreak: "break-word" }}>{v}</span>
    </div>
  );
}

function EditField({ label, value, onSave, id }: { label: string; value: string; onSave: (v: string) => void; id: string }) {
  return (
    <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.74rem", marginBottom: "0.35rem" }}>
      <span style={{ color: "var(--text-muted)", minWidth: 90 }}>{label}</span>
      <input
        id={id}
        className="input"
        defaultValue={value}
        key={`${id}-${value}`}
        onBlur={(e) => {
          const v = e.target.value.trim();
          if (v !== value) onSave(v);
        }}
        style={{ flex: 1, padding: "0.3rem 0.5rem", fontSize: "0.74rem" }}
      />
    </div>
  );
}

// ─── timeline tab ────────────────────────────────────────────────────────────

const TIMELINE_FILTERS: { key: TimelineKind | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "agent", label: "Agent" },
  { key: "call", label: "Calls" },
  { key: "stage", label: "Stages" },
  { key: "note", label: "Notes" },
  { key: "task", label: "Tasks" },
  { key: "consent", label: "Consent" },
];

const KIND_ICON: Record<TimelineKind, string> = {
  stage: "🔀",
  note: "📝",
  call: "📞",
  task: "✅",
  agent: "🤖",
  consent: "🔒",
  edit: "✏️",
  system: "⚙️",
};

function TimelineTab({ lead }: { lead: CrmLead }) {
  const db = useCrm();
  const [filter, setFilter] = useState<TimelineKind | "all">("all");
  const items = useMemo(() => timelineOf(lead.id), [db, lead.id]);
  const visible = filter === "all" ? items : items.filter((i) => i.kind === filter);
  return (
    <div>
      {/* demo inbound-reply chips */}
      <div
        style={{
          border: "1px dashed var(--border-accent)",
          borderRadius: "var(--radius-md)",
          padding: "0.55rem 0.65rem",
          marginBottom: "0.7rem",
          background: "var(--accent-glow)",
        }}
      >
        <div style={{ fontSize: "0.64rem", fontWeight: 800, color: "var(--accent-light)", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: "0.35rem" }}>
          Simulate inbound reply (demo)
        </div>
        <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
          {[
            { label: "“STOP”", text: "STOP" },
            { label: "“Yes interested, tell me more”", text: "Yes I am interested, tell me more" },
            { label: "“Not interested”", text: "Not interested take me off" },
            { label: "“Can we talk tomorrow?”", text: "Can we talk tomorrow afternoon?" },
          ].map((c) => (
            <button
              key={c.label}
              type="button"
              className="btn-secondary"
              style={{ fontSize: "0.66rem", padding: "0.25rem 0.5rem" }}
              onClick={() => {
                handleInboundReply(lead.id, c.text);
                toast("Inbound reply processed by the Policy Gate", "info");
              }}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: "flex", gap: "0.25rem", flexWrap: "wrap", marginBottom: "0.7rem" }}>
        {TIMELINE_FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            style={{
              fontSize: "0.66rem",
              fontWeight: 700,
              padding: "0.22rem 0.55rem",
              borderRadius: "var(--radius-pill)",
              border: `1px solid ${filter === f.key ? "var(--accent)" : "var(--border)"}`,
              background: filter === f.key ? "var(--accent-glow)" : "transparent",
              color: filter === f.key ? "var(--accent-light)" : "var(--text-muted)",
              cursor: "pointer",
            }}
          >
            {f.label}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", textAlign: "center", padding: "1.5rem 0" }}>
          Nothing here yet.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          {visible.map((item) => (
            <div
              key={item.id}
              style={{
                display: "flex",
                gap: "0.55rem",
                padding: "0.5rem 0.6rem",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius-md)",
                background: item.kind === "agent" ? "color-mix(in srgb, var(--indigo-500) 6%, transparent)" : "var(--bg-elevated)",
              }}
            >
              <span style={{ fontSize: "0.85rem", lineHeight: 1.4 }}>{KIND_ICON[item.kind]}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: "0.74rem", color: "var(--text-primary)", fontWeight: 600 }}>{item.title}</div>
                {item.detail ? (
                  <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.1rem", whiteSpace: "pre-wrap" }}>{item.detail}</div>
                ) : null}
                <div style={{ fontSize: "0.62rem", color: "var(--text-muted)", marginTop: "0.15rem" }}>{timeAgo(item.at)}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── notes tab ───────────────────────────────────────────────────────────────

function NotesTab({ leadId, notes }: { leadId: string; notes: ReturnType<typeof useCrm>["notes"] }) {
  const [draft, setDraft] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState("");

  return (
    <div>
      <div style={{ display: "flex", gap: "0.4rem", marginBottom: "0.8rem" }}>
        <textarea
          id="note-composer"
          className="input"
          rows={2}
          placeholder="Add a note… (Shift+Enter for newline)"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (draft.trim()) {
                addNote(leadId, draft);
                setDraft("");
              }
            }
          }}
          style={{ flex: 1, fontSize: "0.76rem" }}
        />
        <button
          type="button"
          className="btn-primary"
          id="note-submit"
          style={{ fontSize: "0.72rem", alignSelf: "flex-end" }}
          onClick={() => {
            if (!draft.trim()) return;
            addNote(leadId, draft);
            setDraft("");
          }}
        >
          Add
        </button>
      </div>
      {notes.length === 0 ? (
        <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", textAlign: "center", padding: "1rem 0" }}>No notes yet.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          {notes.map((n) => (
            <div
              key={n.id}
              style={{
                border: `1px solid ${n.pinned ? "var(--border-accent)" : "var(--border)"}`,
                borderRadius: "var(--radius-md)",
                padding: "0.55rem 0.65rem",
                background: n.pinned ? "var(--accent-glow)" : "var(--bg-elevated)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", marginBottom: "0.25rem" }}>
                <span style={{ fontSize: "0.68rem", fontWeight: 700, color: "var(--text-primary)" }}>{n.authorName}</span>
                <span style={{ fontSize: "0.62rem", color: "var(--text-muted)" }}>{timeAgo(n.createdAt)}</span>
                {n.editedAt ? <span style={{ fontSize: "0.6rem", color: "var(--text-muted)" }}>edited</span> : null}
                <div style={{ flex: 1 }} />
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ fontSize: "0.62rem", padding: "0.15rem 0.35rem" }}
                  onClick={() => togglePinNote(n.id)}
                  title={n.pinned ? "Unpin" : "Pin"}
                >
                  {n.pinned ? "📌" : "📍"}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ fontSize: "0.62rem", padding: "0.15rem 0.35rem" }}
                  onClick={() => {
                    setEditingId(n.id);
                    setEditBody(n.body);
                  }}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ fontSize: "0.62rem", padding: "0.15rem 0.35rem", color: "var(--rose-500)" }}
                  onClick={async () => {
                    const ok = await confirmDialog("Delete this note?", {
                      title: "Delete note",
                      confirmLabel: "Delete",
                      danger: true,
                    });
                    if (ok) deleteNote(n.id);
                  }}
                >
                  ✕
                </button>
              </div>
              {editingId === n.id ? (
                <div>
                  <textarea className="input" rows={3} value={editBody} onChange={(e) => setEditBody(e.target.value)} style={{ fontSize: "0.74rem" }} />
                  <div style={{ display: "flex", gap: "0.4rem", marginTop: "0.35rem" }}>
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ fontSize: "0.66rem", padding: "0.25rem 0.5rem" }}
                      onClick={() => {
                        updateNote(n.id, editBody);
                        setEditingId(null);
                      }}
                    >
                      Save
                    </button>
                    <button type="button" className="btn-ghost" style={{ fontSize: "0.66rem" }} onClick={() => setEditingId(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ fontSize: "0.74rem", color: "var(--text-secondary)", whiteSpace: "pre-wrap" }}>{n.body}</div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── tasks tab ───────────────────────────────────────────────────────────────

function TasksTab({ leadId, tasks }: { leadId: string; tasks: ReturnType<typeof useCrm>["tasks"] }) {
  const [title, setTitle] = useState("");
  const [dueAt, setDueAt] = useState(() => dateTimeLocal(Date.now() + 3_600_000));

  const snooze = (taskId: string, ms: number) => updateTask(taskId, { status: "snoozed", dueAt: Date.now() + ms });

  return (
    <div>
      <div style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.6rem", marginBottom: "0.8rem", background: "var(--bg-elevated)" }}>
        <div style={{ fontSize: "0.68rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", marginBottom: "0.4rem" }}>
          New task
        </div>
        <input
          id="task-title"
          className="input"
          placeholder="e.g. Confirm pricing with finance"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          style={{ fontSize: "0.76rem", marginBottom: "0.4rem" }}
        />
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
          <input
            id="task-due"
            className="input"
            type="datetime-local"
            value={dueAt}
            onChange={(e) => setDueAt(e.target.value)}
            style={{ fontSize: "0.72rem", flex: 1 }}
          />
          <button
            type="button"
            className="btn-primary"
            id="task-submit"
            style={{ fontSize: "0.72rem" }}
            onClick={() => {
              if (!title.trim()) {
                toast("Task needs a title.", "warn");
                return;
              }
              const t = new Date(dueAt).getTime();
              addTask({ leadId, title: title.trim(), dueAt: Number.isNaN(t) ? Date.now() + 3_600_000 : t });
              setTitle("");
              toast("Task added", "success");
            }}
          >
            Add
          </button>
        </div>
      </div>

      {tasks.length === 0 ? (
        <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", textAlign: "center", padding: "1rem 0" }}>No tasks.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
          {tasks.map((t) => {
            const overdue = isTaskOverdue(t);
            return (
              <div
                key={t.id}
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "0.5rem",
                  border: `1px solid ${overdue ? "color-mix(in srgb, var(--rose-500) 40%, transparent)" : "var(--border)"}`,
                  borderRadius: "var(--radius-md)",
                  padding: "0.5rem 0.6rem",
                  background: "var(--bg-elevated)",
                  opacity: t.status === "done" ? 0.55 : 1,
                }}
              >
                <input
                  type="checkbox"
                  checked={t.status === "done"}
                  aria-label={`Complete ${t.title}`}
                  onChange={() => updateTask(t.id, { status: t.status === "done" ? "open" : "done" })}
                  style={{ marginTop: 2 }}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: "0.76rem", fontWeight: 600, color: "var(--text-primary)", textDecoration: t.status === "done" ? "line-through" : "none" }}>
                    {t.title}
                  </div>
                  <div style={{ fontSize: "0.64rem", color: overdue ? "var(--red-400)" : "var(--text-muted)", marginTop: "0.1rem" }}>
                    {t.status === "done" ? "Done" : overdue ? `Overdue · due ${timeAgo(t.dueAt)}` : `Due ${timeAgo(t.dueAt)}`} · {t.assigneeName}
                  </div>
                </div>
                {t.status !== "done" ? (
                  <div style={{ display: "flex", gap: "0.2rem" }}>
                    <button type="button" className="btn-ghost" style={{ fontSize: "0.6rem", padding: "0.15rem 0.35rem" }} onClick={() => snooze(t.id, 15 * 60_000)}>
                      15m
                    </button>
                    <button type="button" className="btn-ghost" style={{ fontSize: "0.6rem", padding: "0.15rem 0.35rem" }} onClick={() => snooze(t.id, 60 * 60_000)}>
                      1h
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ fontSize: "0.6rem", padding: "0.15rem 0.35rem" }}
                      onClick={() => {
                        const d = new Date();
                        d.setDate(d.getDate() + 1);
                        d.setHours(10, 0, 0, 0);
                        snooze(t.id, d.getTime() - Date.now());
                      }}
                    >
                      Tom
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ─── related tab ─────────────────────────────────────────────────────────────

function RelatedTab({
  lead,
  duplicates,
  calls,
}: {
  lead: CrmLead;
  duplicates: CrmLead[];
  calls: ReturnType<typeof callsForLead>;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
      <Section title={`Possible duplicates (${duplicates.length})`}>
        {duplicates.length === 0 ? (
          <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>No duplicates by phone or email.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
            {duplicates.map((d) => (
              <div
                key={d.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.5rem",
                  border: "1px solid var(--border)",
                  borderRadius: "var(--radius-md)",
                  padding: "0.5rem 0.6rem",
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: "0.76rem", fontWeight: 700, color: "var(--text-primary)" }}>{d.name}</div>
                  <div style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>
                    {d.email || maskPhone(d.phone)} · created {timeAgo(d.createdAt)}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ fontSize: "0.66rem", padding: "0.25rem 0.5rem" }}
                  onClick={async () => {
                    const ok = await confirmDialog(`Merge “${d.name}” into “${lead.name}”? Tasks and notes are combined.`, {
                      title: "Merge leads",
                      confirmLabel: "Merge",
                    });
                    if (!ok) return;
                    mergeLeads(d.id, lead.id);
                    toast("Leads merged", "success");
                  }}
                >
                  Merge →
                </button>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section title={`Call history (${calls.length})`}>
        {calls.length === 0 ? (
          <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>No calls logged yet.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
            {calls.map((c) => (
              <div key={c.id} style={{ fontSize: "0.72rem", display: "flex", gap: "0.5rem", alignItems: "baseline" }}>
                <span style={{ color: "var(--text-primary)", fontWeight: 600 }}>{timeAgo(c.startedAt)}</span>
                <span style={{ color: "var(--text-muted)" }}>
                  {c.byAgent ? "🤖" : "👤"} {c.userName} · {c.durationS ? `${Math.round(c.durationS / 60)}m` : "no duration"}
                  {c.disposition ? ` · ${c.disposition.replace(/_/g, " ")}` : ""}
                </span>
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}

// ─── compose (manual SMS / email) ────────────────────────────────────────────

function ComposeModal({ lead, channel, onClose }: { lead: CrmLead; channel: Channel; onClose: () => void }) {
  const db = useCrm();
  const config = db.agentConfigs.find((c) => c.pipelineId === lead.pipelineId);
  const [body, setBody] = useState("");
  const blocked = lead.doNotContact || isSuppressed(db, channel, lead);
  const to = channel === "email" ? lead.email : lead.phone;

  const send = () => {
    if (!body.trim()) {
      toast("Write a message first.", "warn");
      return;
    }
    if (!to) {
      toast(`This lead has no ${channel === "email" ? "email" : "phone"} on file.`, "warn");
      return;
    }
    pushAction({
      id: `act_manual_${Date.now()}`,
      leadId: lead.id,
      agentConfigId: config?.id ?? "",
      actionType: channel === "email" ? "send_email" : "send_sms",
      channel,
      direction: "outbound",
      payload: { to, body: body.trim() },
      idempotencyKey: `manual:${lead.id}:${channel}:${Date.now()}`,
      policyDecision: "allowed",
      policyReason: "Manual send by human (not gated by agent policy)",
      status: "sent",
      cost: 0,
      at: Date.now(),
    });
    toast(`Manual ${channel.toUpperCase()} logged as sent`, "success");
    onClose();
  };

  return (
    <div
      onClick={onClose}
      style={{ position: "fixed", inset: 0, zIndex: 950, background: "color-mix(in srgb, var(--black) 60%, transparent)", display: "flex", alignItems: "center", justifyContent: "center", padding: "1rem" }}
    >
      <div onClick={(e) => e.stopPropagation()} className="animate-fade-up" style={{ width: "min(100%, 420px)", background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: "var(--radius-lg)", padding: "1rem" }}>
        <div style={{ fontWeight: 800, fontSize: "0.9rem", color: "var(--text-primary)", marginBottom: "0.2rem" }}>
          Send {channel.toUpperCase()} to {lead.name}
        </div>
        <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginBottom: "0.7rem" }}>
          To: {to || "—"} · logged as a manual human message in the timeline
        </div>
        {blocked ? (
          <div style={{ fontSize: "0.74rem", color: "var(--red-400)", marginBottom: "0.5rem" }}>
            ⚠️ This lead is DNC or suppressed on this channel. Sending would violate their opt-out.
          </div>
        ) : null}
        <textarea
          className="input"
          rows={4}
          autoFocus
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={channel === "sms" ? "Hi {name}, …" : "Subject + body…"}
          style={{ fontSize: "0.78rem", width: "100%" }}
        />
        <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", marginTop: "0.8rem" }}>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-primary" disabled={blocked} style={{ opacity: blocked ? 0.5 : 1 }} onClick={send}>
            Send
          </button>
        </div>
      </div>
    </div>
  );
}
