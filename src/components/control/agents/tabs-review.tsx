"use client";

import { useState } from "react";
import { DataTable, fmtTime, td, tdStrong } from "@/components/control/ui";
import { FILE_KIND_LABEL, type Suggestion } from "@/lib/agents/types";
import { Panel, SideBySide, pct, type ProfileApi } from "./shared";
import { alertDialog, confirmDialog } from "@/components/ui/dialogs";

type P = { p: NonNullable<ProfileApi["profile"]>; a: ProfileApi };

// ─── Learn from data ──────────────────────────────────────────────────────────────────────────────────────────────

export function LearnTab({ p, a }: P) {
  const [busy, setBusy] = useState(false);
  const rated = p.runs.filter((r) => r.source === "run");
  const down = rated.filter((r) => r.rating === "down").length;
  const edited = rated.filter((r) => r.edited).length;
  const failed = rated.filter((r) => !r.ok).length;
  const lastTest = p.testRuns[0];
  const pending = p.suggestions.filter((s) => s.status === "pending").length;
  const run = async () => {
    setBusy(true);
    await a.act({ action: "learn" }, "Finished. New ideas are on the Improve skills tab.");
    setBusy(false);
  };
  return (
    <Panel title="Learn from data" subtitle="A job reads this agent's recent runs, the ones people rated down or edited, and its failed tests, with emails, phone numbers and keys removed first. It writes suggestions only. It can never change tiers, guardrails or connectors, and nothing it proposes goes live until you approve and publish it.">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "0.6rem", marginBottom: "1rem", fontSize: "0.8rem" }}>
        <div className="card"><b>{rated.length}</b><div style={{ color: "var(--text-muted)" }}>recent runs</div></div>
        <div className="card"><b>{down}</b><div style={{ color: "var(--text-muted)" }}>rated 👎</div></div>
        <div className="card"><b>{edited}</b><div style={{ color: "var(--text-muted)" }}>edited by a person</div></div>
        <div className="card"><b>{failed}</b><div style={{ color: "var(--text-muted)" }}>failed</div></div>
        <div className="card"><b>{lastTest ? `${lastTest.passed}/${lastTest.total}` : "—"}</b><div style={{ color: "var(--text-muted)" }}>last tests passed</div></div>
      </div>
      <div style={{ display: "flex", gap: "0.6rem", alignItems: "center", flexWrap: "wrap" }}>
        <button className="btn-primary" disabled={busy || p.agent.cls === "C"} onClick={() => void run()}>{busy ? "Reading the data…" : "Run the learning job now"}</button>
        {pending ? <span className="badge badge-accent">{pending} suggestion{pending > 1 ? "s" : ""} waiting</span> : null}
        {p.agent.cls === "C" ? <span style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>This agent has no prompt to improve.</span> : null}
      </div>
      <p style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: "0.8rem" }}>It needs an Anthropic key and counts toward this agent&apos;s monthly cap. You can also put it on a schedule (Scheduling tab).</p>
    </Panel>
  );
}

// ─── Improve skills ───────────────────────────────────────────────────────────────────────────────────────────────

