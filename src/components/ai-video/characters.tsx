"use client";

// AI Video Creation > Characters: a reusable Character ID. Add one photo, make a character sheet (4 head shots and 3 full-body shots), then use the character for
// talking-head pictures, new angles and short clips. The server checks everything again; this screen only asks and then looks at each running job every few seconds.

import { useCallback, useEffect, useMemo, useState } from "react";
import { ImageUpload } from "./image-upload";
import { KIE_VOICES, MAX_VOICE_LINE } from "@/lib/ai-images/kie-models";
import { ANGLE_PRESETS, GESTURES, LONG_CLIP_SECONDS, MAX_SCRIPT_CLIPS, SCENE_PRESETS, maxWords, splitScript, wordCount } from "@/lib/ai-video/characters/prompts";

interface Char { id: string; name: string; gender?: "male" | "female" | "other"; photoUpload: string; extraPhotos?: string[]; sheetUpload?: string; status: "draft" | "making" | "ready" | "failed"; hairNote?: string; error?: string }
interface Job { id: string; kind: "image" | "video"; prompt: string; aspect: string; seconds?: number; status: "running" | "done" | "failed"; url?: string; error?: string; credits: number; characterId?: string; step?: "sheet" | "scene" | "angle" | "clip" | "voiced"; createdAt: number }
interface Data { configured: boolean; credits: number | null; prices: { sheet: number; image: number; clip: number; voiced: number }; max: number; characters: Char[] }
const POLL_MS = 4000;
const card: React.CSSProperties = { background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 16, padding: "1rem 1.1rem" };
const muted: React.CSSProperties = { color: "var(--text-muted)", fontSize: "0.82rem", lineHeight: 1.5 };
const field: React.CSSProperties = { width: "100%", background: "var(--bg-hover, rgba(127,127,127,.12))", color: "inherit", border: "1px solid var(--border)", borderRadius: 10, padding: "0.55rem 0.7rem", font: "inherit" };
const STEP_LABEL: Record<string, string> = { sheet: "Character sheet", scene: "Scene picture", angle: "New angle", clip: "Talking clip", voiced: "Voiced clip" };

async function api<T>(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: T & { error?: string } }> {
  const res = await fetch(url, { cache: "no-store", ...init });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  return { ok: res.ok, status: res.status, data };
}
const post = (url: string, body: object) => api<{ job?: Job }>(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export function CharacterPanel({ preview, onOpenLong }: { preview?: { data: Data; jobs: Job[] }; onOpenLong?: () => void }) {
  const [data, setData] = useState<Data | null>(preview?.data ?? null);
  const [jobs, setJobs] = useState<Job[]>(preview?.jobs ?? []);
  const [loadError, setLoadError] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const r = await api<Data>("/api/ai-video/characters").catch(() => null);
    if (!r || !r.ok) { setLoadError(r?.data.error ?? "Could not load your characters."); return; }
    setData(r.data);
  }, []);
  useEffect(() => {
    if (preview) return;
    void reload();
    void api<{ jobs: Job[] }>("/api/ai-video/quick").then((r) => { if (r.ok) setJobs(r.data.jobs.filter((j) => j.characterId)); }).catch(() => undefined);
  }, [preview, reload]);

  const running = jobs.filter((j) => j.status === "running").map((j) => j.id).join(",");
  useEffect(() => {
    if (preview || !running) return;
    const t = setInterval(async () => {
      let finished = false;
      for (const id of running.split(",")) {
        const r = await api<{ job?: Job }>(`/api/ai-video/quick/jobs/${encodeURIComponent(id)}`).catch(() => null);
        const job = r?.data.job;
        if (job) { setJobs((all) => all.map((j) => (j.id === job.id ? job : j))); if (job.status !== "running") finished = true; }
      }
      if (finished) void reload(); // a finished sheet makes the character ready
    }, POLL_MS);
    return () => clearInterval(t);
  }, [running, preview, reload]);

  const addJob = (job: Job) => { setJobs((all) => [job, ...all]); setData((d) => (d && d.credits !== null ? { ...d, credits: Math.max(0, d.credits - job.credits) } : d)); void reload(); };

  if (loadError) return <div style={card} role="alert"><p style={{ ...muted, margin: 0 }}>{loadError}</p></div>;
  if (!data) return <div style={card} aria-live="polite"><p style={{ ...muted, margin: 0 }}>Loading your characters…</p></div>;
  if (!data.configured) return <div style={card} role="status"><b>Characters need the image and video service</b><p style={{ ...muted, margin: "0.3rem 0 0" }}>Ask your admin to turn on AI image and video making.</p></div>;
  const open = data.characters.find((c) => c.id === openId);
  if (open) return <Detail ch={open} data={data} jobs={jobs.filter((j) => j.characterId === open.id)} onBack={() => setOpenId(null)} onJob={addJob} onChanged={reload} preview={!!preview} onOpenLong={onOpenLong} />;
  return <List data={data} jobs={jobs} onOpen={setOpenId} onChanged={reload} preview={!!preview} />;
}

