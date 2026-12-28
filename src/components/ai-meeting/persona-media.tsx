"use client";

// AI Meeting > persona wizard > Voice and Face: record or upload a voice sample (with a live waveform), upload a face video or photo, preview them,
// and turn the voice sample into a cloned voice. Files are saved on the server for this persona only (/api/ai-meeting/personas/[id]/media).

import { useCallback, useEffect, useRef, useState } from "react";
import type { Persona } from "@/lib/ai-meeting/types";
import { POSES, POSE_KEYS, poseMedia } from "@/lib/ai-meeting/poses";
import { BlockedAlert } from "@/components/ai-meeting/blocked-alert";
import type { BlockedKind } from "@/lib/ai-meeting/browser";

type Tone = "neutral" | "good" | "warn" | "bad" | "info";
export interface MediaUi { Chip: React.ComponentType<{ tone?: Tone; children: React.ReactNode; title?: string }>; Row: React.ComponentType<{ children: React.ReactNode }>; muted: React.CSSProperties; dash: React.CSSProperties }
interface Common { persona: Persona | null; ensureId: () => Promise<string | null>; onChange: (p: Persona) => void; ui: MediaUi }

const MIN_VOICE = 60;
const MAX_VOICE = 180;
export const mmss = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const mediaUrl = (id: string, kind: string, at?: number) => `/api/ai-meeting/personas/${id}/media?kind=${kind}${at ? `&v=${at}` : ""}`;

/** Sends a file with progress (fetch cannot report upload progress). Resolves the parsed answer. */
function put(url: string, blob: Blob, mime: string, onProgress: (pct: number) => void): Promise<{ ok: boolean; error?: string; persona?: Persona }> {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    x.setRequestHeader("Content-Type", mime);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
    x.onload = () => { try { resolve(JSON.parse(x.responseText)); } catch { resolve({ ok: false, error: x.status === 413 ? "That file is too large." : "The server could not save the file." }); } };
    x.onerror = () => resolve({ ok: false, error: "Could not reach the server. Try again." });
    x.send(blob);
  });
}

/** Length of an audio or video file in seconds (0 when the browser cannot tell). MediaRecorder files report Infinity until seeked to the end. */
function lengthOf(blob: Blob, tag: "audio" | "video"): Promise<number> {
  return new Promise((resolve) => {
    const el = document.createElement(tag);
    const url = URL.createObjectURL(blob);
    const done = (n: number) => { URL.revokeObjectURL(url); resolve(Number.isFinite(n) && n > 0 ? n : 0); };
    el.preload = "metadata";
    el.onloadedmetadata = () => {
      if (el.duration === Infinity) { el.onseeked = () => done(el.duration); el.currentTime = 1e101; } else done(el.duration);
    };
    el.onerror = () => done(0);
    el.src = url;
    setTimeout(() => done(0), 8000);
  });
}

async function del(url: string): Promise<{ ok: boolean; error?: string; persona?: Persona }> {
  const r = await fetch(url, { method: "DELETE", cache: "no-store" }).catch(() => null);
  return (await r?.json().catch(() => null)) ?? { ok: false, error: "Could not reach the server. Try again." };
}

interface ReadyVoice { id: string; name: string; description: string; previewUrl: string }