function SuggestionCard({ s, a }: { s: Suggestion; a: ProfileApi }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const label = s.target === "file" ? `${s.fileKind ? FILE_KIND_LABEL[s.fileKind] : "File"} · ${s.filePath}` : s.target === "role" ? "Role" : "Instructions";
  const decide = async (action: "approve-suggestion" | "reject-suggestion") => {
    setBusy(true);
    const r = await a.act({ action, id: s.id, note }, action === "approve-suggestion" ? "Approved: a draft was made and tested." : "Rejected.");
    setBusy(false);
    if (r.ok && action === "approve-suggestion") {
      const t = r.tests as { passed: number; total: number } | null | undefined;
      if (t) (await alertDialog(`Draft created. Tests on the draft: ${t.passed}/${t.total} passed. Publish it from the Review tab.`));
    }
  };
  return (
    <div className="card" style={{ marginBottom: "0.9rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.5rem" }}>
        <b style={{ fontSize: "0.86rem" }}>{label}</b>
        <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>from {s.source} · {fmtTime(s.createdAt)}{s.evidenceRunIds.length ? ` · ${s.evidenceRunIds.length} runs as evidence` : ""}</span>
      </div>
      <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", margin: "0 0 0.7rem" }}>{s.rationale}</p>
      <SideBySide before={s.before} after={s.after} />
      {s.status === "pending" ? (
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.8rem" }}>
          <input className="input" style={{ flex: "1 1 220px" }} placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn-primary" disabled={busy} onClick={() => void decide("approve-suggestion")}>Approve into a draft</button>
          <button className="btn-secondary" disabled={busy} onClick={() => void decide("reject-suggestion")}>Reject</button>
        </div>
      ) : (
        <p style={{ fontSize: "0.74rem", color: "var(--text-muted)", marginTop: "0.6rem" }}>
          {s.status === "approved" ? `Approved by ${s.reviewer}${s.resultingVersionN ? ` → draft v${s.resultingVersionN}` : ""}` : `Rejected by ${s.reviewer}`}{s.decisionNote ? `: ${s.decisionNote}` : ""}
        </p>
      )}
    </div>
  );
}

export function ImproveTab({ p, a }: P) {
  const pending = p.suggestions.filter((s) => s.status === "pending");
  const decided = p.suggestions.filter((s) => s.status !== "pending").slice(0, 10);
  return (
    <>
      <Panel title="Improve skills" subtitle="Changes the learning job proposes, shown next to what is there now. Approving makes a draft and runs the test suite on it. Nothing is live until you publish. The job can only suggest changes to instructions, the role, and existing skill, SOP, project-context and MEMORY.md files.">
        {pending.length === 0 ? <p style={{ fontSize: "0.82rem", color: "var(--text-muted)", margin: 0 }}>No suggestions waiting. Run the learning job on the previous tab.</p> : null}
        {pending.map((s) => <SuggestionCard key={s.id} s={s} a={a} />)}
      </Panel>
      {decided.length ? (
        <Panel title="Recently decided">
          {decided.map((s) => <SuggestionCard key={s.id} s={s} a={a} />)}
        </Panel>
      ) : null}
    </>
  );
}

// ─── Review: publish, approvals, versions, rollback, log ─────────────────────────────────────────────────────────

