"use client";

// AI Video Creation > Quick Studio: make an AI picture or a short video clip from a description, using Kie AI. It works at once, while the Pro studio (Open-Higgsfield)
// is still starting. The server charges the credits, runs the task and saves the result; this screen only asks, and then looks at each running job every few seconds.

import { useCallback, useEffect, useMemo, useState } from "react";
import { LongVideoPanel, type LongConfig } from "./long-video";
import type { ImagesConfig } from "./image-video";
import { CharacterPanel } from "./characters";
import { UgcPanel, type UgcConfig } from "./ugc-ads";

interface Model { id: string; label: string; provider: string; note?: string; ratios: string[]; durations: number[] }
interface Job { id: string; kind: "image" | "video"; prompt: string; model: string; aspect: string; seconds?: number; status: "running" | "done" | "failed"; url?: string; error?: string; credits: number; createdAt: number }
interface Config {
  configured: boolean; admin: boolean; maxPrompt: number; credits: number | null; prices: { image: number; video: number };
  imageModels: Model[]; videoModels: Model[]; defaults: { image: string; video: string }; jobs: Job[]; long?: LongConfig; images?: ImagesConfig; characters?: { id: string; name: string; ready: boolean }[]; ugc?: UgcConfig;
}
export interface QuickPreview { config: Config }

const IMAGE_ASPECTS = ["1:1", "16:9", "9:16", "3:2", "2:3"];
const VIDEO_ASPECTS = ["16:9", "9:16", "1:1"];
const POLL_MS = 4000;
const card: React.CSSProperties = { background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 16, padding: "1rem 1.1rem" };
const muted: React.CSSProperties = { color: "var(--text-muted)", fontSize: "0.82rem", lineHeight: 1.5 };
const field: React.CSSProperties = { width: "100%", background: "var(--bg-hover, rgba(127,127,127,.12))", color: "inherit", border: "1px solid var(--border)", borderRadius: 10, padding: "0.55rem 0.7rem", font: "inherit" };

async function api<T>(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: T & { error?: string } }> {
  const res = await fetch(url, { cache: "no-store", ...init });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  return { ok: res.ok, status: res.status, data };
}

