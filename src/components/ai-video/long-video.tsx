"use client";

// Quick Studio > Long video: a video of up to 10 minutes made from many short AI clips joined together. Steps: describe it and choose the length (the scenes are
// planned, nothing is charged), look at or change the scenes, press Start (one clip per scene is made, a few at a time), and the finished video is joined.
// The server does the work; this screen asks again every few seconds while a video is being made, so keep the page open.

import { useCallback, useEffect, useState } from "react";
import { ImageForm, type ImagesConfig } from "./image-video";

export interface LongModel { id: string; label: string; provider: string; durations: number[] }
interface Scene { id: string; prompt: string; seconds: number; status: "pending" | "running" | "done" | "failed"; error?: string; url?: string }
export interface LongProject {
  id: string; title: string; idea: string; style: string; aspect: string; model: string; status: "draft" | "running" | "joining" | "done" | "failed" | "cancelled";
  scenes: Scene[]; source?: "images" | "character" | "ugc"; ugc?: { srtUrl?: string; aiTag?: boolean }; join?: boolean; url?: string; durationSec?: number; error?: string; estimate: number; planner: "claude" | "builtin"; createdAt: number;
}
interface Issue { sceneId: string; severity: "fix" | "tip"; problem: string; better: string }
interface Review { score: number; issues: Issue[]; planner: "claude" | "builtin"; note?: string }
export interface LongConfig { maxSeconds: number; minSeconds: number; clipPrice: number; concurrency: number; projects: LongProject[] }

const POLL_MS = 5000;
const card: React.CSSProperties = { background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 16, padding: "1rem 1.1rem" };
const muted: React.CSSProperties = { color: "var(--text-muted)", fontSize: "0.82rem", lineHeight: 1.5 };
const field: React.CSSProperties = { width: "100%", background: "var(--bg-hover, rgba(127,127,127,.12))", color: "inherit", border: "1px solid var(--border)", borderRadius: 10, padding: "0.55rem 0.7rem", font: "inherit" };
const LENGTHS = [15, 20, 30, 45, 60, 80, 100, 120, 180, 240, 300, 360, 420, 480, 540, 600];
const STATUS: Record<LongProject["status"], string> = { draft: "Planned", running: "Making clips", joining: "Joining the clips", done: "Finished", failed: "Stopped", cancelled: "Cancelled" };
const label = (s: number) => (s < 60 ? `${s} sec` : s % 60 === 0 ? `${s / 60} min` : `${s} sec`);
/** The studio's duration list hands over what the person typed there: the Pro studio and this screen share the browser tab's storage. */
export const PREFILL_KEY = "cluvex-long-prefill";