/** "Which voice should it use?": its own cloned voice (from the uploaded sample), a ready-made voice, or one of the browser's voices. Saves on every change. */
function VoicePicker({ persona, ensureId, onChange, ui, voiceCloning, language }: Common & { voiceCloning: boolean; language: string }) {
  const { Chip, muted } = ui;
  const [ready, setReady] = useState<ReadyVoice[] | null>(null);
  const [browserVoices, setBrowserVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const choice = persona?.voiceChoice;
  const mode = choice?.mode ?? (persona?.voiceId ? "clone" : "browser");

  useEffect(() => {
    if (!voiceCloning) return;
    let live = true;
    void fetch("/api/ai-meeting/voices", { cache: "no-store" }).then((r) => r.json()).then((j: { ok?: boolean; voices?: ReadyVoice[] }) => { if (live) setReady(j?.ok ? j.voices ?? [] : []); }).catch(() => { if (live) setReady([]); });
    return () => { live = false; };
  }, [voiceCloning]);
  useEffect(() => {
    const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
    if (!synth) return;
    const load = () => setBrowserVoices(synth.getVoices());
    load();
    synth.addEventListener?.("voiceschanged", load);
    return () => synth.removeEventListener?.("voiceschanged", load);
  }, []);

  const save = async (next: { mode: "clone" | "library" | "browser"; id?: string; name?: string }) => {
    const id = await ensureId();
    if (!id) return;
    setBusy(true); setMsg("");
    const r = await fetch(`/api/ai-meeting/personas/${id}/voice`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) }).then((x) => x.json()).catch(() => null) as { ok?: boolean; error?: string; persona?: Persona } | null;
    setBusy(false);
    if (r?.ok && r.persona) onChange(r.persona); else setMsg(r?.error ?? "Could not save the voice choice.");
  };
  const sample = persona?.media?.voice;
  /** Picking "My uploaded voice" with no clone yet makes the clone from the saved sample first, then selects it. */
  const chooseClone = async () => {
    if (persona?.voiceId) { await save({ mode: "clone" }); return; }
    if (!voiceCloning) { setMsg("Turning your sample into a voice needs an ElevenLabs key in the Shared connector library."); return; }
    if ((sample?.seconds ?? 0) < MIN_VOICE) { setMsg(`Your sample is ${mmss(sample?.seconds ?? 0)}. It needs ${mmss(MIN_VOICE)} or more. Record or upload a longer one above.`); return; }
    const id = await ensureId();
    if (!id) return;
    setBusy(true); setMsg("Creating your voice from the sample. This takes a moment…");
    const r = await fetch(`/api/ai-meeting/personas/${id}/voice`, { method: "POST", cache: "no-store" }).then((x) => x.json()).catch(() => null) as { ok?: boolean; error?: string; persona?: Persona } | null;
    setBusy(false);
    if (!r?.ok || !r.persona) { setMsg(r?.error ?? "Could not create the voice from your sample."); return; }
    onChange(r.persona);
    setMsg("");
    await save({ mode: "clone" });
  };
  const preview = (url: string) => { void new Audio(url).play().catch(() => setMsg("The preview could not play. Check the sound is not muted.")); };
  const previewBrowser = (uri: string) => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const u = new SpeechSynthesisUtterance(language === "English" ? "Hello, this is how I will sound in your meeting." : "Hello, this is how I will sound.");
    const v = synth.getVoices().find((x) => x.voiceURI === uri);
    if (v) { u.voice = v; u.lang = v.lang; }
    synth.cancel(); setTimeout(() => synth.speak(u), 80);
  };
  const lang2 = ({ Hindi: "hi", Hinglish: "en", Bengali: "bn", Marathi: "mr", Gujarati: "gu", Tamil: "ta", Telugu: "te", Kannada: "kn", Malayalam: "ml", Punjabi: "pa", Odia: "or", Urdu: "ur", English: "en" } as Record<string, string>)[language] ?? "en";
  const sorted = [...browserVoices].sort((a, b) => Number(b.lang.toLowerCase().startsWith(lang2)) - Number(a.lang.toLowerCase().startsWith(lang2)));

  const row = (on: boolean): React.CSSProperties => ({ display: "flex", flexDirection: "column", gap: 6, padding: "10px 12px", borderRadius: 10, border: `1px solid ${on ? "#2B55D9" : "var(--border)"}`, background: on ? "rgba(43,85,217,.08)" : "transparent" });
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }} role="radiogroup" aria-label="Which voice should it use?">
      <div style={{ fontSize: "0.9rem", fontWeight: 700 }}>Which voice should it use?</div>
      <label style={row(mode === "clone")}>
        <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input type="radio" name="voice-mode" checked={mode === "clone"} disabled={busy || !sample} onChange={() => void chooseClone()} />
          <b style={{ fontSize: "0.85rem" }}>My uploaded voice</b>{mode === "clone" && persona?.voiceId ? <Chip tone="good">In use</Chip> : null}
        </span>
        <span style={muted}>{persona?.voiceId ? "The persona speaks in the voice cloned from your uploaded or recorded sample." : sample ? "Select this to turn your saved sample into the persona's voice. It is created for you the first time." : "Add a sample above (a minute or more) to use it."}</span>
      </label>
      <div style={row(mode === "library")}>
        <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input type="radio" name="voice-mode" checked={mode === "library"} disabled={busy || !voiceCloning || !ready?.length} onChange={() => ready?.[0] && void save({ mode: "library", id: choice?.mode === "library" && choice.id ? choice.id : ready[0].id })} />
          <b style={{ fontSize: "0.85rem" }}>A ready-made voice</b>{mode === "library" ? <Chip tone="good">In use</Chip> : null}
        </label>
        {!voiceCloning ? <span style={muted}>Needs an ElevenLabs key in the Shared connector library.</span>
          : ready === null ? <span style={muted}>Loading voices…</span>
          : !ready.length ? <span style={muted}>No ready-made voices were found for this ElevenLabs account.</span>
          : (
            <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <select className="input" aria-label="Ready-made voice" value={mode === "library" ? choice?.id ?? "" : ""} disabled={busy} onChange={(e) => e.target.value && void save({ mode: "library", id: e.target.value })} style={{ flex: 1, fontSize: "0.8rem" }}>
                {mode !== "library" ? <option value="">Choose a voice…</option> : null}
                {ready.map((v) => <option key={v.id} value={v.id}>{v.name}{v.description ? ` · ${v.description}` : ""}</option>)}
              </select>
              <button type="button" className="btn-secondary" disabled={!ready.find((v) => v.id === (mode === "library" ? choice?.id : ""))?.previewUrl} onClick={() => { const v = ready.find((x) => x.id === choice?.id); if (v?.previewUrl) preview(v.previewUrl); }}>Preview</button>
            </span>
          )}
      </div>
      <div style={row(mode === "browser")}>
        <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input type="radio" name="voice-mode" checked={mode === "browser"} disabled={busy} onChange={() => void save({ mode: "browser", id: choice?.mode === "browser" ? choice.id : undefined, name: choice?.mode === "browser" ? choice.name : undefined })} />
          <b style={{ fontSize: "0.85rem" }}>A voice from this browser</b>{mode === "browser" ? <Chip tone="good">In use</Chip> : null}
        </label>
        {sorted.length ? (
          <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <select className="input" aria-label="Browser voice" value={mode === "browser" ? choice?.id ?? "" : ""} disabled={busy} onChange={(e) => { const v = sorted.find((x) => x.voiceURI === e.target.value); void save({ mode: "browser", id: v?.voiceURI, name: v?.name }); }} style={{ flex: 1, fontSize: "0.8rem" }}>
              <option value="">Default for {language}</option>
              {sorted.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name} ({v.lang})</option>)}
            </select>
            <button type="button" className="btn-secondary" onClick={() => previewBrowser(mode === "browser" ? choice?.id ?? "" : "")}>Preview</button>
          </span>
        ) : <span style={muted}>This browser has no voices to list. It will use its default voice.</span>}
        <span style={muted}>Free, but the voices differ from browser to browser and from one computer to another.</span>
      </div>
      {msg ? <div role="alert" style={{ color: "#F87171", fontSize: "0.8rem" }}>{msg}</div> : null}
    </div>
  );
}