function List({ data, jobs, onOpen, onChanged, preview }: { data: Data; jobs: Job[]; onOpen: (id: string) => void; onChanged: () => Promise<void>; preview: boolean }) {
  const [creating, setCreating] = useState(data.characters.length === 0);
  const [name, setName] = useState("");
  const [gender, setGender] = useState("");
  const [hair, setHair] = useState("");
  const [consent, setConsent] = useState(false);
  const [photos, setPhotos] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function add() {
    if (!photos.length || busy || preview) return;
    setBusy(true); setError("");
    const form = new FormData();
    for (const f of photos) form.append("file", f);
    form.set("name", name); form.set("gender", gender); form.set("hairNote", hair); form.set("consent", consent ? "1" : "0");
    const r = await api<{ character?: Char }>("/api/ai-video/characters", { method: "POST", body: form }).catch(() => null);
    setBusy(false);
    if (!r || !r.ok || !r.data.character) { setError(r?.data.error ?? "Could not add the character. Try again."); return; }
    setName(""); setGender(""); setHair(""); setConsent(false); setPhotos([]); setCreating(false);
    await onChanged();
    onOpen(r.data.character.id);
  }
  return (
    <div style={{ display: "grid", gap: "0.9rem" }}>
      <div style={{ ...card, display: "grid", gap: 10 }}>
        <div style={{ display: "flex", gap: 8, justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}>
          <div><b>Your characters</b><div style={muted}>A character keeps the same person in every picture and clip. Add one photo, make the character sheet, then use it in your scenes.</div></div>
          {data.characters.length ? <button type="button" className="btn-primary" onClick={() => setCreating((v) => !v)}>{creating ? "Close" : "New character"}</button> : null}
        </div>
        {creating ? (
          <div style={{ display: "grid", gap: 8 }}>
            <div style={{ display: "grid", gap: "0.7rem", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
              <label style={{ display: "grid", gap: 4 }}><span style={muted}>Name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} style={field} placeholder="Maya, host of the weekly tips" /></label>
              <label style={{ display: "grid", gap: 4 }}><span style={muted}>The person is</span>
                <select value={gender} onChange={(e) => setGender(e.target.value)} style={field}><option value="">Not said</option><option value="female">A woman</option><option value="male">A man</option><option value="other">Another</option></select></label>
              <label style={{ display: "grid", gap: 4 }}><span style={muted}>Hair (optional)</span><input value={hair} onChange={(e) => setHair(e.target.value)} maxLength={120} style={field} placeholder="short fade, black" /></label>
            </div>
            <label style={{ display: "grid", gap: 4 }}>
              <span style={muted}>Photos of the person. The first is the main one; add up to 3 more (a side view, another expression) to keep the likeness closer. Use the same hairstyle in every photo; a different hairstyle changes the result.</span>
              <ImageUpload files={photos} onChange={setPhotos} max={4} label="Drop photos of the person here, or upload them." disabled={busy} />
            </label>
            <label style={{ display: "flex", gap: 8, alignItems: "flex-start", ...muted }}>
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ marginTop: 3 }} />
              <span>I have the right to use this person&apos;s photo. It stays private to your workspace.</span>
            </label>
            {error ? <p role="alert" style={{ ...muted, margin: 0, color: "var(--danger, #f87171)" }}>{error}</p> : null}
            <div><button type="button" className="btn-primary" disabled={busy || !photos.length || name.trim().length < 2 || !consent} onClick={() => void add()}>{busy ? "Adding…" : "Add character"}</button></div>
          </div>
        ) : null}
      </div>
      {data.characters.length ? (
        <div style={{ display: "grid", gap: "0.8rem", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))" }}>
          {data.characters.map((c) => (
            <button key={c.id} type="button" onClick={() => onOpen(c.id)} style={{ ...card, padding: "0.6rem", display: "grid", gap: 6, textAlign: "left", cursor: "pointer", color: "inherit" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img alt={c.name} src={c.sheetUpload ?? c.photoUpload} style={{ width: "100%", aspectRatio: "16 / 10", objectFit: "cover", borderRadius: 10 }} />
              <b>{c.name}</b>
              <span style={muted}>{c.status === "ready" ? `Ready · ${jobs.filter((j) => j.characterId === c.id && j.status === "done").length} made` : c.status === "making" ? "Making the sheet…" : c.status === "failed" ? "The sheet failed. Open to try again." : "Needs a character sheet"}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Detail({ ch, data, jobs, onBack, onJob, onChanged, preview, onOpenLong }: { ch: Char; data: Data; jobs: Job[]; onBack: () => void; onJob: (j: Job) => void; onChanged: () => Promise<void>; preview: boolean; onOpenLong?: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const pictures = useMemo(() => jobs.filter((j) => j.kind === "image" && j.status === "done" && j.url && j.step !== "sheet"), [jobs]);
  const [preset, setPreset] = useState(SCENE_PRESETS[0].key);
  const [idea, setIdea] = useState("");
  const [scene, setScene] = useState("");
  const [note, setNote] = useState("");
  const [angle, setAngle] = useState(ANGLE_PRESETS[0].key);
  const [angleExtra, setAngleExtra] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [line, setLine] = useState("");
  const [gestures, setGestures] = useState<string[]>([]);
  const [seconds, setSeconds] = useState(6);
  const [sound, setSound] = useState(true);
  const [voice, setVoice] = useState("");
  const [script, setScript] = useState("");
  const [clipSeconds, setClipSeconds] = useState<number>(8);
  const lines = useMemo(() => splitScript(script, clipSeconds), [script, clipSeconds]);
  const ready = ch.status === "ready" && !!ch.sheetUpload;
  const startId = pictures.some((p) => p.id === start) ? start : pictures[0]?.id ?? "";
  const words = wordCount(line), cap = maxWords(seconds);

  async function run(label: string, body: object) {
    if (busy || preview) return;
    setBusy(label); setError("");
    const r = await post("/api/ai-video/quick/jobs", { characterId: ch.id, ...body }).catch(() => null);
    setBusy("");
    if (!r || !r.ok || !r.data.job) { setError(r?.data.error ?? "Could not start. Try again."); return; }
    onJob(r.data.job);
  }
  async function draft() {
    setBusy("draft"); setError(""); setNote("");
    const r = await api<{ prompt?: string; note?: string }>("/api/ai-video/characters/prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ characterId: ch.id, idea, preset }) }).catch(() => null);
    setBusy("");
    if (!r || !r.ok || !r.data.prompt) { setError(r?.data.error ?? "Could not draft a prompt. Try again."); return; }
    setScene(r.data.prompt); setNote(r.data.note ?? "");
  }
  async function makeLong() {
    if (busy || preview) return;
    setBusy("long"); setError("");
    const r = await api<{ project?: { id: string } }>("/api/ai-video/quick/long", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "character", characterId: ch.id, script, seconds: clipSeconds }) }).catch(() => null);
    setBusy("");
    if (!r || !r.ok) { setError(r?.data.error ?? "Could not start. Try again."); return; }
    setScript(""); onOpenLong?.();
  }
  async function remove() {
    if (busy || preview || !window.confirm(`Delete ${ch.name}? Their photo and sheet are deleted too.`)) return;
    setBusy("delete"); setError("");
    const r = await api<object>(`/api/ai-video/characters/${encodeURIComponent(ch.id)}`, { method: "DELETE" }).catch(() => null);
    setBusy("");
    if (!r?.ok) { setError(r?.data.error ?? "Could not delete."); return; }
    await onChanged(); onBack();
  }
  const sheetRunning = ch.status === "making";
  const lbl = (s: string) => <span style={muted}>{s}</span>;

  return (
    <div style={{ display: "grid", gap: "0.9rem" }}>
      <div style={{ ...card, display: "grid", gap: 10 }}>
        <div style={{ display: "flex", gap: 8, justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}><button type="button" className="btn-secondary" onClick={onBack}>All characters</button><b>{ch.name}</b></div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {data.credits !== null ? <span style={muted}>{data.credits} Build Credits left</span> : null}
            <button type="button" className="btn-secondary" disabled={!!busy} onClick={() => void remove()}>Delete</button>
          </div>
        </div>
        <div style={{ display: "grid", gap: "0.8rem", gridTemplateColumns: "minmax(0, 120px) minmax(0, 1fr)", alignItems: "start" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt={`${ch.name}, the photo`} src={ch.photoUpload} style={{ width: "100%", borderRadius: 10, aspectRatio: "3 / 4", objectFit: "cover" }} />
          <div style={{ display: "grid", gap: 8 }}>
            <b>Character sheet</b>
            {ch.sheetUpload ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img alt={`${ch.name}, the character sheet`} src={ch.sheetUpload} style={{ width: "100%", maxHeight: 360, objectFit: "contain", borderRadius: 10, background: "#fff" }} />
            ) : <span style={muted}>{sheetRunning ? "Making the sheet. This takes a minute or two." : "Four head shots (front, left, right, back) and three full-body shots (front, side, back) on white. Every scene is made from it."}</span>}
            {ch.error && !sheetRunning ? <span role="alert" style={{ ...muted, color: "var(--danger, #f87171)" }}>{ch.error}</span> : null}
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <button type="button" className="btn-primary" disabled={!!busy || sheetRunning} onClick={() => void run("sheet", { step: "sheet" })}>{sheetRunning ? "Making the sheet…" : ch.sheetUpload ? "Make a new sheet" : "Create character sheet"}</button>
              {data.credits !== null ? <span style={muted}>Costs {data.prices.sheet} Build Credits. Returned if it fails.</span> : null}
              {ch.sheetUpload ? <a className="btn-secondary" href={ch.sheetUpload} download style={{ textDecoration: "none" }}>Download</a> : null}
            </div>
          </div>
        </div>
        <p style={{ ...muted, margin: 0 }}>The character is kept the same by using the photo and the sheet as references. It is very close, but it is not a trained identity, so a face can drift a little in long videos.</p>
      </div>

      {error ? <p role="alert" style={{ ...muted, margin: 0, color: "var(--danger, #f87171)" }}>{error}</p> : null}

      {ready ? (
        <>
          <div style={{ ...card, display: "grid", gap: 8 }}>
            <b>1. Talking-head picture</b>
            <div style={{ display: "grid", gap: "0.7rem", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
              <label style={{ display: "grid", gap: 4 }}>{lbl("Starting point")}<select value={preset} onChange={(e) => setPreset(e.target.value)} style={field}>{SCENE_PRESETS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select></label>
              <label style={{ display: "grid", gap: 4 }}>{lbl("Your idea, in a line")}<input value={idea} onChange={(e) => setIdea(e.target.value)} maxLength={400} style={field} placeholder="explaining our new menu, warm and relaxed" /></label>
            </div>
            <textarea value={scene} onChange={(e) => setScene(e.target.value)} rows={4} maxLength={2000} style={{ ...field, resize: "vertical" }} placeholder="The scene prompt appears here. Press “Draft prompt with AI”, or write your own." aria-label="Scene prompt" />
            {note ? <p style={{ ...muted, margin: 0 }}>{note}</p> : null}
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <button type="button" className="btn-secondary" disabled={!!busy} onClick={() => void draft()}>{busy === "draft" ? "Drafting…" : "Draft prompt with AI"}</button>
              <button type="button" className="btn-primary" disabled={!!busy || scene.trim().length < 3} onClick={() => void run("scene", { step: "scene", prompt: scene, aspect: "9:16" })}>{busy === "scene" ? "Starting…" : "Make the picture (9:16)"}</button>
              {data.credits !== null ? <span style={muted}>Costs {data.prices.image} Build Credits.</span> : null}
            </div>
          </div>

          <div style={{ ...card, display: "grid", gap: 8 }}>
            <b>2. New angle</b>
            {pictures.length ? (
              <>
                <div style={{ display: "grid", gap: "0.7rem", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
                  <label style={{ display: "grid", gap: 4 }}>{lbl("Picture")}<select value={startId} onChange={(e) => setStart(e.target.value)} style={field}>{pictures.map((p, i) => <option key={p.id} value={p.id}>{STEP_LABEL[p.step ?? "scene"]} {pictures.length - i}</option>)}</select></label>
                  <label style={{ display: "grid", gap: 4 }}>{lbl("Angle")}<select value={angle} onChange={(e) => setAngle(e.target.value)} style={field}>{ANGLE_PRESETS.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</select></label>
                </div>
                <input value={angleExtra} onChange={(e) => setAngleExtra(e.target.value)} maxLength={400} style={field} placeholder="Anything else to keep or change (optional)" aria-label="Anything else" />
                <div><button type="button" className="btn-secondary" disabled={!!busy} onClick={() => void run("angle", { step: "angle", sourceJobId: startId, angle, prompt: angleExtra })}>{busy === "angle" ? "Starting…" : "Make the new angle"}</button></div>
              </>
            ) : <span style={muted}>Make a picture first. Then you can change its angle here.</span>}
          </div>

          <div style={{ ...card, display: "grid", gap: 8 }}>
            <b>3. Talking clip</b>
            {pictures.length ? (
              <>
                <div style={{ display: "grid", gap: "0.7rem", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
                  <label style={{ display: "grid", gap: 4 }}>{lbl("First frame")}<select value={startId} onChange={(e) => setStart(e.target.value)} style={field}>{pictures.map((p, i) => <option key={p.id} value={p.id}>{STEP_LABEL[p.step ?? "scene"]} {pictures.length - i}</option>)}</select></label>
                  <label style={{ display: "grid", gap: 4 }}>{lbl("Voice")}<select value={voice} onChange={(e) => setVoice(e.target.value)} style={field}><option value="">Automatic (made with the clip)</option>{KIE_VOICES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</select></label>
                  {voice ? null : <label style={{ display: "grid", gap: 4 }}>{lbl("Last frame (optional)")}<select value={end} onChange={(e) => setEnd(e.target.value)} style={field}><option value="">None</option>{pictures.filter((p) => p.id !== startId).map((p, i) => <option key={p.id} value={p.id}>{STEP_LABEL[p.step ?? "scene"]} {pictures.length - i}</option>)}</select></label>}
                  {voice ? null : <label style={{ display: "grid", gap: 4 }}>{lbl("Length")}<select value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} style={field}>{Array.from({ length: 13 }, (_, i) => i + 3).map((s) => <option key={s} value={s}>{s} seconds</option>)}</select></label>}
                </div>
                {voice ? <span style={muted}>The line is spoken in the {KIE_VOICES.find((v) => v.id === voice)?.label} voice and the picture is lip-synced to it. The clip is as long as the line. Voices are the preset ones; a cloned voice is not available.</span>
                  : <label style={{ display: "flex", gap: 8, alignItems: "center", ...muted }}><input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} /> Speak the line (sound on)</label>}
                <textarea value={line} onChange={(e) => setLine(e.target.value)} rows={3} maxLength={voice ? MAX_VOICE_LINE : 600} style={{ ...field, resize: "vertical" }} aria-label="What the character says"
                  placeholder={sound ? "What the character says, in your own words" : "Describe the movement, for example: turns to the window and smiles"} />
                {sound && !voice ? <span style={{ ...muted, color: words > cap ? "var(--danger, #f87171)" : undefined }}>{words} of about {cap} words for {seconds} seconds.</span> : null}
                {sound && !voice ? (
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    {GESTURES.map((g) => <label key={g} style={{ display: "flex", gap: 4, alignItems: "center", ...muted }}><input type="checkbox" checked={gestures.includes(g)} onChange={(e) => setGestures(e.target.checked ? [...gestures, g] : gestures.filter((x) => x !== g))} />{g}</label>)}
                  </div>
                ) : null}
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <button type="button" className="btn-primary" disabled={!!busy || line.trim().length < 3 || (!voice && sound && words > cap)}
                    onClick={() => void run("clip", voice ? { step: "voiced", sourceJobId: startId, line, voice } : { step: "clip", sourceJobId: startId, ...(end ? { endJobId: end } : {}), seconds, sound, ...(sound ? { line, gestures } : { prompt: line }) })}>{busy === "clip" ? "Starting…" : "Make the clip"}</button>
                  {data.credits !== null ? <span style={muted}>Costs {voice ? data.prices.voiced : data.prices.clip} Build Credits. A clip takes a few minutes.</span> : null}
                </div>
              </>
            ) : <span style={muted}>Make a picture first. Then you can animate it here.</span>}
          </div>

          <div style={{ ...card, display: "grid", gap: 8 }}>
            <b>4. Long video with {ch.name}</b>
            <span style={muted}>Paste a script. It is split into lines, one per clip, and {ch.name} says each line. One picture of the character is made and every clip starts from it, so the person stays the same all the way through. The clips are joined into one 9:16 video.</span>
            <textarea value={script} onChange={(e) => setScript(e.target.value)} rows={6} maxLength={12000} style={{ ...field, resize: "vertical" }} aria-label="Script" placeholder="Hello and welcome. Today I will show you how our new menu works. First, ..." />
            <label style={{ display: "grid", gap: 4, maxWidth: 240 }}>{lbl("Length of each clip")}<select value={clipSeconds} onChange={(e) => setClipSeconds(Number(e.target.value))} style={field}>{LONG_CLIP_SECONDS.map((s) => <option key={s} value={s}>{s} seconds (up to {maxWords(s)} words)</option>)}</select></label>
            {lines.length ? <span style={{ ...muted, color: lines.length > MAX_SCRIPT_CLIPS ? "var(--danger, #f87171)" : undefined }}>{lines.length} clip{lines.length === 1 ? "" : "s"}, about {lines.length * clipSeconds} seconds{data.credits !== null ? `, ${data.prices.image + lines.length * data.prices.clip} Build Credits (one picture and ${lines.length} clip${lines.length === 1 ? "" : "s"})` : ""}.</span> : null}
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <button type="button" className="btn-primary" disabled={!!busy || !lines.length || lines.length > MAX_SCRIPT_CLIPS || script.trim().length < 8} onClick={() => void makeLong()}>{busy === "long" ? "Starting…" : "Make the long video"}</button>
              <span style={muted}>It is made in the background and appears in the Long video tab.</span>
            </div>
          </div>
        </>
      ) : <p style={{ ...muted, margin: 0 }}>Make the character sheet to start making pictures and clips.</p>}

      {jobs.filter((j) => j.step !== "sheet").length ? (
        <div style={{ display: "grid", gap: "0.8rem", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" }}>
          {jobs.filter((j) => j.step !== "sheet").map((j) => (
            <div key={j.id} style={{ ...card, padding: "0.7rem", display: "grid", gap: 8, alignContent: "start" }}>
              <div style={{ aspectRatio: j.aspect.replace(":", " / "), maxHeight: 320, background: "var(--bg-hover, rgba(127,127,127,.12))", borderRadius: 10, overflow: "hidden", display: "grid", placeItems: "center" }}>
                {j.status === "done" && j.url ? (j.kind === "image"
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={j.url} alt={j.prompt} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
                  : <video src={j.url} controls playsInline style={{ width: "100%", height: "100%", objectFit: "contain" }} />)
                  : j.status === "failed" ? <span role="alert" style={{ ...muted, padding: 12, textAlign: "center" }}>{j.error ?? "It could not be made."}</span>
                  : <span style={muted} aria-live="polite">{j.kind === "video" ? "Making your clip…" : "Making your picture…"}</span>}
              </div>
              <span style={muted}>{STEP_LABEL[j.step ?? "scene"]}</span>
              {j.status === "done" && j.url ? <a className="btn-secondary" href={j.url} download style={{ textDecoration: "none", justifySelf: "start" }}>Download</a> : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