async function api<T>(url: string, init?: RequestInit): Promise<{ ok: boolean; data: T & { error?: string } }> {
  const res = await fetch(url, { cache: "no-store", ...init });
  return { ok: res.ok, data: (await res.json().catch(() => ({}))) as T & { error?: string } };
}
const post = (url: string, body: unknown, method = "POST") => api<{ project?: LongProject }>(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** The scene length a model gives, nearest 10 seconds (the same rule the server uses), to show a cost before anything is planned. */
export function estimateScenes(total: number, model: LongModel | undefined): number {
  const d = model?.durations ?? [];
  const per = d.length ? d.reduce((b, x) => (Math.abs(x - 10) < Math.abs(b - 10) ? x : b), d[0]) : 6;
  return Math.max(1, Math.ceil(total / per));
}

export function LongVideoPanel({ config, models, credits, defaultModel, preview, mode = "text", images }: { config: LongConfig; models: LongModel[]; credits: number | null; defaultModel: string; preview?: boolean; mode?: "text" | "images"; images?: ImagesConfig }) {
  const [projects, setProjects] = useState<LongProject[]>(config.projects);
  const [idea, setIdea] = useState("");
  const [total, setTotal] = useState(60);
  const [aspect, setAspect] = useState("16:9");
  const [model, setModel] = useState(defaultModel);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [reviews, setReviews] = useState<Record<string, Review>>({});
  // Read after the first render so it matches the server's. A prefill is used once.
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(PREFILL_KEY);
      if (!raw) return;
      window.sessionStorage.removeItem(PREFILL_KEY);
      const v = JSON.parse(raw) as { idea?: unknown; seconds?: unknown; aspect?: unknown };
      if (typeof v.idea === "string") setIdea(v.idea.slice(0, 2000));
      if (typeof v.seconds === "number" && v.seconds >= config.minSeconds && v.seconds <= config.maxSeconds) setTotal(Math.round(v.seconds));
      if (typeof v.aspect === "string" && /^\d{1,2}:\d{1,2}$/.test(v.aspect)) setAspect(v.aspect);
    } catch { /* storage unavailable or not JSON: start empty */ }
  }, [config.minSeconds, config.maxSeconds]);
  const info = models.find((m) => m.id === model);
  const scenes = estimateScenes(total, info);
  const cost = scenes * config.clipPrice;

  const put = useCallback((p: LongProject) => setProjects((all) => (all.some((x) => x.id === p.id) ? all.map((x) => (x.id === p.id ? p : x)) : [p, ...all])), []);
  const active = projects.filter((p) => p.status === "running" || p.status === "joining").map((p) => p.id).join(",");
  useEffect(() => {
    if (preview || !active) return;
    const t = setInterval(() => {
      for (const id of active.split(",")) void api<{ project?: LongProject }>(`/api/ai-video/quick/long/${encodeURIComponent(id)}`).then((r) => { if (r.data.project) put(r.data.project); }).catch(() => undefined);
    }, POLL_MS);
    return () => clearInterval(t);
  }, [active, preview, put]);

  async function plan() {
    setBusy("plan"); setError("");
    const r = await post("/api/ai-video/quick/long", { idea, totalSeconds: total, aspect, model }).catch(() => null);
    setBusy("");
    if (!r || !r.ok || !r.data.project) { setError(r?.data.error ?? "Could not plan the video. Try again."); return; }
    put(r.data.project); setIdea("");
  }
  async function act(p: LongProject, action: "start" | "cancel") {
    setBusy(p.id); setError("");
    const r = await post(`/api/ai-video/quick/long/${encodeURIComponent(p.id)}`, { action }).catch(() => null);
    setBusy("");
    if (!r || !r.ok || !r.data.project) { setError(r?.data.error ?? "That did not work. Try again."); return; }
    put(r.data.project);
  }
  async function save(p: LongProject, sceneId: string, prompt: string) {
    const r = await post(`/api/ai-video/quick/long/${encodeURIComponent(p.id)}`, { scenes: [{ id: sceneId, prompt }] }, "PATCH").catch(() => null);
    if (r?.ok && r.data.project) put(r.data.project); else setError(r?.data.error ?? "Could not save that scene.");
  }
  /** The AI Video Director checks the scenes. It only suggests; the person picks which suggestions to use. */
  async function review(p: LongProject) {
    setBusy(`review:${p.id}`); setError("");
    const r = await api<{ review?: Review }>("/api/ai-video/quick/director", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "review", id: p.id }) }).catch(() => null);
    setBusy("");
    if (!r || !r.ok || !r.data.review) { setError(r?.data.error ?? "The quality check did not work. Try again."); return; }
    setReviews((all) => ({ ...all, [p.id]: r.data.review as Review }));
  }
  async function applySuggestion(p: LongProject, issue: Issue) {
    await save(p, issue.sceneId, issue.better);
    setReviews((all) => { const cur = all[p.id]; return cur ? { ...all, [p.id]: { ...cur, issues: cur.issues.filter((x) => x !== issue) } } : all; });
  }
  async function remove(p: LongProject) {
    const r = await api<object>(`/api/ai-video/quick/long/${encodeURIComponent(p.id)}`, { method: "DELETE" }).catch(() => null);
    if (r?.ok) setProjects((all) => all.filter((x) => x.id !== p.id)); else setError(r?.data.error ?? "Could not remove it.");
  }

  return (
    <div style={{ display: "grid", gap: "0.9rem" }}>
      {mode === "images" && images ? <ImageForm config={images} credits={credits} preview={preview} onCreated={put} /> : (
      <div style={{ ...card, display: "grid", gap: "0.8rem" }}>
        <label style={{ display: "grid", gap: 4 }}>
          <span style={muted}>Describe the video: what it shows, who it is for, how it goes from start to end</span>
          <textarea value={idea} onChange={(e) => setIdea(e.target.value)} maxLength={2000} rows={4} style={{ ...field, resize: "vertical" }} placeholder="A day at our bakery: opening up at dawn, kneading dough, loaves coming out of the oven, customers choosing pastries, a warm closing shot of the shop sign" />
        </label>
        <div style={{ display: "grid", gap: "0.7rem", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
          <label style={{ display: "grid", gap: 4 }}>
            <span style={muted}>Length</span>
            <select value={total} onChange={(e) => setTotal(Number(e.target.value))} style={field}>{LENGTHS.filter((s) => s <= config.maxSeconds).map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
          </label>
          <label style={{ display: "grid", gap: 4 }}>
            <span style={muted}>Model</span>
            <select value={model} onChange={(e) => setModel(e.target.value)} style={field}>{models.map((m) => <option key={m.id} value={m.id}>{m.provider} · {m.label}</option>)}</select>
          </label>
          <div style={{ display: "grid", gap: 4 }}>
            <span style={muted}>Shape</span>
            <div style={{ display: "flex", gap: 6 }}>{["16:9", "9:16", "1:1"].map((a) => <button key={a} type="button" aria-pressed={aspect === a} className={aspect === a ? "btn-primary" : "btn-secondary"} onClick={() => setAspect(a)}>{a}</button>)}</div>
          </div>
        </div>
        <p style={{ ...muted, margin: 0 }}>About {scenes} scenes{credits !== null ? `, ${cost} Build Credits in all (${config.clipPrice} per scene)` : ""}. Nothing is charged until you press Start. {credits !== null ? `You have ${credits}.` : ""}</p>
        {error ? <p role="alert" style={{ ...muted, margin: 0, color: "var(--danger, #f87171)" }}>{error}</p> : null}
        <div><button type="button" className="btn-primary" disabled={busy === "plan" || idea.trim().length < 8} onClick={() => void plan()}>{busy === "plan" ? "Planning the scenes…" : "Plan the scenes"}</button></div>
      </div>
      )}

      {projects.filter((p) => (p.source === "images") === (mode === "images")).map((p) => {
        const doneN = p.scenes.filter((s) => s.status === "done").length;
        return (
          <div key={p.id} style={{ ...card, display: "grid", gap: "0.7rem" }}>
            <div style={{ display: "flex", gap: 8, justifyContent: "space-between", flexWrap: "wrap", alignItems: "baseline" }}>
              <b>{p.title}</b>
              <span style={muted}>{STATUS[p.status]} · {doneN} of {p.scenes.length} {p.source === "images" ? "clips" : "scenes"} made{p.source === "images" ? "" : ` · ${p.aspect}`}</span>
            </div>
            {p.status === "done" && p.url ? <video src={p.url} controls playsInline style={{ width: "100%", maxHeight: 420, borderRadius: 10, background: "#000" }} /> : null}
            {p.status === "done" && !p.url && p.source === "images" ? (
              <div style={{ display: "grid", gap: "0.6rem", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" }}>
                {p.scenes.filter((x) => x.url).map((x, n) => (
                  <div key={x.id} style={{ display: "grid", gap: 4 }}>
                    <video src={x.url} controls playsInline style={{ width: "100%", borderRadius: 10, background: "#000" }} />
                    <a className="btn-secondary" href={x.url} download style={{ textDecoration: "none", textAlign: "center" }}>Download video {n + 1}</a>
                  </div>
                ))}
              </div>
            ) : null}
            {p.error ? <p role="alert" style={{ ...muted, margin: 0, color: "var(--danger, #f87171)" }}>{p.error}</p> : null}
            {p.status === "draft" ? <p style={{ ...muted, margin: 0 }}>{p.planner === "builtin" ? "Planned without Claude: the scenes repeat your idea from different shots. " : ""}Look at the scenes, change any you like, then Start. {p.estimate ? `It will use up to ${p.estimate} Build Credits.` : ""}</p> : null}
            <details open={p.status === "draft"}>
              <summary style={{ cursor: "pointer", ...muted }}>Scenes ({p.scenes.length}) · {p.style}</summary>
              <ol style={{ margin: "0.5rem 0 0", paddingLeft: "1.2rem", display: "grid", gap: 6 }}>
                {p.scenes.map((s) => (
                  <li key={s.id} style={muted}>
                    {p.status === "draft"
                      ? <input key={`${s.id}:${s.prompt}`} defaultValue={s.prompt} maxLength={600} style={field} aria-label="Scene description" onBlur={(e) => { if (e.target.value.trim() !== s.prompt) void save(p, s.id, e.target.value); }} />
                      : <span>{s.prompt}</span>}
                    {p.status !== "draft" ? <span> — {s.status === "done" ? "made" : s.status === "running" ? "making…" : s.status === "failed" ? `failed${s.error ? `: ${s.error}` : ""}` : "waiting"}</span> : null}
                  </li>
                ))}
              </ol>
            </details>
            {p.status === "draft" && reviews[p.id] ? (
              <div style={{ border: "1px solid var(--border)", borderRadius: 12, padding: "0.7rem 0.8rem", display: "grid", gap: 6 }}>
                <b>AI Video Director: quality {reviews[p.id].score} out of 100</b>
                {reviews[p.id].note ? <span style={muted}>{reviews[p.id].note}</span> : null}
                {reviews[p.id].issues.length === 0 ? <span style={muted}>No problems found. The scenes are ready to make.</span> : (
                  <ul style={{ margin: 0, paddingLeft: "1.1rem", display: "grid", gap: 8 }}>
                    {reviews[p.id].issues.map((i, n) => (
                      <li key={`${i.sceneId}:${n}`} style={muted}>
                        <b>Scene {p.scenes.findIndex((s) => s.id === i.sceneId) + 1}{i.severity === "tip" ? " (tip)" : ""}:</b> {i.problem}
                        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 4 }}>
                          <em>{i.better}</em>
                          <button type="button" className="btn-secondary" onClick={() => void applySuggestion(p, i)}>Use this</button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {p.status === "draft" ? <button type="button" className="btn-secondary" disabled={busy === `review:${p.id}`} onClick={() => void review(p)}>{busy === `review:${p.id}` ? "Checking…" : "Quality check"}</button> : null}
              {p.status === "draft" ? <button type="button" className="btn-primary" disabled={busy === p.id} onClick={() => void act(p, "start")}>Start making it</button> : null}
              {p.status === "failed" || p.status === "cancelled" ? <button type="button" className="btn-primary" disabled={busy === p.id} onClick={() => void act(p, "start")}>Retry</button> : null}
              {p.status === "running" ? <button type="button" className="btn-secondary" disabled={busy === p.id} onClick={() => void act(p, "cancel")}>Stop making new clips</button> : null}
              {p.status === "done" && p.url ? <a className="btn-secondary" href={p.url} download style={{ textDecoration: "none" }}>Download</a> : null}
              {p.status === "done" && p.ugc?.srtUrl ? <a className="btn-secondary" href={p.ugc.srtUrl} download style={{ textDecoration: "none" }}>Download captions (.srt)</a> : null}
              {p.status !== "running" && p.status !== "joining" ? <button type="button" className="btn-secondary" onClick={() => void remove(p)}>Remove</button> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