export function VoiceCard({ persona, ensureId, onChange, ui, voiceCloning, subject, language }: Common & { voiceCloning: boolean; subject: string; language: string }) {
  const { Chip, Row, muted, dash } = ui;
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [busy, setBusy] = useState("");
  const [pct, setPct] = useState(0);
  const [err, setErr] = useState("");
  const [blocked, setBlocked] = useState<BlockedKind | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const live = useRef<{ rec: MediaRecorder; stream: MediaStream; ctx: AudioContext; raf: number; tick: ReturnType<typeof setInterval>; t0: number } | null>(null);
  const fileIn = useRef<HTMLInputElement | null>(null);

  const sample = persona?.media?.voice;
  const seconds = recording ? elapsed : sample?.seconds ?? 0;

  const upload = useCallback(async (blob: Blob, secs: number) => {
    setErr(""); setBusy("Saving…"); setPct(0);
    const id = await ensureId();
    if (!id) { setBusy(""); setErr("Give the persona a name first (step 1)."); return; }
    const mime = (blob.type || "audio/webm").split(";")[0];
    const r = await put(`${mediaUrl(id, "voice")}&seconds=${Math.round(secs)}`, blob, mime, setPct);
    setBusy("");
    if (!r.ok || !r.persona) { setErr(r.error ?? "Could not save the sample."); return; }
    onChange(r.persona);
  }, [ensureId, onChange]);

  const stopLive = useCallback(() => {
    const l = live.current;
    if (!l) return;
    cancelAnimationFrame(l.raf); clearInterval(l.tick);
    if (l.rec.state !== "inactive") l.rec.stop();
    l.stream.getTracks().forEach((t) => t.stop());
    void l.ctx.close().catch(() => {});
  }, []);
  useEffect(() => () => { stopLive(); }, [stopLive]);

  const draw = (analyser: AnalyserNode) => {
    const c = canvas.current;
    const g = c?.getContext("2d");
    if (!c || !g || !live.current) return;
    const data = new Uint8Array(analyser.frequencyBinCount);
    const loop = () => {
      if (!live.current) return;
      analyser.getByteFrequencyData(data);
      g.clearRect(0, 0, c.width, c.height);
      g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#ec4899";
      const bars = 48, w = c.width / bars;
      for (let i = 0; i < bars; i++) {
        const v = data[Math.floor((i / bars) * data.length * 0.6)] / 255;
        const h = Math.max(3, v * c.height);
        g.fillRect(i * w + 1, (c.height - h) / 2, w - 2, h);
      }
      live.current.raf = requestAnimationFrame(loop);
    };
    live.current.raf = requestAnimationFrame(loop);
  };

  const start = async () => {
    setErr(""); setBlocked(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { setErr("This browser cannot record. Use Upload instead."); return; }
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (e) { const n = e instanceof DOMException ? e.name : ""; if (n === "NotFoundError" || n === "OverconstrainedError") setErr("No microphone was found. Connect one, or use Upload instead."); else setBlocked("mic"); return; }
    const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find((m) => MediaRecorder.isTypeSupported(m));
    const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks: Blob[] = [];
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const t0 = performance.now();
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      const secs = (performance.now() - t0) / 1000;
      live.current = null; setRecording(false);
      if (chunks.length) void upload(new Blob(chunks, { type: rec.mimeType || mimeType || "audio/webm" }), secs);
    };
    const tick = setInterval(() => {
      const s = (performance.now() - t0) / 1000;
      setElapsed(s);
      if (s >= MAX_VOICE) stopLive();
    }, 250);
    live.current = { rec, stream, ctx, raf: 0, tick, t0 };
    rec.start(1000);
    setElapsed(0); setRecording(true);
    draw(analyser);
  };

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setErr("");
    if (!file.type.startsWith("audio/")) { setErr("Use an audio file (mp3, wav, m4a, webm or ogg)."); return; }
    if (file.size > 25 * 1024 * 1024) { setErr("That file is too large. The limit is 25 MB."); return; }
    await upload(file, await lengthOf(file, "audio"));
  };

  const remove = async () => {
    if (!persona) return;
    setBusy("Removing…");
    const r = await del(mediaUrl(persona.id, "voice"));
    setBusy("");
    if (r.ok && r.persona) onChange(r.persona); else setErr(r.error ?? "Could not remove the sample.");
  };

  const clone = async () => {
    if (!persona) return;
    setErr(""); setBusy("Creating the voice…");
    const r = await fetch(`/api/ai-meeting/personas/${persona.id}/voice`, { method: "POST", cache: "no-store" }).then((x) => x.json()).catch(() => null) as { ok?: boolean; error?: string; persona?: Persona } | null;
    setBusy("");
    if (r?.ok && r.persona) onChange(r.persona); else setErr(r?.error ?? "Could not create the voice.");
  };

  const enough = seconds >= MIN_VOICE;
  const active = persona?.status === "active";
  const why = !voiceCloning ? "" : !sample ? "" : !enough ? `Needs ${mmss(MIN_VOICE)} or more.` : persona?.voiceId ? "" : !active ? "Save the persona first (step 6)." : "";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ ...dash, minHeight: 64, padding: "0.5rem" }}>Script to read aloud: “I, {subject || "[full name]"}, authorize this workspace to create and use an AI version of my voice.” Then keep talking naturally for a minute or more.</div>
      <div style={{ ...dash, height: 56, padding: 0, overflow: "hidden" }}>
        {recording ? <canvas ref={canvas} width={600} height={56} style={{ width: "100%", height: "100%" }} aria-label="Live waveform" /> : sample && persona ? <audio key={sample.at} controls preload="metadata" src={mediaUrl(persona.id, "voice", sample.at)} style={{ width: "100%" }} aria-label="Voice sample" /> : <span>Waveform appears while you record</span>}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="btn-secondary" style={{ flex: 1 }} disabled={Boolean(busy)} onClick={() => (recording ? stopLive() : void start())}>{recording ? "Stop" : sample ? "Record again" : "Record"}</button>
        <button type="button" className="btn-secondary" style={{ flex: 1 }} disabled={Boolean(busy) || recording} onClick={() => fileIn.current?.click()}>Upload</button>
        <input ref={fileIn} type="file" accept="audio/*" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", gap: 12 }}><span style={{ ...muted, flex: 1 }}>{recording ? "Recording… stops by itself at 3:00" : "Sample length"}</span><span style={{ fontSize: "0.75rem", fontWeight: 600 }}>{mmss(seconds)} of {mmss(MIN_VOICE)} minimum</span></div>
        <div style={{ height: 8, borderRadius: 4, background: "var(--bg-hover, rgba(127,127,127,.2))", overflow: "hidden" }}><div style={{ height: "100%", width: `${Math.min(100, (seconds / MIN_VOICE) * 100)}%`, background: enough ? "#34D399" : "var(--accent)", transition: "width .25s" }} /></div>
        {busy && pct > 0 && pct < 100 ? <div style={muted}>{busy} {pct}%</div> : busy ? <div style={muted}>{busy}</div> : null}
      </div>
      {err ? <div role="alert" style={{ color: "#F87171", fontSize: "0.8rem" }}>{err}</div> : null}
      {blocked ? <BlockedAlert kind={blocked} onRetry={blocked === "mic" ? () => { setBlocked(null); void start(); } : undefined} onClose={() => setBlocked(null)} /> : null}
      <Row>
        {sample ? <Chip tone={enough ? "good" : "warn"}>{enough ? `Sample saved · ${mmss(sample.seconds ?? 0)}` : `Sample saved · needs ${mmss(MIN_VOICE)}`}</Chip> : <Chip>No sample yet</Chip>}
        {persona?.voiceId ? <Chip tone="good">Voice cloned</Chip> : !voiceCloning ? <Chip tone="warn" title="Add an ElevenLabs key in the Shared connector library to turn the sample into a cloned voice.">Voice cloning: ElevenLabs key not set</Chip> : null}
        <Chip>{language}</Chip>
      </Row>
      {sample && voiceCloning ? (
        <Row>
          {!persona?.voiceId ? <button type="button" className="btn-primary" disabled={Boolean(busy) || !enough || !active} title={why || undefined} onClick={() => void clone()}>Create my voice</button> : <button type="button" className="btn-secondary" disabled={Boolean(busy)} onClick={() => void clone()}>Re-create voice</button>}
          <button type="button" className="btn-secondary" disabled={Boolean(busy)} onClick={() => void remove()}>Remove sample</button>
          {why ? <span style={muted}>{why}</span> : null}
        </Row>
      ) : sample ? <Row><button type="button" className="btn-secondary" disabled={Boolean(busy)} onClick={() => void remove()}>Remove sample</button></Row> : null}
      <VoicePicker persona={persona} ensureId={ensureId} onChange={onChange} ui={ui} voiceCloning={voiceCloning} language={language} />
    </div>
  );
}

