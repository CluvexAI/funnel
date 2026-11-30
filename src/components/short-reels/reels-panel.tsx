"use client";

// Short Video Reels > the middle column: the four-step stepper with real progress, and the list of generated reels (Pass N, Approved, Review, Failed).

import { clockOf, type Stage } from "@/lib/short-reels/shared";
import type { Counts, Progress, PublicProject, PublicReel } from "./api";
import { card, err, muted, pill, STATUS } from "./ui";

/** The plan's four steps, from the six internal stages. */
const STEPS: { title: string; stages: Stage[] }[] = [
  { title: "1 Auto-Cut", stages: ["ingest", "transcribe", "analyze"] },
  { title: "2 Captions", stages: ["edit"] },
  { title: "3 Verify Loop", stages: ["verify"] },
  { title: "4 Thumbnail & Post", stages: ["thumbnail"] },
];
const stateOf = (stages: Progress["stages"], list: Stage[]): "pending" | "running" | "done" | "failed" =>
  list.some((s) => stages[s] === "failed") ? "failed" : list.some((s) => stages[s] === "running") ? "running" : list.every((s) => stages[s] === "done") ? "done" : list.some((s) => stages[s] === "done") ? "running" : "pending";
const DOT: Record<string, string> = { pending: "#64748B", running: "#38BDF8", done: "#22C55E", failed: "#EF4444" };

export function Stepper({ project, live }: { project: PublicProject; live: Progress | null }) {
  const p = live ?? { stages: project.stages, progress: project.progress, message: project.message, error: project.error, status: project.status, updatedAt: project.updatedAt };
  return (
    <div style={{ ...card, padding: "0.9rem 1rem", display: "grid", gap: 10 }} aria-label="Progress" data-testid="stepper">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(120px,1fr))", gap: 8 }}>
        {STEPS.map((s) => {
          const st = stateOf(p.stages, s.stages);
          return (
            <div key={s.title} style={{ border: `1px solid ${st === "pending" ? "var(--border)" : DOT[st]}`, borderRadius: 10, padding: "6px 9px" }} data-state={st}>
              <div style={{ fontSize: "0.76rem", fontWeight: 700 }}>{s.title}</div>
              <div style={{ ...muted, fontSize: "0.68rem", color: DOT[st] }}>{st === "pending" ? "Waiting" : st === "running" ? "Working…" : st === "done" ? "Done" : "Stopped"}</div>
            </div>
          );
        })}
      </div>
      {p.status === "running" || p.progress > 0 ? (
        <div>
          <div style={{ height: 6, borderRadius: 99, background: "var(--bg-hover, rgba(127,127,127,.15))", overflow: "hidden" }} role="progressbar" aria-valuenow={p.progress} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${p.progress}%`, height: "100%", background: p.status === "failed" ? "#EF4444" : "var(--accent)", transition: "width .4s" }} /></div>
          <div style={{ ...muted, fontSize: "0.76rem", marginTop: 4 }}>{p.status === "running" ? `${Math.round(p.progress)}% · ` : ""}{p.message}</div>
        </div>
      ) : null}
      {p.error ? <p role="alert" style={err}>{p.error}</p> : null}
      {p.status === "failed" && !p.error ? <p role="alert" style={err}>The run stopped. Run the agent again.</p> : null}
      <div style={{ ...muted, fontSize: "0.72rem" }}>
        {project.transcriptEngine === "import" ? "Transcript: given by you (word times estimated). " : project.transcriptEngine === "stt" ? "Transcript: your speech-to-text service. " : project.transcriptEngine === "whisper" ? "Transcript: Whisper on this server. " : ""}
        {project.analysisEngine === "model" ? "Moments chosen by Claude." : project.analysisEngine === "rules" ? "Moments chosen by the built-in rules (no AI model was available): check them." : ""}
      </div>
    </div>
  );
}

export function ReelList({ reels, counts, selected, onSelect, onApproveAll, busy }: { reels: PublicReel[]; counts: Counts | null; selected: string | null; onSelect: (id: string) => void; onApproveAll: () => void; busy: boolean }) {
  return (
    <section style={{ display: "grid", gap: 8 }} aria-label="Generated reels">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <h3 style={{ margin: 0, fontSize: "0.98rem" }}>Generated Reels ({reels.length})</h3>
        {counts && counts.review > 0 ? <button type="button" className="btn-secondary" style={{ padding: "3px 12px", fontSize: "0.76rem" }} disabled={busy} onClick={onApproveAll}>Approve all ({counts.review})</button> : null}
      </div>
      {reels.length === 0 ? <p style={muted}>No reels yet. Upload a video, set the goal and run the agent.</p> : null}
      {reels.map((r) => {
        const st = STATUS[r.status] ?? STATUS.queued;
        const on = selected === r.id;
        return (
          <button key={r.id} type="button" onClick={() => onSelect(r.id)} aria-pressed={on} style={{ ...card, textAlign: "left", cursor: "pointer", padding: "0.7rem 0.85rem", display: "grid", gap: 4, borderColor: on ? "var(--accent)" : "var(--border)", color: "var(--text-primary)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
              <b style={{ fontSize: "0.86rem" }}>{r.index + 1}. {r.title}</b>
              <span style={pill(st.color)}>{r.status === "review" && r.loopCount ? `Pass ${r.loopCount}` : st.label}</span>
            </div>
            <div style={{ ...muted, fontSize: "0.74rem" }}>{clockOf(r.start)} to {clockOf(r.end)} · {Math.round(r.length)}s{r.status === "review" || r.status === "approved" || r.status === "scheduled" ? ` · ${r.goalMatch}% goal match` : ""}</div>
            {r.needsHumanReview && r.status === "review" ? <div style={{ fontSize: "0.72rem", color: "#EAB308" }}>Reached the loop limit: please check this one.</div> : null}
            {r.status === "failed" ? <div style={{ fontSize: "0.72rem", color: "#EF4444" }}>{r.error}</div> : null}
          </button>
        );
      })}
    </section>
  );
}