/** `preview` shows the screen with given data without asking the server (tests). */
export function QuickStudio({ preview, startOn }: { preview?: QuickPreview; startOn?: "long" }) {
  const [cfg, setCfg] = useState<Config | null>(preview?.config ?? null);
  const [loadError, setLoadError] = useState("");
  const [tab, setTab] = useState<"image" | "video" | "images" | "long" | "characters" | "ugc">(startOn === "long" ? "long" : "image");
  const kind: "image" | "video" = tab === "image" ? "image" : "video";
  const setKind = (k: "image" | "video") => setTab(k);
  const [prompt, setPrompt] = useState("");
  const [model, setModel] = useState<Record<"image" | "video", string>>({ image: "", video: "" });
  const [aspect, setAspect] = useState<Record<"image" | "video", string>>({ image: "1:1", video: "16:9" });
  const [seconds, setSeconds] = useState(5);
  const [jobs, setJobs] = useState<Job[]>(preview?.config.jobs ?? []);
  const [busy, setBusy] = useState(false);
  const [improving, setImproving] = useState(false);
  const [directorNote, setDirectorNote] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (preview) return;
    let live = true;
    api<Config>("/api/ai-video/quick").then((r) => {
      if (!live) return;
      if (!r.ok) { setLoadError(r.data.error ?? "Could not load Quick Studio."); return; }
      setCfg(r.data); setJobs(r.data.jobs);
    }).catch(() => live && setLoadError("Could not load Quick Studio."));
    return () => { live = false; };
  }, [preview]);

  const models = cfg ? (kind === "image" ? cfg.imageModels : cfg.videoModels) : [];
  const chosen = model[kind] || (cfg ? cfg.defaults[kind] : "");
  const info = models.find((m) => m.id === chosen);
  const allowed = kind === "image" ? IMAGE_ASPECTS : VIDEO_ASPECTS;
  const aspects = useMemo(() => { const x = (info?.ratios ?? []).filter((r) => allowed.includes(r)); return x.length ? x : allowed; }, [info, allowed]);
  const aspectNow = aspects.includes(aspect[kind]) ? aspect[kind] : aspects[0];
  const durations = kind === "video" ? info?.durations ?? [] : [];
  const secondsNow = durations.length ? (durations.includes(seconds) ? seconds : durations.reduce((b, x) => (Math.abs(x - 5) < Math.abs(b - 5) ? x : b), durations[0])) : 5;
  const price = cfg ? cfg.prices[kind] : 0;
  const grouped = useMemo(() => { const g = new Map<string, Model[]>(); for (const m of models) g.set(m.provider, [...(g.get(m.provider) ?? []), m]); return [...g.entries()]; }, [models]);

  const running = jobs.filter((j) => j.status === "running").map((j) => j.id).join(",");
  const look = useCallback(async (id: string) => {
    const r = await api<{ job?: Job }>(`/api/ai-video/quick/jobs/${encodeURIComponent(id)}`).catch(() => null);
    const job = r?.data.job;
    if (job) setJobs((all) => all.map((j) => (j.id === job.id ? job : j)));
  }, []);
  useEffect(() => {
    if (preview || !running) return;
    const t = setInterval(() => { for (const id of running.split(",")) void look(id); }, POLL_MS);
    return () => clearInterval(t);
  }, [running, preview, look]);

  /** The AI Video Director rewrites the prompt. The person sees the result in the box and can change it before making anything. */
  async function improve() {
    setImproving(true); setError(""); setDirectorNote("");
    try {
      const res = await fetch("/api/ai-video/quick/director", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "improve", kind, prompt }) });
      const data = (await res.json().catch(() => ({}))) as { result?: { prompt: string; notes: string[]; note?: string }; error?: string };
      if (!res.ok || !data.result) { setError(data.error ?? "The AI Video Director could not help. Try again."); return; }
      setPrompt(data.result.prompt.slice(0, (cfg?.maxPrompt ?? 2000)));
      setDirectorNote([...data.result.notes, data.result.note ?? ""].filter(Boolean).join(" "));
    } catch { setError("The AI Video Director could not be reached. Try again."); } finally { setImproving(false); }
  }
  async function make() {
    if (!cfg || busy) return;
    setBusy(true); setError("");
    const r = await api<{ job?: Job }>("/api/ai-video/quick/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, prompt, model: chosen, aspect: aspectNow, seconds: secondsNow }) }).catch(() => null);
    setBusy(false);
    if (!r || !r.ok || !r.data.job) { setError(r?.data.error ?? "Could not start. Try again."); return; }
    const job = r.data.job;
    setJobs((all) => [job, ...all]);
    if (cfg.credits !== null) setCfg({ ...cfg, credits: Math.max(0, cfg.credits - job.credits) });
  }
  async function remove(id: string) {
    const r = await api<object>(`/api/ai-video/quick/jobs/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    if (r?.ok) setJobs((all) => all.filter((j) => j.id !== id));
  }

  if (loadError) return <div style={card} role="alert"><p style={{ ...muted, margin: 0 }}>{loadError}</p></div>;
  if (!cfg) return <div style={card} aria-live="polite"><p style={{ ...muted, margin: 0 }}>Loading Quick Studio…</p></div>;
  if (!cfg.configured) {
    return (
      <div style={card} role="status">
        <b>Quick Studio is not set up yet</b>
        <p style={{ ...muted, margin: "0.3rem 0 0" }}>{cfg.admin ? "Add KIE_API_KEY to .env.local (get one at kie.ai/api-key) and restart the server." : "Ask your admin to turn on AI image and video making."}</p>
      </div>
    );
  }

  const tooShort = prompt.trim().length < 3;
  return (
    <div style={{ display: "grid", gap: "0.9rem" }}>
      <div style={{ ...card, display: "grid", gap: "0.8rem" }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
          <div role="tablist" aria-label="What to make" style={{ display: "flex", gap: 6 }}>
            {(["image", "video", ...(cfg.images ? ["images" as const] : []), ...(cfg.long ? ["long" as const] : []), ...(cfg.characters ? ["characters" as const] : []), ...(cfg.ugc && cfg.characters ? ["ugc" as const] : [])] as const).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "btn-primary" : "btn-secondary"} onClick={() => setTab(k)}>{k === "image" ? "AI Image" : k === "video" ? "AI Video clip" : k === "images" ? "Image to video" : k === "characters" ? "Characters" : k === "ugc" ? "UGC Ads" : "Long video"}</button>
            ))}
          </div>
          {cfg.credits !== null ? <span style={muted}>{cfg.credits} Build Credits left</span> : null}
        </div>

        {tab === "long" || tab === "images" || tab === "characters" || tab === "ugc" ? null : (<>
        <label style={{ display: "grid", gap: 4 }}>
          <span style={muted}>{kind === "image" ? "Describe the picture" : "Describe the clip: the subject, what moves, the camera"}</span>
          <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={cfg.maxPrompt} rows={4} style={{ ...field, resize: "vertical" }}
            placeholder={kind === "image" ? "A steaming bowl of ramen on a wooden table, soft window light, close-up" : "Slow push-in on a barista pouring latte art, warm morning light"} />
        </label>

        <div style={{ display: "grid", gap: "0.7rem", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
          <label style={{ display: "grid", gap: 4 }}>
            <span style={muted}>Model</span>
            <select value={chosen} onChange={(e) => setModel({ ...model, [kind]: e.target.value })} style={field}>
              {grouped.map(([provider, list]) => <optgroup key={provider} label={provider}>{list.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</optgroup>)}
            </select>
          </label>
          <div style={{ display: "grid", gap: 4 }}>
            <span style={muted}>Shape</span>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {aspects.map((a) => <button key={a} type="button" aria-pressed={aspectNow === a} className={aspectNow === a ? "btn-primary" : "btn-secondary"} onClick={() => setAspect({ ...aspect, [kind]: a })}>{a}</button>)}
            </div>
          </div>
          {durations.length ? (
            <label style={{ display: "grid", gap: 4 }}>
              <span style={muted}>Length</span>
              <select value={secondsNow} onChange={(e) => setSeconds(Number(e.target.value))} style={field}>{durations.map((d) => <option key={d} value={d}>{d} seconds</option>)}</select>
            </label>
          ) : null}
        </div>
        {info?.note ? <p style={{ ...muted, margin: 0 }}>{info.note}</p> : null}

        {directorNote ? <p style={{ ...muted, margin: 0 }}>AI Video Director: {directorNote}</p> : null}
        {error ? <p role="alert" style={{ ...muted, margin: 0, color: "var(--danger, #f87171)" }}>{error}</p> : null}
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" className="btn-secondary" disabled={improving || busy || tooShort} onClick={() => void improve()}>{improving ? "Improving…" : "Improve with AI Director"}</button>
          <button type="button" className="btn-primary" disabled={busy || tooShort} onClick={() => void make()}>{busy ? "Starting…" : kind === "image" ? "Make image" : "Make video"}</button>
          {cfg.credits !== null ? <span style={muted}>Costs {price} Build Credit{price === 1 ? "" : "s"}. Returned if it fails.</span> : null}
          {kind === "video" ? <span style={muted}>A clip takes a few minutes. You can leave this page open and keep working.</span> : null}
        </div>
        </>)}
      </div>

      {tab === "ugc" && cfg.ugc && cfg.characters ? <UgcPanel config={cfg.ugc} characters={cfg.characters} credits={cfg.credits} onMade={() => { void api<Config>("/api/ai-video/quick").then((r) => { if (r.ok) { setCfg(r.data); setJobs(r.data.jobs); } setTab("long"); }); }} /> : null}
      {tab === "characters" ? <CharacterPanel onOpenLong={() => { void api<Config>("/api/ai-video/quick").then((r) => { if (r.ok) { setCfg(r.data); setJobs(r.data.jobs); } setTab("long"); }); }} /> : null}

      {tab === "images" && cfg.long && cfg.images ? (
        <LongVideoPanel mode="images" images={cfg.images} config={cfg.long} credits={cfg.credits} defaultModel={cfg.defaults.video} preview={!!preview}
          models={cfg.videoModels.map((m) => ({ id: m.id, label: m.label, provider: m.provider, durations: m.durations }))} />
      ) : null}
      {tab === "long" && cfg.long ? (
        <LongVideoPanel config={cfg.long} credits={cfg.credits} defaultModel={cfg.defaults.video} preview={!!preview}
          models={cfg.videoModels.map((m) => ({ id: m.id, label: m.label, provider: m.provider, durations: m.durations }))} />
      ) : null}

      {tab !== "long" && tab !== "images" && tab !== "characters" && tab !== "ugc" && jobs.length ? (
        <div style={{ display: "grid", gap: "0.8rem", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))" }}>
          {jobs.map((j) => (
            <div key={j.id} style={{ ...card, padding: "0.7rem", display: "grid", gap: 8, alignContent: "start" }}>
              <div style={{ aspectRatio: j.aspect.replace(":", " / "), maxHeight: 340, background: "var(--bg-hover, rgba(127,127,127,.12))", borderRadius: 10, overflow: "hidden", display: "grid", placeItems: "center" }}>
                {j.status === "done" && j.url ? (j.kind === "image"
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={j.url} alt={j.prompt} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
                  : <video src={j.url} controls playsInline style={{ width: "100%", height: "100%", objectFit: "contain" }} />)
                  : j.status === "failed" ? <span role="alert" style={{ ...muted, padding: 12, textAlign: "center" }}>{j.error ?? "It could not be made."}</span>
                  : <span style={muted} aria-live="polite">{j.kind === "video" ? "Making your clip…" : "Making your picture…"}</span>}
              </div>
              <p style={{ ...muted, margin: 0, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{j.prompt}</p>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {j.status === "done" && j.url ? <a className="btn-secondary" href={j.url} download style={{ textDecoration: "none" }}>Download</a> : null}
                {j.status !== "running" ? <button type="button" className="btn-secondary" onClick={() => void remove(j.id)}>Remove</button> : null}
                {j.status === "failed" ? <button type="button" className="btn-secondary" onClick={() => { setKind(j.kind); setPrompt(j.prompt); }}>Use this description</button> : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