/**
 * The character sheet, like a Soul ID character: one wide picture of the persona from every side (front, three-quarter, profile, back) with a row of expressions,
 * drawn by Kie AI from the face photo so the face, hair and clothes stay the same in every pose. A reference for designing the avatar and the face video.
 */
function CharacterSheet({ persona, onChange, ui }: { persona: Persona; onChange: (p: Persona) => void; ui: MediaUi }) {
  const { muted } = ui;
  const [step, setStep] = useState("");
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(false);
  const sheet = persona.media?.sheet;
  const working = step !== "";
  const make = async () => {
    setErr(""); setStep("Starting…");
    const start = await fetch(`/api/ai-meeting/personas/${persona.id}/sheet`, { method: "POST", cache: "no-store" }).then((x) => x.json()).catch(() => null) as { ok?: boolean; error?: string; jobId?: string } | null;
    if (!start?.ok || !start.jobId) { setStep(""); setErr(start?.error ?? "Could not start the character sheet."); return; }
    const t0 = Date.now();
    while (Date.now() - t0 < 6 * 60_000) {
      await new Promise((r) => setTimeout(r, 3000));
      const j = await fetch(`/api/ai-meeting/personas/${persona.id}/sheet?job=${encodeURIComponent(start.jobId)}`, { cache: "no-store" }).then((x) => x.json()).catch(() => null) as { ok?: boolean; status?: string; step?: string; error?: string; persona?: Persona } | null;
      if (!j?.ok) continue;
      if (j.status === "done") { setStep(""); if (j.persona) onChange(j.persona); return; }
      if (j.status === "failed") { setStep(""); setErr(j.error ?? "The character sheet failed."); return; }
      setStep(j.step ? `${j.step}…` : "Working…");
    }
    setStep(""); setErr("The character sheet is taking too long. Try again in a moment.");
  };
  const remove = async () => {
    setErr("");
    const r = await fetch(`/api/ai-meeting/personas/${persona.id}/sheet`, { method: "DELETE", cache: "no-store" }).then((x) => x.json()).catch(() => null) as { ok?: boolean; error?: string; persona?: Persona } | null;
    if (r?.ok && r.persona) onChange(r.persona); else setErr(r?.error ?? "Could not remove the character sheet.");
  };
  const src = sheet ? mediaUrl(persona.id, "sheet", sheet.at) : "";
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ fontSize: "0.85rem", fontWeight: 600 }}>Character sheet <span style={{ ...muted, fontWeight: 400 }}>(like a Soul ID character)</span></div>
      <div style={muted}>One picture of this person from every side, front, three-quarter, profile and back, with a row of expressions, drawn by Kie AI from the face photo so the face, hair and clothes stay the same. It uses Kie AI credits and takes about a minute.</div>
      {sheet ? (
        <>
          <img key={sheet.at} alt="Character sheet" src={src} onClick={() => setOpen(true)} style={{ maxWidth: "100%", maxHeight: 220, display: "block", borderRadius: 8, cursor: "zoom-in", border: "1px solid var(--border)" }} />
          {open ? (
            <div role="dialog" aria-label="Character sheet" onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(0,0,0,.8)", display: "grid", placeItems: "center", padding: "1rem", cursor: "zoom-out" }}>
              <img alt="Character sheet, full size" src={src} style={{ maxWidth: "96vw", maxHeight: "92vh", borderRadius: 8 }} />
            </div>
          ) : null}
        </>
      ) : null}
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" className="btn-primary" disabled={working} onClick={() => void make()}>{working ? step : sheet ? "Make a new sheet" : "Create character sheet"}</button>
        {sheet ? <a className="btn-secondary" href={src} download={`${persona.name || "character"}-sheet`} style={{ textDecoration: "none" }}>Download</a> : null}
        {sheet ? <button type="button" className="btn-secondary" disabled={working} onClick={() => void remove()}>Remove</button> : null}
      </div>
      {err ? <div role="alert" style={{ color: "#F87171", fontSize: "0.8rem" }}>{err}</div> : null}
    </div>
  );
}

