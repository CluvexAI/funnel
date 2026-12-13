"use client";

import { useState } from "react";
import { fmtTime } from "@/components/control/ui";
import { MAX_KEEP, MAX_UPLOAD_BYTES, OUTPUT_FORMATS, OUTPUT_FORMAT_INFO, UPLOAD_ACCEPT, formatLabel, type OutputFormat } from "@/lib/agents/outputs";
import { toast } from "@/components/pipeline/ui";
import { confirmDialog } from "@/components/ui/dialogs";
import { Panel, type ProfileApi } from "./shared";

type P = { p: NonNullable<ProfileApi["profile"]>; a: ProfileApi };

const small = { fontSize: "0.8rem", lineHeight: 1.5 } as const;
const label = { display: "block", fontSize: "0.72rem", fontWeight: 600, color: "var(--text-secondary)", margin: "0.6rem 0 0.2rem" } as const;
const size = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

/** The Output option of one agent: also save each run as a file (text, Markdown, web page, spreadsheet, JSON, PDF or media links). */
export function OutputTab({ p, a }: P) {
  const saved = p.output;
  const [draft, setDraft] = useState<{ enabled: boolean; format: OutputFormat; name: string; keep: number; includeInput: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [runId, setRunId] = useState("");
  const [format, setFormat] = useState<OutputFormat>(saved.format);
  const [drag, setDrag] = useState(false);
  const cur = draft ?? { enabled: saved.enabled, format: saved.format, name: saved.name, keep: saved.keep, includeInput: saved.includeInput };
  const set = (patch: Partial<typeof cur>) => setDraft({ ...cur, ...patch });

  const send = async (body: object, ok: string) => { setBusy(true); const r = await a.act(body, ok); setBusy(false); return r.ok; };
  const save = async () => { if (await send({ action: "save-output", output: cur }, cur.enabled ? "Saved. Each finished run of this agent is now kept as a file." : "Saved. This agent no longer saves files.")) setDraft(null); };
  const upload = async (list: FileList | File[] | null) => {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    setBusy(true);
    let sent = 0;
    for (const file of files) {
      if (file.size > MAX_UPLOAD_BYTES) { toast(`${file.name} is too large. The maximum is ${MAX_UPLOAD_BYTES / 1_000_000} MB.`, "error"); continue; }
      const form = new FormData();
      form.append("file", file);
      try {
        const res = await fetch(`/api/control/agents/${encodeURIComponent(p.agent.slug)}/outputs`, { method: "POST", body: form });
        const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (res.ok && j.ok) sent++; else toast(j.error || `Could not upload ${file.name}.`, "error");
      } catch { toast(`Could not upload ${file.name}.`, "error"); }
    }
    setBusy(false);
    if (sent) { toast(sent === 1 ? "File uploaded." : `${sent} files uploaded.`, "success"); a.reload(); }
  };
  const runs = p.runs.filter((r) => r.ok && r.source === "run" && r.output.trim());
  const pick = runs.find((r) => r.id === runId) ?? runs[0];

  return (
    <>
      <Panel
        title={`Output of ${p.agent.name}`}
        subtitle={`Choose what this agent hands you besides its answer. When it is on, each finished run is also saved as a file you can download. The agent's own answer is not changed. ${saved.version ? `Version ${saved.version}, saved ${fmtTime(saved.updatedAt)} by ${saved.updatedBy}.` : "Not set up yet: nothing is saved."}`}
      >
        <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", ...small, marginBottom: "0.6rem" }}>
          <input type="checkbox" checked={cur.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
          Save every finished run as a file{!cur.enabled ? <b style={{ color: "var(--text-muted)" }}> — off</b> : null}
        </label>

        <span style={label}>File type</span>
        <div role="radiogroup" aria-label="File type" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: "0.5rem" }}>
          {OUTPUT_FORMATS.map((f) => (
            <label key={f} style={{ border: `1px solid ${cur.format === f ? "var(--accent)" : "var(--border)"}`, borderRadius: 8, background: "var(--bg-panel)", padding: "0.55rem 0.7rem", cursor: "pointer", display: "block" }}>
              <span style={{ display: "flex", gap: "0.45rem", alignItems: "center", fontWeight: 600, ...small }}>
                <input type="radio" name="output-format" checked={cur.format === f} onChange={() => set({ format: f })} />{OUTPUT_FORMAT_INFO[f].label}
              </span>
              <span style={{ display: "block", fontSize: "0.72rem", color: "var(--text-muted)", marginTop: "0.25rem", lineHeight: 1.45 }}>{OUTPUT_FORMAT_INFO[f].help}</span>
            </label>
          ))}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: "0.8rem", marginTop: "0.4rem" }}>
          <div>
            <span style={label}>File name (no extension)</span>
            <input className="input" aria-label="File name" value={cur.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} style={{ ...small, width: "100%" }} />
            <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{"{agent}, {date} and {time} are filled in."}</span>
          </div>
          <div>
            <span style={label}>Keep the latest (1 to {MAX_KEEP})</span>
            <input className="input" aria-label="Files to keep" type="number" min={1} max={MAX_KEEP} value={cur.keep} onChange={(e) => set({ keep: Number(e.target.value) })} style={{ ...small, width: "100%" }} />
            <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Older files are removed automatically.</span>
          </div>
        </div>
        <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", ...small, marginTop: "0.7rem" }}>
          <input type="checkbox" checked={cur.includeInput} onChange={(e) => set({ includeInput: e.target.checked })} />
          Put the question the agent was asked at the top of the file
        </label>
        <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.9rem", flexWrap: "wrap" }}>
          <button className="btn-primary" disabled={!draft || busy} onClick={() => void save()}>{busy ? "Saving…" : "Save output option"}</button>
          <button className="btn-secondary" disabled={!draft || busy} onClick={() => setDraft(null)}>Discard changes</button>
        </div>
      </Panel>

      <Panel title="Make a file from a past run" subtitle="Try the option without waiting for the next run. The run log keeps the first 2,000 characters of an answer, so a long answer is cut here; files made after a run are complete.">
        {runs.length === 0 ? <div style={{ ...small, color: "var(--text-muted)" }}>This agent has no finished runs with an answer yet.</div> : (
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
            <select className="input" aria-label="Run" value={pick?.id ?? ""} onChange={(e) => setRunId(e.target.value)} style={{ ...small, maxWidth: 360 }}>
              {runs.slice(0, 30).map((r) => <option key={r.id} value={r.id}>{fmtTime(r.at)}: {r.output.replace(/\s+/g, " ").slice(0, 60)}</option>)}
            </select>
            <select className="input" aria-label="File type for this run" value={format} onChange={(e) => setFormat(e.target.value as OutputFormat)} style={small}>
              {OUTPUT_FORMATS.map((f) => <option key={f} value={f}>{OUTPUT_FORMAT_INFO[f].label}</option>)}
            </select>
            <button className="btn-secondary" disabled={busy || !pick} onClick={() => void send({ action: "export-run", runId: pick?.id, format }, "File saved. It is in the list below.")}>Make file</button>
          </div>
        )}
      </Panel>

      <Panel title="Upload a file" subtitle={`Attach a file to this agent's Output yourself: a finished PDF, an image, a recording, a spreadsheet. It is listed with the saved files below. Up to ${MAX_UPLOAD_BYTES / 1_000_000} MB each.`}>
        <label
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); void upload(e.dataTransfer.files); }}
          style={{ display: "block", border: `1.5px dashed ${drag ? "var(--accent)" : "var(--border)"}`, borderRadius: 10, padding: "1.1rem", textAlign: "center", cursor: busy ? "wait" : "pointer", background: "var(--bg-panel)" }}
        >
          <span style={{ ...small, fontWeight: 600 }}>{busy ? "Uploading…" : "Drop files here or choose files"}</span>
          <span style={{ display: "block", fontSize: "0.72rem", color: "var(--text-muted)", marginTop: "0.25rem" }}>PDF, images, audio, video, text, CSV, JSON, HTML, Word, Excel, PowerPoint, ZIP</span>
          <input type="file" multiple accept={UPLOAD_ACCEPT} aria-label="Upload files" disabled={busy} style={{ display: "none" }} onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
        </label>
      </Panel>

      <Panel title={`Saved files (${p.outputs.length})`} subtitle="Newest first: files made from runs and files you uploaded. Downloads are for admin accounts only.">
        {p.outputs.length === 0 ? <div style={{ ...small, color: "var(--text-muted)" }}>Nothing saved yet.</div> : (
          <div style={{ display: "grid", gap: "0.4rem" }}>
            {p.outputs.map((f) => (
              <div key={f.id} style={{ border: "1px solid var(--border)", borderRadius: 8, background: "var(--bg-panel)", padding: "0.5rem 0.8rem" }}>
                <div style={{ display: "flex", gap: "0.6rem", alignItems: "center", flexWrap: "wrap" }}>
                  <b style={{ ...small, flex: 1, minWidth: 180, overflowWrap: "anywhere" }}>{f.name}</b>
                  <span className="badge">{formatLabel(f.format)}</span>
                  <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{size(f.size)} · {fmtTime(f.at)}{f.by ? ` · ${f.by}` : ""}</span>
                  <a className="btn-secondary" href={`/api/control/agents/${encodeURIComponent(p.agent.slug)}/outputs/${encodeURIComponent(f.id)}`} download={f.name}>Download</a>
                  <button className="btn-secondary" disabled={busy} onClick={async () => { if (await confirmDialog(`Delete the file "${f.name}"?`)) void send({ action: "delete-output", id: f.id }, "File deleted."); }}>Delete</button>
                </div>
                {f.links?.length ? (
                  <ul style={{ margin: "0.4rem 0 0", paddingLeft: "1.1rem", fontSize: "0.74rem", lineHeight: 1.6 }}>
                    {f.links.slice(0, 8).map((l) => <li key={l.url}>{l.kind}: <a href={l.url} target="_blank" rel="noopener noreferrer" style={{ overflowWrap: "anywhere" }}>{l.url.slice(0, 90)}</a></li>)}
                    {f.links.length > 8 ? <li>and {f.links.length - 8} more in the file</li> : null}
                  </ul>
                ) : null}
              </div>
            ))}
            <div><button className="btn-secondary" disabled={busy} onClick={async () => { if (await confirmDialog(`Delete all ${p.outputs.length} saved files of this agent?`)) void send({ action: "clear-outputs" }, "All files deleted."); }}>Delete all</button></div>
          </div>
        )}
      </Panel>
    </>
  );
}