export function ReviewTab({ p, a }: P) {
  const [note, setNote] = useState("");
  const last = p.testRuns[0];
  const pendingApprovals = p.approvals.filter((x) => x.status === "pending");
  const publish = async () => {
    const r = await a.act({ action: "publish", note }, "Published. It applies from the next run.");
    if (r.ok) setNote("");
  };
  return (
    <>
      <Panel title="Publish" subtitle="Edits are saved as a draft first. Publishing makes the draft live for the next run, with no deploy. The previous version is kept, so you can roll back.">
        {p.draft ? (
          <>
            {!p.agent.owner.trim() ? <p role="alert" style={{ fontSize: "0.8rem", color: "var(--yellow-400)", margin: "0 0 0.6rem" }}>This agent has no owner. Name one on the Role tab to publish. It keeps running on its live version meanwhile.</p> : null}
            <p style={{ fontSize: "0.82rem", margin: "0 0 0.5rem" }}>Draft <b>v{p.draft.n}</b> by {p.draft.author}{p.draft.pendingFiles.length ? ` · ${p.draft.pendingFiles.length} file change${p.draft.pendingFiles.length > 1 ? "s" : ""} go live with it` : ""}.</p>
            <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", margin: "0 0 0.8rem" }}>
              {p.tests.length === 0 ? "This agent has no test cases, so nothing blocks publishing." : last && last.versionN === p.draft.n ? `Tests on this draft: ${last.passed}/${last.total} (${pct(last.total ? Math.round((last.passed / last.total) * 100) : null)}). Pass mark ${p.agent.passThreshold}%.` : `Not tested yet. Pass mark ${p.agent.passThreshold}%: run the tests on the Testing tab first.`}
            </p>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <input className="input" style={{ flex: "1 1 260px" }} placeholder="What changed? (shown in the history)" value={note} onChange={(e) => setNote(e.target.value)} />
              <button className="btn-primary" disabled={!p.agent.owner.trim()} title={p.agent.owner.trim() ? undefined : "Name an owner first"} onClick={() => void publish()}>Publish v{p.draft.n}</button>
              <button className="btn-secondary" onClick={async () => { if ((await confirmDialog("Throw away the draft?"))) void a.act({ action: "discard-draft" }, "Draft discarded."); }}>Discard</button>
            </div>
          </>
        ) : <p style={{ fontSize: "0.82rem", color: "var(--text-muted)", margin: 0 }}>No draft. Edit the role, instructions or a file to start one.</p>}
      </Panel>

      <Panel title={`Approval queue${pendingApprovals.length ? ` (${pendingApprovals.length})` : ""}`} subtitle="Actions this agent wanted to take that are set to Human approval. Approving only records your decision; the agent does the action when it next runs.">
        <DataTable head={["When", "Action", "Detail", "Status", ""]} empty={p.approvals.length ? undefined : "Nothing has been queued."}>
          {p.approvals.slice(0, 20).map((x) => (
            <tr key={x.id}>
              <td style={td}>{fmtTime(x.at)}</td><td style={tdStrong}>{x.action}</td><td style={{ ...td, fontSize: "0.76rem" }}>{x.detail}</td>
              <td style={td}><span className={`badge ${x.status === "approved" ? "badge-success" : x.status === "rejected" ? "badge-danger" : "badge-warning"}`}>{x.status}</span>{x.decidedBy ? <div style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>{x.decidedBy}</div> : null}</td>
              <td style={{ ...td, whiteSpace: "nowrap" }}>
                {x.status === "pending" ? (
                  <>
                    <button className="btn-primary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.6rem", marginRight: 6 }} onClick={() => void a.act({ action: "decide-approval", id: x.id, decision: "approved" }, "Approved.")}>Approve</button>
                    <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.6rem" }} onClick={() => void a.act({ action: "decide-approval", id: x.id, decision: "rejected" }, "Rejected.")}>Reject</button>
                  </>
                ) : null}
              </td>
            </tr>
          ))}
        </DataTable>
      </Panel>

      <Panel title="Version history" subtitle="Every published version. Rolling back makes an older one live again straight away.">
        <DataTable head={["Version", "Status", "Author", "Published", "Note", ""]} empty="No versions.">
          {p.versions.map((v) => (
            <tr key={v.id}>
              <td style={tdStrong}>v{v.n}</td>
              <td style={td}><span className={`badge ${v.status === "live" ? "badge-success" : v.status === "draft" ? "badge-warning" : "badge-neutral"}`}>{v.status}</span></td>
              <td style={td}>{v.author}</td>
              <td style={td}>{v.publishedAt ? fmtTime(v.publishedAt) : "—"}</td>
              <td style={{ ...td, fontSize: "0.76rem" }}>{v.note}</td>
              <td style={td}>{v.status === "archived" ? <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.6rem" }} onClick={async () => { if ((await confirmDialog(`Make v${v.n} live again?`))) void a.act({ action: "rollback", n: v.n }, `Rolled back to v${v.n}.`); }}>Roll back</button> : null}</td>
            </tr>
          ))}
        </DataTable>
      </Panel>

      <Panel title="Decisions and activity" subtitle="Every publish, rollback, approval and settings change, with who did it.">
        <DataTable head={["When", "What", "By"]} empty={p.reviews.length + p.activity.length ? undefined : "Nothing yet."}>
          {p.reviews.map((r) => <tr key={r.id}><td style={td}>{fmtTime(r.at)}</td><td style={td}>{r.kind}: {r.decision}{r.note ? ` — ${r.note}` : ""}</td><td style={td}>{r.reviewer}</td></tr>)}
          {p.activity.map((e) => <tr key={e.id}><td style={td}>{fmtTime(e.at)}</td><td style={{ ...td, fontSize: "0.76rem" }}>{e.action}: {e.reason}</td><td style={td}>{e.actorEmail}</td></tr>)}
        </DataTable>
      </Panel>
    </>
  );
}