/** Avatar postures: the persona drawn in a relaxed pose, several hand and body gestures, a smile and an open mouth, so the live meeting face can move like a person on camera. */
function AvatarPostures({ persona, onChange, ui }: { persona: Persona; onChange: (p: Persona) => void; ui: MediaUi }) {
  const { muted } = ui;
  const [step, setStep] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const made = POSE_KEYS.filter((k) => persona.media?.[poseMedia(k)]);
  const rest = persona.media?.["pose-rest"];
  const working = step !== "";
  const make = async () => {
    setErr(""); setStep("Starting…");
    const start = await fetch(`/api/ai-meeting/personas/${persona.id}/poses`, { method: "POST", cache: "no-store" }).then((x) => x.json()).catch(() => null) as { ok?: boolean; error?: string; jobId?: string } | null;
    if (!start?.ok || !start.jobId) { setStep(""); setErr(start?.error ?? "Could not start the avatar postures."); return; }
    const t0 = Date.now();
    while (Date.now() - t0 < 12 * 60_000) {
      await new Promise((r) => setTimeout(r, 4000));
      const j = await fetch(`/api/ai-meeting/personas/${persona.id}/poses?job=${encodeURIComponent(start.jobId)}`, { cache: "no-store" }).then((x) => x.json()).catch(() => null) as { ok?: boolean; status?: string; step?: string; done?: number; total?: number; error?: string; persona?: Persona } | null;
      if (!j?.ok) continue;
      if (j.persona) onChange(j.persona);
      if (j.status === "done") { setStep(""); return; }
      if (j.status === "failed") { setStep(""); setErr(j.error ?? "The avatar postures failed."); return; }
      setStep(`Picture ${Math.min((j.done ?? 0) + 1, j.total ?? POSE_KEYS.length)} of ${j.total ?? POSE_KEYS.length}…`);
    }
    setStep(""); setErr("The avatar postures are taking too long. Try again in a moment.");
  };
  const post = async (body: object, method = "POST") => {
    setBusy(true); setErr("");
    const r = await fetch(`/api/ai-meeting/personas/${persona.id}/${method === "DELETE" ? "poses" : "mouth"}`, { method, headers: { "Content-Type": "application/json" }, body: method === "DELETE" ? undefined : JSON.stringify({ ...body, pose: true }), cache: "no-store" }).then((x) => x.json()).catch(() => null) as { ok?: boolean; error?: string; persona?: Persona } | null;
    setBusy(false);
    if (r?.ok && r.persona) onChange(r.persona); else setErr(r?.error ?? "Could not save that.");
  };
  const m = persona.pmouth ?? { x: 0.5, y: 0.5 };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ fontSize: "0.85rem", fontWeight: 600 }}>Avatar postures <span style={{ ...muted, fontWeight: 400 }}>(hands, body, smile and teeth in the live meeting)</span></div>
      <div style={muted}>Eight pictures of this person made from the face photo{persona.media?.sheet ? " and the character sheet" : ""}: relaxed, open palm, pointing, hand on chest, thinking, leaning in, a smile and an open mouth. In the meeting the avatar changes posture as it talks, smiles when it starts and ends, and shows real teeth when the mouth opens. It uses Kie AI credits (8 pictures) and takes a few minutes.</div>
      {made.length ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 6, maxWidth: 520 }}>
          {POSES.filter((d) => made.includes(d.key)).map((d) => (
            <figure key={d.key} style={{ margin: 0 }}>
              <img alt={d.label} src={mediaUrl(persona.id, poseMedia(d.key), persona.media?.[poseMedia(d.key)]?.at)} style={{ width: "100%", aspectRatio: "16 / 9", objectFit: "cover", borderRadius: 6, border: "1px solid var(--border)", display: "block" }} />
              <figcaption style={{ ...muted, fontSize: "0.7rem" }}>{d.label}</figcaption>
            </figure>
          ))}
        </div>
      ) : null}
      {rest ? (
        <>
          <div style={muted}>Click the middle of the lips in the relaxed picture so the mouth opens in the right place. {persona.pmouth ? "" : "Until you click, a typical portrait position is used."}</div>
          <div style={{ position: "relative", alignSelf: "flex-start", lineHeight: 0, cursor: busy ? "wait" : "crosshair" }}
            onClick={(e) => { if (busy) return; const r = e.currentTarget.getBoundingClientRect(); void post({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }); }}>
            <img key={rest.at} alt="Click on the mouth" src={mediaUrl(persona.id, "pose-rest", rest.at)} style={{ maxWidth: "100%", maxHeight: 240, display: "block", borderRadius: 8 }} />
            <span aria-hidden="true" style={{ position: "absolute", left: `${m.x * 100}%`, top: `${m.y * 100}%`, width: 18, height: 18, marginLeft: -9, marginTop: -9, borderRadius: "50%", border: "2px solid #fff", boxShadow: "0 0 0 2px rgba(0,0,0,.6)", background: "rgba(236,72,153,.55)", pointerEvents: "none" }} />
          </div>
          {persona.pmouth ? <button type="button" className="btn-secondary" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={() => void post({ reset: true })}>Reset to default</button> : null}
        </>
      ) : null}
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" className="btn-primary" disabled={working} onClick={() => void make()}>{working ? step : made.length ? "Make new postures" : "Create avatar postures"}</button>
        {made.length ? <button type="button" className="btn-secondary" disabled={working || busy} onClick={() => void post({}, "DELETE")}>Remove</button> : null}
      </div>
      {err ? <div role="alert" style={{ color: "#F87171", fontSize: "0.8rem" }}>{err}</div> : null}
    </div>
  );
}

