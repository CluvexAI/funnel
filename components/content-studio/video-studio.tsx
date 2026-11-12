// Content Studio — Video Studio. Upload a video, edit it (trim, join clips, crop to 9:16 / 1:1 / 4:5, captions), or let
// Claude — the studio's AI video editor — watch a long video and cut reels from it. Renders run in the background and
// land in the media library; Facebook / Instagram drafts can then use them.

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/components/pipeline/ui";
import { patchVariant, planVideo, renderVideo, uploadMedia, videoJob, type EditClip, type EditSpec, type ReelPlan, type VideoJobView } from "./api";
import type { StudioSnapshot } from "./types";

const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const num = (v: string) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const EXAMPLES = [
  "Pick the most exciting moments and open with a strong hook",
  "Cut a 30-second teaser with short on-screen captions",
  "Find the tips and advice, one reel per tip",
  "Make it feel fast and energetic for Instagram Reels",
];

interface Tracked {
  jobId: string;
  title: string;
  job: VideoJobView | null;
}

export function VideoStudio({ portalId, snapshot, refresh }: { portalId: string; snapshot: StudioSnapshot; refresh: () => Promise<void> | void }) {
  const videos = useMemo(() => snapshot.media.filter((m) => m.type === "video"), [snapshot.media]);
  const uploads = videos.filter((m) => m.source === "upload");
  const made = videos.filter((m) => m.source === "generated").sort((a, b) => b.createdAt - a.createdAt);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = videos.find((m) => m.id === selectedId) ?? uploads[0] ?? null;
  const player = useRef<HTMLVideoElement | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  const [clips, setClips] = useState<EditClip[]>([{ start: 0, end: 15 }]);
  const [aspect, setAspect] = useState<EditSpec["aspect"]>("9:16");
  const [fit, setFit] = useState<EditSpec["fit"]>("crop");
  const [mute, setMute] = useState(false);

  const [mode, setMode] = useState<"edit" | "reels">("reels");
  const [instruction, setInstruction] = useState("");
  const [target, setTarget] = useState(30);
  const [count, setCount] = useState(3);
  const [planning, setPlanning] = useState(false);
  const [plans, setPlans] = useState<ReelPlan[]>([]);
  const [planInfo, setPlanInfo] = useState<{ provider: string; note?: string; framesSeen: number; scenes: number } | null>(null);
  const [tracked, setTracked] = useState<Tracked[]>([]);

  const duration = selected?.durationMs ? selected.durationMs / 1000 : 0;

  // Reset the manual clips when another video is chosen.
  useEffect(() => {
    setPlans([]);
    setPlanInfo(null);
    setClips([{ start: 0, end: duration > 0 ? Math.min(15, duration) : 15 }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);

  // Poll running renders.
  useEffect(() => {
    if (!tracked.some((t) => !t.job || t.job.state === "running")) return;
    const id = setInterval(async () => {
      const next = await Promise.all(
        tracked.map(async (t) => {
          if (t.job && t.job.state !== "running") return t;
          try {
            const r = await videoJob(portalId, t.jobId);
            return { ...t, job: r.job };
          } catch {
            return { ...t, job: { id: t.jobId, state: "failed" as const, message: "Lost track of this render.", done: 0, total: 0, error: "Lost track of this render — check the library below." } };
          }
        }),
      );
      setTracked(next);
      if (next.some((t, i) => t.job?.state === "ready" && tracked[i].job?.state !== "ready")) await refresh();
    }, 2000);
    return () => clearInterval(id);
  }, [tracked, portalId, refresh]);

  async function onUpload(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      const r = await uploadMedia(portalId, file);
      toast("Video uploaded.", "success");
      await refresh();
      setSelectedId(r.media.id);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Upload failed.", "error");
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function ask() {
    if (!selected) return;
    setPlanning(true);
    setPlans([]);
    try {
      const r = await planVideo(portalId, { mediaId: selected.id, instruction, mode, targetSeconds: target, count });
      setPlans(r.plans);
      setPlanInfo({ provider: r.provider, note: r.note, framesSeen: r.framesSeen, scenes: r.scenes });
      if (r.plans.length === 0) toast("No usable plan came back — try a different instruction.", "info");
    } catch (e) {
      toast(e instanceof Error ? e.message : "The AI editor could not plan this video.", "error");
    } finally {
      setPlanning(false);
    }
  }

  async function render(spec: EditSpec, title: string) {
    if (!selected) return;
    try {
      const r = await renderVideo(portalId, selected.id, spec, title);
      setTracked((t) => [{ jobId: r.jobId, title, job: null }, ...t]);
      toast("Rendering started — it appears in “Your edited videos” when done.", "info");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not start the render.", "error");
    }
  }

  const manualSpec = (): EditSpec => ({ clips: clips.filter((c) => c.end > c.start), aspect, fit, mute });
  const planSpec = (p: ReelPlan): EditSpec => ({ clips: p.clips, aspect, fit, mute });
  const setClip = (i: number, patch: Partial<EditClip>) => setClips((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const now = () => Math.round((player.current?.currentTime ?? 0) * 10) / 10;

  const targets = snapshot.variants.filter((v) => (v.platform === "facebook" || v.platform === "instagram") && v.status !== "published");

  async function useIn(variantId: string, mediaId: string) {
    try {
      await patchVariant(portalId, variantId, { mediaIds: [mediaId], format: "reel" });
      toast("Video attached to the draft.", "success");
      await refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not attach.", "error");
    }
  }

  const small = { fontSize: "0.72rem", color: "var(--text-muted)" } as const;

  return (
    <div style={{ display: "grid", gap: "1rem" }} data-testid="cs-video-studio">
      {/* Library */}
      <div className="card" style={{ padding: "1rem", display: "grid", gap: "0.7rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
          <div style={{ fontWeight: 800, fontSize: "0.95rem" }}>Your videos</div>
          <span style={{ flex: 1 }} />
          <input ref={fileInput} type="file" accept="video/*" style={{ display: "none" }} onChange={(e) => void onUpload(e.target.files?.[0])} data-testid="cs-video-file" />
          <button className="btn-primary" onClick={() => fileInput.current?.click()} disabled={uploading} data-testid="cs-video-upload">
            {uploading ? "Uploading…" : "⬆ Upload video"}
          </button>
        </div>
        <div style={small}>MP4, MOV or WebM up to 200 MB. Long videos are fine — Claude can cut reels out of them.</div>
        {uploads.length === 0 ? (
          <div style={{ ...small, padding: "0.6rem 0" }}>No videos yet. Upload one to start editing.</div>
        ) : (
          <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
            {uploads.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setSelectedId(m.id)}
                className="card"
                style={{ padding: "0.5rem", width: 150, textAlign: "left", borderColor: selected?.id === m.id ? "var(--accent)" : undefined }}
              >
                <video src={m.storageUrl} preload="metadata" muted style={{ width: "100%", height: 84, objectFit: "cover", borderRadius: 6, background: "#000" }} />
                <div style={{ fontSize: "0.72rem", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginTop: 4 }}>{m.fileName}</div>
                <div style={small}>{m.durationMs ? fmt(m.durationMs / 1000) : "—"} · {(m.bytes / 1e6).toFixed(1)} MB</div>
              </button>
            ))}
          </div>
        )}
      </div>

      {selected && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "1rem", alignItems: "start" }}>
          {/* Player + manual editor */}
          <div className="card" style={{ padding: "1rem", display: "grid", gap: "0.7rem" }}>
            <div style={{ fontWeight: 800, fontSize: "0.9rem" }}>Edit “{selected.fileName}”</div>
            <video ref={player} src={selected.storageUrl} controls style={{ width: "100%", maxHeight: 320, background: "#000", borderRadius: 8 }} />
            {clips.map((c, i) => (
              <div key={i} style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "0.55rem", display: "grid", gap: "0.4rem" }}>
                <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
                  <strong style={{ fontSize: "0.75rem" }}>Clip {i + 1}</strong>
                  <label style={small}>from <input className="input" type="number" min={0} step={0.1} value={c.start} onChange={(e) => setClip(i, { start: num(e.target.value) })} style={{ width: 80 }} /> s</label>
                  <button className="btn-ghost" style={{ padding: "0.15rem 0.5rem", fontSize: "0.68rem" }} onClick={() => setClip(i, { start: now() })}>use player time</button>
                  <label style={small}>to <input className="input" type="number" min={0} step={0.1} value={c.end} onChange={(e) => setClip(i, { end: num(e.target.value) })} style={{ width: 80 }} /> s</label>
                  <button className="btn-ghost" style={{ padding: "0.15rem 0.5rem", fontSize: "0.68rem" }} onClick={() => setClip(i, { end: now() })}>use player time</button>
                  {clips.length > 1 && (
                    <button className="btn-ghost" style={{ padding: "0.15rem 0.5rem", fontSize: "0.68rem", marginLeft: "auto" }} onClick={() => setClips((cs) => cs.filter((_, j) => j !== i))}>remove</button>
                  )}
                </div>
                <input className="input" placeholder="On-screen caption for this clip (optional)" value={c.caption ?? ""} onChange={(e) => setClip(i, { caption: e.target.value })} maxLength={140} />
              </div>
            ))}
            <button className="btn-ghost" style={{ justifySelf: "start", fontSize: "0.75rem" }} onClick={() => setClips((cs) => [...cs, { start: now(), end: Math.min(now() + 10, duration || now() + 10) }])}>
              + Add another clip (joined in order)
            </button>
            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", alignItems: "center" }}>
              <label style={small}>Shape{" "}
                <select className="input" value={aspect} onChange={(e) => setAspect(e.target.value as EditSpec["aspect"])} style={{ width: "auto" }}>
                  <option value="9:16">9:16 vertical (Reels)</option>
                  <option value="1:1">1:1 square</option>
                  <option value="4:5">4:5 portrait</option>
                  <option value="original">Keep original</option>
                </select>
              </label>
              <label style={small}>Fit{" "}
                <select className="input" value={fit} onChange={(e) => setFit(e.target.value as EditSpec["fit"])} style={{ width: "auto" }}>
                  <option value="crop">Fill the frame (crop)</option>
                  <option value="blur">Whole picture on blurred background</option>
                </select>
              </label>
              <label style={{ ...small, display: "flex", gap: 4, alignItems: "center" }}><input type="checkbox" checked={mute} onChange={(e) => setMute(e.target.checked)} /> Mute original sound</label>
            </div>
            <button className="btn-primary" style={{ justifySelf: "start" }} onClick={() => void render(manualSpec(), "My edit")} data-testid="cs-video-render">
              Render this edit
            </button>
          </div>

          {/* AI editor */}
          <div className="card" style={{ padding: "1rem", display: "grid", gap: "0.7rem", borderColor: "var(--accent)" }} data-testid="cs-ai-editor">
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <div style={{ width: 30, height: 30, borderRadius: 8, background: "var(--accent)", color: "var(--white)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800 }}>✦</div>
              <div>
                <div style={{ fontWeight: 800, fontSize: "0.9rem" }}>Claude — your video editor</div>
                <div style={small}>Watches your video, picks the best moments and writes the captions.</div>
              </div>
            </div>
            <div style={{ display: "flex", gap: "0.4rem" }}>
              <button className={mode === "reels" ? "btn-primary" : "btn-secondary"} style={{ fontSize: "0.75rem" }} onClick={() => setMode("reels")}>Make reels from this long video</button>
              <button className={mode === "edit" ? "btn-primary" : "btn-secondary"} style={{ fontSize: "0.75rem" }} onClick={() => setMode("edit")}>Edit this video</button>
            </div>
            <textarea className="input" rows={3} placeholder="Tell Claude what you want, e.g. “cut the three best tips into short reels with captions”" value={instruction} onChange={(e) => setInstruction(e.target.value)} />
            <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
              {EXAMPLES.map((x) => (
                <button key={x} className="badge badge-neutral" style={{ cursor: "pointer" }} onClick={() => setInstruction(x)}>{x}</button>
              ))}
            </div>
            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", alignItems: "center" }}>
              <label style={small}>Length each{" "}
                <select className="input" value={target} onChange={(e) => setTarget(Number(e.target.value))} style={{ width: "auto" }}>
                  {[15, 30, 45, 60, 90].map((s) => <option key={s} value={s}>{s} s</option>)}
                </select>
              </label>
              {mode === "reels" && (
                <label style={small}>How many reels{" "}
                  <select className="input" value={count} onChange={(e) => setCount(Number(e.target.value))} style={{ width: "auto" }}>
                    {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
              )}
              <button className="btn-primary" onClick={() => void ask()} disabled={planning} data-testid="cs-ai-plan">
                {planning ? "Watching the video…" : "Ask Claude to edit"}
              </button>
            </div>
            {planInfo && (
              <div style={small}>
                {planInfo.provider === "anthropic" ? `Claude looked at ${planInfo.framesSeen} frames and ${planInfo.scenes} scene cuts.` : "Built-in planner (no AI key)."} {planInfo.note ?? ""}
              </div>
            )}
            {plans.map((p, i) => (
              <div key={i} style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "0.6rem", display: "grid", gap: "0.35rem" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                  <strong style={{ fontSize: "0.82rem" }}>{p.title}</strong>
                  <span style={small}>{fmt(p.clips.reduce((n, c) => n + (c.end - c.start), 0))} · {p.clips.length} clip{p.clips.length === 1 ? "" : "s"}</span>
                  <span style={{ flex: 1 }} />
                  <button className="btn-ghost" style={{ padding: "0.2rem 0.6rem", fontSize: "0.72rem" }} onClick={() => setClips(p.clips.map((c) => ({ ...c })))}>Load into editor</button>
                  <button className="btn-primary" style={{ padding: "0.2rem 0.7rem", fontSize: "0.72rem" }} onClick={() => void render(planSpec(p), p.title)}>Render</button>
                </div>
                {p.hook && <div style={{ fontSize: "0.76rem" }}><strong>Hook:</strong> {p.hook}</div>}
                {p.reason && <div style={small}>{p.reason}</div>}
                <div style={{ display: "grid", gap: 2 }}>
                  {p.clips.map((c, j) => (
                    <div key={j} style={{ fontSize: "0.72rem" }}>
                      <span style={{ fontVariantNumeric: "tabular-nums", color: "var(--text-muted)" }}>{fmt(c.start)}–{fmt(c.end)}</span>{c.caption ? ` — “${c.caption}”` : ""}
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {plans.length > 1 && (
              <button className="btn-secondary" style={{ justifySelf: "start", fontSize: "0.75rem" }} onClick={() => void plans.reduce((p, pl) => p.then(() => render(planSpec(pl), pl.title)), Promise.resolve())}>
                Render all {plans.length} reels
              </button>
            )}
          </div>
        </div>
      )}

      {/* Renders in progress */}
      {tracked.some((t) => !t.job || t.job.state !== "ready") && (
        <div className="card" style={{ padding: "0.8rem 1rem", display: "grid", gap: "0.3rem" }}>
          {tracked.filter((t) => !t.job || t.job.state !== "ready").map((t) => (
            <div key={t.jobId} style={{ fontSize: "0.78rem", color: t.job?.state === "failed" ? "var(--red-400)" : undefined }}>
              <strong>{t.title}</strong> — {t.job?.state === "failed" ? t.job.error ?? t.job.message : t.job?.message ?? "Starting…"}
            </div>
          ))}
        </div>
      )}

      {/* Finished videos */}
      <div className="card" style={{ padding: "1rem", display: "grid", gap: "0.7rem" }}>
        <div style={{ fontWeight: 800, fontSize: "0.95rem" }}>Your edited videos</div>
        {made.length === 0 ? (
          <div style={small}>Edited videos and reels appear here, ready to use in a Facebook or Instagram draft.</div>
        ) : (
          <div style={{ display: "flex", gap: "0.8rem", flexWrap: "wrap" }}>
            {made.map((m) => (
              <div key={m.id} style={{ width: 190, display: "grid", gap: 4 }}>
                <video src={m.storageUrl} controls preload="metadata" style={{ width: "100%", maxHeight: 300, background: "#000", borderRadius: 8 }} />
                <div style={{ fontSize: "0.74rem", fontWeight: 600 }}>{m.fileName}</div>
                <div style={small}>{m.durationMs ? fmt(m.durationMs / 1000) : ""}{m.width ? ` · ${m.width}×${m.height}` : ""}</div>
                <select className="input" defaultValue="" onChange={(e) => { if (e.target.value) void useIn(e.target.value, m.id); e.target.value = ""; }} style={{ fontSize: "0.72rem" }} disabled={targets.length === 0}>
                  <option value="">{targets.length === 0 ? "No Facebook/Instagram drafts" : "Use in a draft…"}</option>
                  {targets.map((v) => (
                    <option key={v.id} value={v.id}>{v.platform === "facebook" ? "Facebook" : "Instagram"} — {v.caption.slice(0, 40)}</option>
                  ))}
                </select>
                <a href={m.storageUrl} download={m.fileName} style={{ fontSize: "0.72rem" }}>Download</a>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