/** "Where are the eyes?": the animated face blinks there. Click the left eye, then the right eye on the photo; saved after the second click. */
function EyesPlacer({ persona, onChange, ui }: { persona: Persona; onChange: (p: Persona) => void; ui: MediaUi }) {
  const { muted } = ui;
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [first, setFirst] = useState<{ x: number; y: number } | null>(null);
  const photo = persona.media?.photo;
  if (!photo) return null;
  const e = persona.eyes;
  const save = async (body: object) => {
    setBusy(true); setErr("");
    const r = await fetch(`/api/ai-meeting/personas/${persona.id}/eyes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" }).then((x) => x.json()).catch(() => null) as { ok?: boolean; error?: string; persona?: Persona } | null;
    setBusy(false);
    if (r?.ok && r.persona) onChange(r.persona); else setErr(r?.error ?? "Could not save the eye position.");
  };
  const dot = (x: number, y: number, key: string) => <span key={key} aria-hidden="true" style={{ position: "absolute", left: `${x * 100}%`, top: `${y * 100}%`, width: 12, height: 12, marginLeft: -6, marginTop: -6, borderRadius: "50%", border: "2px solid #fff", boxShadow: "0 0 0 2px rgba(0,0,0,.6)", background: "rgba(56,189,248,.65)", pointerEvents: "none" }} />;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ fontSize: "0.85rem", fontWeight: 600 }}>Eye position <span style={{ ...muted, fontWeight: 400 }}>(so the blinks land on the eyes)</span></div>
      <div style={muted}>{first ? "Now click the right eye." : "Click the left eye, then the right eye."} {e ? "" : "Until you do, the eyes are estimated from the mouth."}</div>
      <div style={{ position: "relative", alignSelf: "flex-start", lineHeight: 0, cursor: busy ? "wait" : "crosshair" }}
        onClick={(ev) => {
          if (busy) return;
          const r = ev.currentTarget.getBoundingClientRect();
          const p = { x: (ev.clientX - r.left) / r.width, y: (ev.clientY - r.top) / r.height };
          if (!first) { setFirst(p); return; }
          setFirst(null);
          void save({ x: (first.x + p.x) / 2, y: (first.y + p.y) / 2, gap: Math.abs(p.x - first.x) / 2 });
        }}>
        <img key={photo.at} alt="Click on each eye" src={mediaUrl(persona.id, "photo", photo.at)} style={{ maxWidth: "100%", maxHeight: 240, display: "block", borderRadius: 8 }} />
        {first ? dot(first.x, first.y, "f") : e ? [dot(e.x - e.gap, e.y, "l"), dot(e.x + e.gap, e.y, "r")] : null}
      </div>
      {e || first ? <button type="button" className="btn-secondary" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={() => { setFirst(null); if (e) void save({ reset: true }); }}>{e ? "Reset to estimate" : "Cancel"}</button> : null}
      {err ? <div role="alert" style={{ color: "#F87171", fontSize: "0.8rem" }}>{err}</div> : null}
    </div>
  );
}

/** "Where is the mouth?": the animated face (on the camera in Zoom, Meet and Teams) moves the jaw at this spot. Click the mouth on the photo; saved at once. */
function MouthPlacer({ persona, onChange, ui, inVideo = false }: { persona: Persona; onChange: (p: Persona) => void; ui: MediaUi; /** Place the mouth in the face video (used by the live lip-sync) instead of the photo. */ inVideo?: boolean }) {
  const { muted } = ui;
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const photo = inVideo ? persona.media?.video : persona.media?.photo;
  if (!photo) return null;
  const placed = inVideo ? persona.vmouth : persona.mouth;
  const m = placed ?? { x: 0.5, y: inVideo ? 0.6 : 0.66 };
  const save = async (body: object) => {
    setBusy(true); setErr("");
    const r = await fetch(`/api/ai-meeting/personas/${persona.id}/mouth`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, ...(inVideo ? { video: true } : {}) }), cache: "no-store" }).then((x) => x.json()).catch(() => null) as { ok?: boolean; error?: string; persona?: Persona } | null;
    setBusy(false);
    if (r?.ok && r.persona) onChange(r.persona); else setErr(r?.error ?? "Could not save the mouth position.");
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ fontSize: "0.85rem", fontWeight: 600 }}>{inVideo ? "Mouth position in the video" : "Mouth position"} <span style={{ ...muted, fontWeight: 400 }}>{inVideo ? "(so the AI's voice moves the lips in your video)" : "(for the animated face in Zoom, Meet and Teams)"}</span></div>
      <div style={muted}>{inVideo ? "Click the middle of the lips in the picture below. While the AI speaks, a closed mouth from your video opens and closes to its voice there." : "Click on the mouth in the photo. The jaw moves there while the AI speaks."} {placed ? "" : "Until you click, a typical portrait position is used."}</div>
      <div style={{ position: "relative", alignSelf: "flex-start", lineHeight: 0, cursor: busy ? "wait" : "crosshair" }}
        onClick={(e) => { if (busy) return; const r = e.currentTarget.getBoundingClientRect(); void save({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }); }}>
        {inVideo
          ? <video key={photo.at} aria-label="Click on the mouth" src={mediaUrl(persona.id, "video", photo.at)} muted playsInline preload="metadata" onLoadedMetadata={(e) => { e.currentTarget.currentTime = 0.5; }} style={{ maxWidth: "100%", maxHeight: 240, display: "block", borderRadius: 8 }} />
          : <img key={photo.at} alt="Click on the mouth" src={mediaUrl(persona.id, "photo", photo.at)} style={{ maxWidth: "100%", maxHeight: 240, display: "block", borderRadius: 8 }} />}
        <span aria-hidden="true" style={{ position: "absolute", left: `${m.x * 100}%`, top: `${m.y * 100}%`, width: 18, height: 18, marginLeft: -9, marginTop: -9, borderRadius: "50%", border: "2px solid #fff", boxShadow: "0 0 0 2px rgba(0,0,0,.6)", background: "rgba(236,72,153,.55)", pointerEvents: "none" }} />
      </div>
      {placed ? <button type="button" className="btn-secondary" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={() => void save({ reset: true })}>Reset to default</button> : null}
      {err ? <div role="alert" style={{ color: "#F87171", fontSize: "0.8rem" }}>{err}</div> : null}
    </div>
  );
}

export function FaceCard({ persona, ensureId, onChange, ui, tips, onTips }: Common & { tips: boolean[]; onTips: (t: boolean[]) => void }) {
  const { Chip, Row, muted, dash } = ui;
  const [busy, setBusy] = useState("");
  const [pct, setPct] = useState(0);
  const [err, setErr] = useState("");
  const [blocked, setBlocked] = useState<BlockedKind | null>(null);
  const videoIn = useRef<HTMLInputElement | null>(null);
  const photoIn = useRef<HTMLInputElement | null>(null);
  const video = persona?.media?.video;
  const photo = persona?.media?.photo;

  const send = async (kind: "video" | "photo", file: File | undefined) => {
    if (!file) return;
    setErr("");
    if (kind === "video" && !file.type.startsWith("video/")) { setErr("Use a video file (mp4, mov or webm)."); return; }
    if (kind === "photo" && !["image/jpeg", "image/png", "image/webp"].includes(file.type)) { setErr("Use a JPG, PNG or WebP photo."); return; }
    if (file.size > (kind === "video" ? 150 : 10) * 1024 * 1024) { setErr(`That file is too large. The limit is ${kind === "video" ? 150 : 10} MB.`); return; }
    setBusy(kind === "video" ? "Uploading the video…" : "Saving the photo…"); setPct(0);
    const id = await ensureId();
    if (!id) { setBusy(""); setErr("Give the persona a name first (step 1)."); return; }
    const secs = kind === "video" ? await lengthOf(file, "video") : 0;
    const r = await put(`${mediaUrl(id, kind)}${secs ? `&seconds=${Math.round(secs)}` : ""}`, file, file.type, setPct);
    setBusy("");
    if (!r.ok || !r.persona) { setErr(r.error ?? "Could not save the file."); return; }
    onChange(r.persona);
  };

  const remove = async (kind: "video" | "photo") => {
    if (!persona) return;
    setBusy("Removing…");
    const r = await del(mediaUrl(persona.id, kind));
    setBusy("");
    if (r.ok && r.persona) onChange(r.persona); else setErr(r.error ?? "Could not remove it.");
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ ...dash, display: "block", aspectRatio: "16 / 9", maxHeight: 320, width: "100%", padding: 0, overflow: "hidden", background: "#000" }}>
        {video && persona ? <video key={video.at} controls playsInline preload="metadata" onError={() => setBlocked("video")} src={mediaUrl(persona.id, "video", video.at)} style={{ display: "block", width: "100%", height: "100%", objectFit: "contain", background: "#000" }} aria-label="Face video preview" />
          : photo && persona ? <img key={photo.at} alt="Face photo preview" src={mediaUrl(persona.id, "photo", photo.at)} style={{ display: "block", width: "100%", height: "100%", objectFit: "contain", background: "#000" }} />
          : <span style={{ color: "var(--text-muted)", display: "grid", placeItems: "center", height: "100%" }}>Video or photo preview</span>}
      </div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        {(["One person only, no cuts", "Face clearly visible, no filters", "Neutral background"] as const).map((t, i) => (
          <label key={t} style={{ display: "flex", gap: 8, alignItems: "center", minHeight: 28, fontSize: "0.88rem" }}><input type="checkbox" checked={tips[i]} onChange={(e) => onTips(tips.map((x, j) => (j === i ? e.target.checked : x)))} />{t}</label>
        ))}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="btn-secondary" style={{ flex: 1 }} disabled={Boolean(busy)} onClick={() => videoIn.current?.click()}>{video ? "Replace video" : "Upload video"}</button>
        <button type="button" className="btn-secondary" style={{ flex: 1 }} disabled={Boolean(busy)} onClick={() => photoIn.current?.click()}>{photo ? "Replace photo" : "Use photo"}</button>
        <input ref={videoIn} type="file" accept="video/*" hidden onChange={(e) => { void send("video", e.target.files?.[0]); e.target.value = ""; }} />
        <input ref={photoIn} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { void send("photo", e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      {persona && photo ? <MouthPlacer persona={persona} onChange={onChange} ui={ui} /> : null}
      {persona && photo ? <EyesPlacer persona={persona} onChange={onChange} ui={ui} /> : null}
      {persona && video ? <div style={ui.muted}>This video is what people see while the AI speaks, so its head, hand and body movement is what they get. Record yourself talking naturally, with a few gestures, facing the camera. The lips are re-drawn to the AI&apos;s voice, so keep your hands away from your mouth.</div> : null}
      {persona && video ? <MouthPlacer persona={persona} onChange={onChange} ui={ui} inVideo /> : null}
      {persona && photo ? <CharacterSheet persona={persona} onChange={onChange} ui={ui} /> : null}
      {persona && photo ? <AvatarPostures persona={persona} onChange={onChange} ui={ui} /> : null}
      {busy ? <div style={muted}>{busy}{pct > 0 && pct < 100 ? ` ${pct}%` : ""}</div> : null}
      {err ? <div role="alert" style={{ color: "#F87171", fontSize: "0.8rem" }}>{err}</div> : null}
      {blocked ? <BlockedAlert kind={blocked} onClose={() => setBlocked(null)} /> : null}
      <Row>
        {video ? <Chip tone="good">Video saved{video.seconds ? ` · ${mmss(video.seconds)}` : ""}</Chip> : null}
        {photo ? <Chip tone="good">Photo saved</Chip> : null}
        {!video && !photo ? <Chip>Nothing uploaded yet</Chip> : null}
        {photo ? <Chip tone="good" title="In Zoom, Meet and Teams the bot's camera shows this photo with a moving jaw while the AI speaks (choose it when scheduling the meeting). It is an animated face, not exact lip-sync.">Animated face: ready</Chip> : <Chip tone="warn" title="The animated face in Zoom, Meet and Teams uses the photo. A video alone is not used for it.">Animated face: needs a photo</Chip>}
      </Row>
      {video || photo ? <Row>{video ? <button type="button" className="btn-secondary" disabled={Boolean(busy)} onClick={() => void remove("video")}>Remove video</button> : null}{photo ? <button type="button" className="btn-secondary" disabled={Boolean(busy)} onClick={() => void remove("photo")}>Remove photo</button> : null}</Row> : null}
    </div>
  );
}
