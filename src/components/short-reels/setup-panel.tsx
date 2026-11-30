"use client";

// Short Video Reels > the left column: the video, the goal and audience, the reel length and count, the platforms, the transcript, and the Run button with its cost estimate.

import { useEffect, useRef, useState } from "react";
import { CAPTION_STYLES, captionStyleOf, COUNTS, FORMAT_KEYS, formatOf, LENGTHS, OUTPUT_FORMATS, PLATFORM_KEYS, PLATFORM_LABEL, type OutputFormat, type ReelPlatform } from "@/lib/short-reels/shared";
import { CaptionSample } from "./caption-sample";
import { api, uploadVideo, type MediaItemPublic, type PublicProject, type YoutubePreviewPublic } from "./api";
import { card, choice, err, field, fmtBytes, fmtDuration, lab, muted, SOURCE_LABEL } from "./ui";
import { needsYoutubeAccess, YoutubeAccessBox } from "./youtube-access";

export interface SetupProps {
  project: PublicProject | null;
  stt: boolean;
  credits: number | null;
  running: boolean;
  onProject: (p: PublicProject) => void;
  onRun: (projectId: string) => void;
  onNew: () => void;
  /** The video in Media this project will be made from. */
  media: MediaItemPublic | null;
  /** A video arrived in Media (uploaded or downloaded): the studio reloads the library and selects it. */
  onMedia: (mediaId: string) => void;
  onClearMedia: () => void;
}

export function SetupPanel({ project, stt, credits, running, onProject, onRun, onNew, media, onMedia, onClearMedia }: SetupProps) {
  const [file, setFile] = useState<File | null>(null);
  const [link, setLink] = useState("");
  const [rights, setRights] = useState(false);
  /** What is in progress: a file going up from this browser, or the server downloading from a link. */
  const [kind, setKind] = useState<"file" | "link">("file");
  /** What the server says it is doing, and how much of the video has arrived. */
  const [phase, setPhase] = useState("");
  const [received, setReceived] = useState(0);
  const [total, setTotal] = useState(0);
  const linkId = useRef("");
  const stopLink = useRef(false);
  /** A YouTube address: it needs the ownership box ticked before the server will fetch it. */
  const isYoutube = /(^|[/.@])(youtube\.com|youtu\.be|youtube-nocookie\.com)([/:?#]|$)/i.test(link.trim());
  /** What the pasted YouTube link holds (picture, title, length, the qualities and their sizes), read as soon as it is pasted. */
  const [preview, setPreview] = useState<YoutubePreviewPublic | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState("");
  /** Bumped when YouTube cookies were just added: the link is read again. */
  const [retry, setRetry] = useState(0);
  /** The video's own YouTube captions, taken as the transcript without downloading the video. */
  const [captionBusy, setCaptionBusy] = useState(false);
  const [captionNote, setCaptionNote] = useState("");
  const [captionError, setCaptionError] = useState("");
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  /** "Process video" with a link pasted and no video chosen yet: the link is downloaded into Media first, and the project is made and run as soon as the video is there. */
  const [autoStart, setAutoStart] = useState(false);
  const [goal, setGoal] = useState("Find the most engaging, high-retention moments");
  /** The look of the reels: Auto (about 45 s) or a length, the shape, the caption style, and what the person adds for the agent. */
  const [lengthChoice, setLengthChoice] = useState<"auto" | `${(typeof LENGTHS)[number]}`>("auto");
  const [format, setFormat] = useState<OutputFormat>("9:16");
  const [captionStyle, setCaptionStyle] = useState("classic");
  const [instructions, setInstructions] = useState("");
  const [audience, setAudience] = useState("General audience");
  const [count, setCount] = useState<(typeof COUNTS)[number]>(4);
  const [platforms, setPlatforms] = useState<ReelPlatform[]>(["ig", "yt"]);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ estimate: number; credits: number | null } | null>(null);
  const [needsTranscript, setNeedsTranscript] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const locked = !!project;
  /** "Auto" is about 45 seconds: the length the agent aims for when none is chosen. */
  const length = (lengthChoice === "auto" ? 45 : Number(lengthChoice)) as (typeof LENGTHS)[number];
  const SURPRISES = ["Pick the moments where I share a surprising number or result.", "Choose the funniest and most quotable moments, and start each reel with a strong hook.", "Focus on practical tips a beginner can use today. Skip the intro and the sponsor reads.", "Keep the reels fast and punchy: cut pauses, and end each one on a clear takeaway."];

  /** A file from this computer: it goes up in chunks, then into Media, where it is selected. */
  const pick = async (f: File | null) => {
    setError(""); setNote(""); setFile(f); setProgress(0); setKind("file");
    if (!f) return;
    setUploading(true);
    abort.current = new AbortController();
    const r = await uploadVideo(f, setProgress, abort.current.signal);
    setUploading(false); setFile(null);
    if (!r.ok) { setError(r.error); return; }
    setNote("Saved to Media.");
    onMedia(r.mediaId);
  };

  // The link is looked at (nothing is downloaded) a moment after it stops changing: the video shows up with its qualities, ready to download.
  useEffect(() => {
    setPreview(null); setPreviewError(""); setCaptionError("");
    const url = link.trim();
    if (!isYoutube || !/^https?:\/\/\S+$/i.test(url)) { setPreviewing(false); return; }
    let live = true;
    setPreviewing(true);
    const t = setTimeout(async () => {
      const r = await api.inspectLink(url);
      if (!live) return;
      setPreviewing(false);
      if (r.ok) setPreview(r.data.preview); else setPreviewError(r.error);
    }, 600);
    return () => { live = false; clearTimeout(t); };
  }, [link, isYoutube, retry]);

  /** The YouTube captions of the pasted video go into the Transcript box (SRT): the agent then uses them instead of transcribing, and the video can come from anywhere (an upload, or a download later). */
  const getCaptions = async () => {
    setCaptionError(""); setCaptionNote(""); setCaptionBusy(true);
    const r = await api.captions(link.trim());
    setCaptionBusy(false);
    if (!r.ok) { setCaptionError(r.error); return r.error; }
    const c = r.data.captions;
    setText(c.srt);
    setCaptionNote(`Transcript taken from the video's YouTube captions: ${c.track.name}${c.track.generated ? " (automatic)" : ""}${c.track.translated ? ", translated to English by YouTube" : ""} · ${c.lines} lines. It is in the Transcript box below and is used when the agent runs, so the video is not transcribed again. You still need the video itself: download it, or upload the file.`);
    return "";
  };

  /** A link: the server downloads it into Media, and this follows the download (how much has arrived, and what it is doing) until it is saved, or says why not. */
  const fetchLink = async (height?: number) => {
    setError(""); setNote(""); setFile(null); setProgress(0); setReceived(0); setTotal(0); setPhase(""); setKind("link"); setUploading(true); stopLink.current = false;
    const s = await api.linkVideo(link.trim(), isYoutube && rights, height);
    if (!s.ok) { setUploading(false); setAutoStart(false); setError(s.error); return; }
    linkId.current = s.data.uploadId;
    for (;;) {
      await new Promise((r) => setTimeout(r, 1000));
      if (stopLink.current) break;
      const st = await api.uploadStatus(s.data.uploadId);
      if (!st.ok) { setError(st.error); setAutoStart(false); break; }
      if (st.data.state === "downloading") { setPhase(st.data.phase); setReceived(st.data.received); setTotal(st.data.total); setProgress(st.data.total ? Math.min(1, st.data.received / st.data.total) : 0); continue; }
      if (st.data.state === "failed") { setError(st.data.error || "The download failed."); setAutoStart(false); break; }
      setNote(`Saved to Media: ${st.data.name}`); setLink(""); setRights(false); setPreview(null);
      onMedia(st.data.mediaId);
      break;
    }
    setUploading(false);
  };

  /** Stops a download from a link (the server stops yt-dlp or the transfer and removes what it had). */
  const cancelLink = async () => {
    stopLink.current = true; setAutoStart(false);
    const id = linkId.current;
    linkId.current = "";
    setUploading(false); setProgress(0); setReceived(0); setTotal(0);
    if (id) await api.cancelUpload(id);
    setNote("Download cancelled.");
  };

  /** Makes the project from the form if there is none, then asks for the cost. */
  const start = async () => {
    setError(""); setNote("");
    if (!project && !media) {
      // A download is running: Process video carries on by itself when the video is saved to Media.
      if (uploading) { setAutoStart(true); setNote("The video is still downloading — your reels will be made automatically as soon as it is saved to Media."); return; }
      if (link.trim()) {
        if (isYoutube && !rights) { setError("Tick the box to confirm you own this video or have permission to use it, then press Process video again."); return; }
        setAutoStart(true);
        await fetchLink();
        return;
      }
      setError("Add a video first: upload one, paste a link, or choose one from Media.");
      return;
    }
    if (!project) {
      if (goal.trim().length < 5) { setError("Say what the reels should achieve (the AI Agent Goal), in a sentence."); return; }
      if (audience.trim().length < 3) { setError("Say who the reels are for (the Target Audience)."); return; }
      if (!platforms.length) { setError("Choose at least one platform."); return; }
    }
    setBusy(true);
    let id = project?.id ?? "";
    if (!id) {
      if (!media) { setBusy(false); setError("Choose a video: upload one, paste a link, or pick one from Media."); return; }
      const made = await api.createProject({ mediaId: media.id, goal, audience, lengthSec: length, count, platforms, format, captionStyle, instructions });
      if (!made.ok) { setBusy(false); setError(made.error); return; }
      id = made.data.project.id;
      onProject(made.data.project);
    }
    if (text.trim()) {
      const t = await api.importTranscript(id, text);
      if (!t.ok) { setBusy(false); setError(t.error); return; }
      setNote(`Transcript read: ${t.data.words} words.${t.data.quality.problems.length ? ` ${t.data.quality.problems.join(" ")}` : ""}`);
      setText("");
    }
    const e = await api.estimate(id);
    setBusy(false);
    if (!e.ok) { setError(e.error); return; }
    setNeedsTranscript(e.data.needsTranscript);
    if (e.data.needsTranscript) { setError("This server has no speech-to-text service set up. Paste or upload a transcript of the video (SRT, VTT, or lines that start with a time) below, then run again."); return; }
    setConfirm({ estimate: e.data.estimate, credits: e.data.credits });
  };

  const run = async () => {
    if (!project) return;
    setBusy(true);
    const r = await api.run(project.id);
    setBusy(false);
    setConfirm(null);
    if (!r.ok) { setError(r.error); return; }
    onRun(project.id);
  };

  /** "Create transcript": the server writes out the words of the chosen video (Whisper or your speech-to-text service); this follows it and puts the result in the Transcript box. */
  const [making, setMaking] = useState(false);
  const [madePct, setMadePct] = useState(0);
  const [best, setBest] = useState(false);
  const mediaIdForTranscript = locked ? project!.mediaId : media?.id ?? "";
  /** With a YouTube link pasted and no video chosen yet, Create transcript reads the video's captions (the fast way: no download needed). */
  const fromLink = !mediaIdForTranscript && isYoutube && !!link.trim();
  const createTranscript = async () => {
    if (fromLink) { setError(""); setNote(""); const e = await getCaptions(); if (e) setError(e); else setNote("Transcript created from the video's captions, with times. It is in the Transcript box below."); return; }
    if (!mediaIdForTranscript) return;
    setError(""); setNote(""); setMaking(true); setMadePct(0);
    const s = await api.createTranscript(mediaIdForTranscript, best);
    if (!s.ok) { setMaking(false); setError(s.error); return; }
    for (;;) {
      await new Promise((r) => setTimeout(r, 1500));
      const st = await api.transcriptJob(mediaIdForTranscript, s.data.jobId);
      if (!st.ok) { setError(st.error); break; }
      if (st.data.state === "running") { setMadePct(Math.round(st.data.fraction * 100)); continue; }
      if (st.data.state === "failed") { setError(st.data.error || "The transcript could not be made."); break; }
      setText(st.data.srt); setNote(`Transcript created: ${st.data.lines} lines${st.data.language && st.data.language !== "auto" ? ` (${st.data.language})` : ""}. It is in the Transcript box below: read it, change it if you like, and it is used when the agent runs.`);
      break;
    }
    setMaking(false);
  };
  const downloadTranscript = () => {
    try { const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" })); const a = document.createElement("a"); a.href = url; a.download = `${(locked ? project!.sourceName : media?.name ?? "transcript").replace(/\.[^.]+$/, "")}.srt`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000); } catch { /* the browser refused: the text is still in the box */ }
  };

  const readFile = async (f: File | null) => { if (f) setText((await f.text()).slice(0, 600_000)); };
  const ready = locked || (!!media && !uploading);
  // The video from the link has arrived in Media and is chosen: carry on with Process video.
  useEffect(() => {
    if (autoStart && media && !uploading && !project) { setAutoStart(false); void start(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- start is made again on every render; it is only called once, when the video arrives
  }, [autoStart, media?.id, uploading]);

  return (
    <section style={{ ...card, padding: "1.1rem 1.2rem", display: "grid", gap: 14, alignContent: "start" }} aria-label="Setup">
      {locked ? (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <h2 style={{ margin: 0, fontSize: "1.02rem" }}>{project!.name}</h2>
          <button type="button" className="btn-secondary" style={{ padding: "3px 12px", fontSize: "0.78rem" }} onClick={onNew} disabled={running}>New project</button>
        </div>
      ) : (
        <header style={{ textAlign: "center", display: "grid", gap: 4 }}>
          <style>{".sr-wide{display:grid;grid-template-columns:minmax(240px,340px) minmax(0,1fr);gap:1.4rem;align-items:start}.sr-pick{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:10px;max-height:236px;overflow-y:auto;padding:2px}@media (max-width:820px){.sr-wide{grid-template-columns:1fr}}"}</style>
          <h2 style={{ margin: 0, fontSize: "1.7rem" }}>AI Clipping</h2>
          <p style={{ ...muted, margin: 0 }}>Transform your long video into multiple highlight reels, in just one click.</p>
        </header>
      )}


      <div className={locked ? undefined : "sr-wide"} style={locked ? { display: "grid", gap: 14 } : undefined}>
      <div>
        <span style={lab}>Full video</span>
        {locked || media ? (
          <div style={{ display: "grid", gap: 8 }} data-testid="source-video">
            <div style={{ position: "relative", width: "100%", maxWidth: locked ? undefined : format === "16:9" ? 520 : 320, aspectRatio: locked ? undefined : format === "9:16" ? "9 / 16" : format === "16:9" ? "16 / 9" : "1 / 1", maxHeight: locked ? 240 : 560, borderRadius: 16, overflow: "hidden", background: "#000", justifySelf: locked ? undefined : "center" }}>
              <video key={locked ? project!.sourceUrl ?? "" : media!.url} src={(locked ? project!.sourceUrl : media!.url) ?? undefined} controls preload="metadata" playsInline aria-label="Source video preview" style={{ width: "100%", height: "100%", maxHeight: locked ? 240 : undefined, objectFit: locked ? "contain" : "cover", display: "block", background: "#000" }} />
              {!locked ? (
                <>
                  <button type="button" onClick={onClearMedia} aria-label="Remove the video" style={{ position: "absolute", top: 10, right: 10, width: 30, height: 30, borderRadius: 99, border: "none", background: "rgba(255,255,255,.92)", color: "#111", fontSize: "1rem", lineHeight: 1, cursor: "pointer" }}>×</button>
                  <span style={{ position: "absolute", right: 10, bottom: 46, background: "rgba(0,0,0,.65)", color: "#fff", fontSize: "0.7rem", fontWeight: 700, padding: "2px 7px", borderRadius: 6 }}>{fmtDuration(media!.durationSec)}</span>
                  <div style={{ position: "absolute", left: 10, right: 10, bottom: "18%", display: "grid", placeItems: "center", pointerEvents: "none" }} data-testid="caption-preview"><CaptionSample style={captionStyleOf(captionStyle)} scale={format === "16:9" ? 15 : 17} /></div>
                </>
              ) : null}
            </div>
            <div style={muted}>
              <b style={{ color: "var(--text-primary)" }}>{locked ? project!.sourceName : media!.name}</b> · {fmtDuration(locked ? project!.durationSec : media!.durationSec)} · {locked ? project!.width : media!.width}×{locked ? project!.height : media!.height}
              {!locked ? ` · ${fmtBytes(media!.sizeBytes)} · ${SOURCE_LABEL[media!.source]}` : ""}{(locked ? project!.hasAudio : media!.hasAudio) ? "" : " · no sound"}
            </div>
            {!locked ? <div><button type="button" className="btn-secondary" style={{ padding: "3px 12px", fontSize: "0.78rem" }} onClick={onClearMedia}>Choose another video</button></div> : null}
          </div>
        ) : (
          <>
            <input ref={fileInput} aria-label="Upload the full video" type="file" accept="video/mp4,video/quicktime,video/webm,video/x-matroska,.mp4,.mov,.m4v,.webm,.mkv" style={{ display: "none" }} onChange={(e) => void pick(e.target.files?.[0] ?? null)} />
            <button type="button" className="btn-secondary" style={{ width: "100%", padding: "14px 10px", borderStyle: "dashed" }} disabled={uploading} onClick={() => fileInput.current?.click()}>
              {file ? file.name : "Upload the full video (MP4, MOV, WebM)"}
            </button>
            {kind === "file" && uploading ? (
              <div style={{ marginTop: 6 }} role="status">
                <div style={{ height: 6, borderRadius: 99, background: "var(--bg-hover, rgba(127,127,127,.15))", overflow: "hidden" }} role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${progress * 100}%`, height: "100%", background: "var(--accent)" }} /></div>
                <div style={{ ...muted, fontSize: "0.74rem", marginTop: 3 }}>Uploading… {Math.round(progress * 100)}%</div>
              </div>
            ) : null}
            <label htmlFor="sr-link" style={{ ...lab, marginTop: 10 }}>Video link (YouTube, or a direct link to the file)</label>
            <div style={{ display: "flex", gap: 6 }}>
              <input id="sr-link" style={field} value={link} maxLength={2000} disabled={uploading} placeholder="https://youtu.be/…  or  https://example.com/talk.mp4" onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && link.trim() && !uploading && (!isYoutube || rights)) void fetchLink(); }} />
              {uploading && kind === "link" ? (
                <button type="button" className="btn-secondary" style={{ whiteSpace: "nowrap" }} onClick={() => void cancelLink()}>Cancel</button>
              ) : (
                <button type="button" className="btn-secondary" style={{ whiteSpace: "nowrap" }} disabled={uploading || !link.trim() || (isYoutube && !rights)} onClick={() => void fetchLink()}>Get video</button>
              )}
            </div>
            {isYoutube ? (
              <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: "0.78rem", marginTop: 6, lineHeight: 1.45 }}>
                <input type="checkbox" checked={rights} disabled={uploading} onChange={(e) => setRights(e.target.checked)} style={{ marginTop: 2 }} />
                <span>I own this video or have permission to use it. (YouTube does not let other tools download videos, so this is only for your own content.)</span>
              </label>
            ) : null}
            {isYoutube && !(uploading && kind === "link") ? (
              <div style={{ marginTop: 8 }} aria-live="polite">
                {previewing ? <p style={{ ...muted, margin: 0 }} role="status">Reading the video…</p> : null}
                {previewError ? <p role="alert" style={err}>{previewError}</p> : null}
                {previewError && needsYoutubeAccess(previewError) ? <YoutubeAccessBox onSaved={() => { setError(""); setRetry((n) => n + 1); }} /> : null}
                {/^https?:\/\/\S+$/i.test(link.trim()) ? (
                  <div style={{ display: "grid", gap: 4, marginTop: 8 }}>
                    {previewError ? <p style={{ ...muted, margin: 0, fontSize: "0.78rem" }}>The video&apos;s captions can usually still be read, and used as the transcript.</p> : null}
                    <div><button type="button" className="btn-secondary" data-testid="get-captions" disabled={captionBusy} onClick={() => void getCaptions()} style={{ padding: "5px 14px", fontSize: "0.8rem" }}>{captionBusy ? "Reading the captions…" : "Get transcript only (no download)"}</button></div>
                    {captionError ? <p role="alert" style={err}>{captionError}</p> : null}
                    {captionNote ? <p role="status" style={{ ...muted, margin: 0, fontSize: "0.78rem", color: "var(--text-primary)" }}>{captionNote}</p> : null}
                  </div>
                ) : null}
                {preview ? (
                  <div data-testid="youtube-preview" style={{ border: "1px solid var(--border)", borderRadius: 12, overflow: "hidden", display: "grid", gap: 0 }}>
                    <div style={{ display: "flex", gap: 10, padding: "0.65rem", alignItems: "flex-start" }}>
                      {preview.thumbnail ? (
                        // eslint-disable-next-line @next/next/no-img-element -- a picture from YouTube's own server, shown as it is
                        <img src={preview.thumbnail} alt={`Picture of ${preview.title}`} referrerPolicy="no-referrer" style={{ width: 128, aspectRatio: "16 / 9", objectFit: "cover", borderRadius: 8, background: "#000", flex: "none" }} />
                      ) : null}
                      <div style={{ display: "grid", gap: 3, minWidth: 0 }}>
                        <b style={{ fontSize: "0.86rem", overflowWrap: "anywhere" }}>{preview.title}</b>
                        {preview.channel ? <span style={{ ...muted, fontSize: "0.74rem" }}>{preview.channel}</span> : null}
                        <span style={{ ...muted, fontSize: "0.74rem", fontWeight: 700 }}>{fmtDuration(preview.durationSec)}</span>
                      </div>
                    </div>
                    {preview.options.map((o) => (
                      <div key={o.height} style={{ display: "flex", alignItems: "center", gap: 10, padding: "0.45rem 0.65rem", borderTop: "1px solid var(--border)" }}>
                        <span style={{ fontSize: "0.7rem", fontWeight: 800, padding: "2px 8px", borderRadius: 6, background: "color-mix(in srgb, #F59E0B 25%, transparent)", color: "#B45309" }}>MP4</span>
                        <b style={{ fontSize: "0.84rem", minWidth: 52 }}>{o.height}p</b>
                        <span style={{ ...muted, fontSize: "0.8rem", flex: 1 }}>{o.sizeBytes > 0 ? `about ${fmtBytes(o.sizeBytes)}` : "size unknown"}</span>
                        <button type="button" className="btn-primary" style={{ padding: "3px 14px", fontSize: "0.78rem" }} disabled={uploading || !rights} aria-label={`Download ${o.height}p`} title={rights ? "Download this quality into Media" : "Tick the box above first"} onClick={() => void fetchLink(o.height)}>Download</button>
                      </div>
                    ))}
                    {!rights ? <p style={{ ...muted, fontSize: "0.74rem", margin: 0, padding: "0.4rem 0.65rem", borderTop: "1px solid var(--border)" }}>Tick the box above (you own this video or may use it) to download it.</p> : null}
                  </div>
                ) : null}
              </div>
            ) : null}
            {uploading && kind === "link" ? (
              <div role="status" aria-live="polite" data-testid="link-download" style={{ marginTop: 8, border: "1px solid var(--accent)", borderRadius: 12, padding: "0.7rem 0.85rem", display: "grid", gap: 6, background: "color-mix(in srgb, var(--accent) 8%, transparent)" }}>
                <style>{"@keyframes sr-slide{0%{left:-40%}100%{left:100%}}@keyframes sr-spin{to{transform:rotate(360deg)}}"}</style>
                <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: "0.84rem", fontWeight: 700 }}>
                  <span aria-hidden style={{ width: 14, height: 14, border: "2px solid var(--accent)", borderTopColor: "transparent", borderRadius: "50%", display: "inline-block", animation: "sr-spin .8s linear infinite" }} />
                  {isYoutube ? "Downloading your video from YouTube" : "Downloading your video from the link"}
                </div>
                <div style={{ position: "relative", height: 8, borderRadius: 99, background: "var(--bg-hover, rgba(127,127,127,.2))", overflow: "hidden" }} role="progressbar" aria-label="Download progress" {...(progress > 0 ? { "aria-valuenow": Math.round(progress * 100), "aria-valuemin": 0, "aria-valuemax": 100 } : {})}>
                  {progress > 0 ? <div style={{ width: `${progress * 100}%`, height: "100%", background: "var(--accent)", transition: "width .6s" }} /> : <div style={{ position: "absolute", top: 0, width: "40%", height: "100%", background: "var(--accent)", borderRadius: 99, animation: "sr-slide 1.2s ease-in-out infinite" }} />}
                </div>
                <div style={{ fontSize: "0.84rem", fontWeight: 600 }} data-testid="download-amount">
                  {received > 0 ? (total > 0 ? `${fmtBytes(received)} of ${fmtBytes(total)} (${Math.round(progress * 100)}%)` : `${fmtBytes(received)} downloaded`) : "Waiting for the first data…"}
                </div>
                <div style={{ ...muted, fontSize: "0.76rem" }}>{phase || "Starting the download…"} Keep this page open; you can cancel any time. The video is saved to Media.</div>
              </div>
            ) : null}
            <p style={{ ...muted, fontSize: "0.74rem", margin: "6px 0 0" }}>Paste a YouTube link (for a video you own or may use) or a direct link to the file (an address that ends in .mp4, .mov or .webm), or choose a video you already have in Media below.</p>
          </>
        )}
      </div>

      {locked ? (<>
      <p style={{ ...muted, margin: 0 }} data-testid="look-summary">{OUTPUT_FORMATS[formatOf(project!.format)].label} · {captionStyleOf(project!.captionStyle).label} captions{project!.instructions ? ` · “${project!.instructions}”` : ""}</p>
      <div>
        <label htmlFor="sr-goal" style={lab}>AI Agent Goal</label>
        <textarea id="sr-goal" rows={3} maxLength={600} style={{ ...field, resize: "vertical" }} disabled={locked} value={locked ? project!.goal : goal} onChange={(e) => setGoal(e.target.value)} placeholder="What should these clips achieve? e.g. Get small-business owners to try our AI sales agent" />
      </div>
      <div>
        <label htmlFor="sr-aud" style={lab}>Target Audience</label>
        <input id="sr-aud" maxLength={400} style={field} disabled={locked} value={locked ? project!.audience : audience} onChange={(e) => setAudience(e.target.value)} placeholder="e.g. Founders and agency owners in India" />
      </div>

      <div>
        <span style={lab}>Reel length</span>
        <div style={{ display: "flex", gap: 8 }}>{LENGTHS.map((l) => <button key={l} type="button" disabled={locked} style={choice((locked ? project!.lengthSec : length) === l)} aria-pressed={(locked ? project!.lengthSec : length) === l} onClick={() => setLengthChoice(String(l) as never)}>{l}s</button>)}</div>
      </div>
      <div>
        <span style={lab}>Number of reels</span>
        <div style={{ display: "flex", gap: 8 }}>{COUNTS.map((c) => <button key={c} type="button" disabled={locked} style={choice((locked ? project!.count : count) === c)} aria-pressed={(locked ? project!.count : count) === c} onClick={() => setCount(c)}>{c}</button>)}</div>
      </div>
      <div>
        <span style={lab}>Platforms</span>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
          {PLATFORM_KEYS.map((p) => {
            const on = (locked ? project!.platforms : platforms).includes(p);
            return <label key={p} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: "0.86rem" }}><input type="checkbox" disabled={locked} checked={on} onChange={() => setPlatforms(on ? platforms.filter((x) => x !== p) : [...platforms, p])} /> {PLATFORM_LABEL[p]}</label>;
          })}
        </div>
      </div>

      </>) : (
      <div style={{ display: "grid", gap: 16, minWidth: 0 }} data-testid="clip-options">
        <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div>
            <label htmlFor="sr-length" style={lab}>Clip duration</label>
            <select id="sr-length" style={{ ...field, width: "auto", minWidth: 150 }} value={lengthChoice} onChange={(e) => setLengthChoice(e.target.value as typeof lengthChoice)}>
              <option value="auto">Auto (about 45 s)</option>
              {LENGTHS.map((l) => <option key={l} value={String(l)}>{l} seconds</option>)}
            </select>
          </div>
          <div>
            <span style={lab}>Output format</span>
            <div role="group" aria-label="Output format" style={{ display: "inline-flex", gap: 2, padding: 3, borderRadius: 12, background: "var(--bg-hover, rgba(127,127,127,.12))" }}>
              {FORMAT_KEYS.map((f) => <button key={f} type="button" aria-pressed={format === f} onClick={() => setFormat(f)} style={{ padding: "6px 12px", borderRadius: 9, border: "none", cursor: "pointer", fontSize: "0.82rem", fontWeight: 700, background: format === f ? "var(--bg-panel)" : "transparent", color: format === f ? "var(--text-primary)" : "var(--text-secondary)", boxShadow: format === f ? "0 1px 4px rgba(0,0,0,.25)" : "none" }}>{OUTPUT_FORMATS[f].label}</button>)}
            </div>
          </div>
        </div>

        <div>
          <span style={lab}>Caption style</span>
          <div className="sr-pick" role="radiogroup" aria-label="Caption style">
            {CAPTION_STYLES.map((c) => {
              const on = captionStyle === c.id;
              return (
                <button key={c.id} type="button" role="radio" aria-checked={on} aria-label={c.label} onClick={() => setCaptionStyle(c.id)} style={{ display: "grid", gap: 6, justifyItems: "center", alignContent: "center", padding: "12px 6px 8px", minHeight: 96, borderRadius: 14, cursor: "pointer", border: `${on ? 2 : 1}px solid ${on ? "var(--accent)" : "var(--border)"}`, background: on ? "color-mix(in srgb, var(--accent) 10%, var(--bg-panel))" : "var(--bg-panel)", color: "var(--text-secondary)" }}>
                  <span style={{ display: "grid", placeItems: "center", flex: 1, width: "100%", background: c.id === "none" ? "transparent" : "#1f2937", borderRadius: 8, padding: "6px 4px", minHeight: 44 }}>{c.id === "none" ? <span aria-hidden style={{ fontSize: "1.3rem", color: "var(--text-muted)" }}>✕</span> : <CaptionSample style={c} scale={10} />}</span>
                  <span style={{ fontSize: "0.78rem", fontWeight: 600 }}>{c.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <label htmlFor="sr-instr" style={{ ...lab, margin: 0 }}>Additional instructions</label>
            <button type="button" onClick={() => setInstructions(SURPRISES[Math.floor(Math.random() * SURPRISES.length)])} style={{ background: "none", border: "none", color: "var(--accent)", fontWeight: 700, fontSize: "0.8rem", cursor: "pointer" }}>✦ Surprise me</button>
          </div>
          <textarea id="sr-instr" rows={3} maxLength={600} style={{ ...field, resize: "vertical", marginTop: 6 }} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder={"For example: 'Don't remove the scene with the cat!'"} />
        </div>

        <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
          <div>
            <label htmlFor="sr-goal" style={lab}>AI Agent Goal</label>
            <textarea id="sr-goal" rows={2} maxLength={600} style={{ ...field, resize: "vertical" }} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="What should these clips achieve?" />
          </div>
          <div>
            <label htmlFor="sr-aud" style={lab}>Target Audience</label>
            <input id="sr-aud" maxLength={400} style={field} value={audience} onChange={(e) => setAudience(e.target.value)} placeholder="e.g. Founders and agency owners in India" />
          </div>
        </div>

        <div style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div>
            <span style={lab}>Number of reels</span>
            <div style={{ display: "flex", gap: 8 }}>{COUNTS.map((c) => <button key={c} type="button" style={{ ...choice(count === c), flex: "none", minWidth: 46, padding: "6px 12px" }} aria-pressed={count === c} onClick={() => setCount(c)}>{c}</button>)}</div>
          </div>
          <div>
            <span style={lab}>Platforms</span>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
              {PLATFORM_KEYS.map((pl) => {
                const on = platforms.includes(pl);
                return <label key={pl} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: "0.86rem" }}><input type="checkbox" checked={on} onChange={() => setPlatforms(on ? platforms.filter((x) => x !== pl) : [...platforms, pl])} /> {PLATFORM_LABEL[pl]}</label>;
              })}
            </div>
          </div>
        </div>
      </div>
      )}
      </div>

      <details open={needsTranscript || !stt || !!captionNote || making} style={{ border: "1px solid var(--border)", borderRadius: 12, padding: "0.6rem 0.8rem" }}>
        <summary style={{ cursor: "pointer", fontSize: "0.84rem", fontWeight: 700 }}>Transcript {stt ? "(optional)" : "(needed)"}</summary>
        <p style={{ ...muted, margin: "6px 0" }}>{stt ? "Videos are transcribed automatically (with word times) when the agent runs. ⚡ Tip: For videos over 5 minutes, pasting or uploading a transcript (SRT or text) skips the transcription phase and runs up to 10× faster." : "Speech-to-text is not set up on this server yet (an admin can install Whisper), so give a transcript: an SRT or VTT file, or lines that start with a time like [01:23]. Without word times, captions follow the speech only roughly."}</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", margin: "0 0 8px" }}>
          {/* Said first, next to the button, so it is never a mystery why it is greyed out */}
          <button type="button" className="btn-primary" data-testid="create-transcript" style={{ padding: "5px 14px", fontSize: "0.8rem" }} disabled={making || captionBusy || (fromLink ? false : !mediaIdForTranscript || uploading)} title={fromLink ? "Read the captions of the YouTube link above, with their times" : mediaIdForTranscript ? "Write out the words of this video, with their times" : "Choose or upload a video, or paste a YouTube link"} onClick={() => void createTranscript()}>{making ? `Creating transcript… ${madePct}%` : captionBusy ? "Reading the captions…" : "Create transcript"}</button>
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: "0.78rem" }} title="Uses the most accurate speech model. Better for Hindi, Hinglish and noisy sound, but several times slower."><input type="checkbox" checked={best} disabled={making} onChange={(e) => setBest(e.target.checked)} /> Best accuracy (slower)</label>
          {text.trim() ? <button type="button" className="btn-secondary" style={{ padding: "5px 14px", fontSize: "0.8rem" }} onClick={downloadTranscript}>Download transcript</button> : null}
        </div>
        {!mediaIdForTranscript && !fromLink ? <p style={{ ...muted, fontSize: "0.76rem", margin: "0 0 6px" }} data-testid="transcript-hint">Create transcript needs a video: upload one, paste a link, or choose one from Media (use <b>Use for a new project</b>). With a YouTube link it reads the captions straight away.</p> : uploading && !fromLink ? <p style={{ ...muted, fontSize: "0.76rem", margin: "0 0 6px" }}>The video is still downloading — Create transcript will be available once it finishes saving to Media.</p> : null}
        {best ? <p style={{ ...muted, fontSize: "0.76rem", margin: "0 0 6px" }}>Best accuracy listens to the sound with the biggest model: on this server it can take much longer than the video. Untick it for the fast way.</p> : null}
        <textarea aria-label="Transcript text" rows={5} style={{ ...field, resize: "vertical" }} value={text} onChange={(e) => setText(e.target.value)} placeholder={"1\n00:00:02,000 --> 00:00:05,500\nWhy most AI launches fail in week one."} />
        <input aria-label="Upload a transcript file" type="file" accept=".srt,.vtt,.txt,text/plain" style={{ marginTop: 6, fontSize: "0.78rem" }} onChange={(e) => void readFile(e.target.files?.[0] ?? null)} />
      </details>

      {error ? <p role="alert" style={err}>{error}</p> : null}
      {error && needsYoutubeAccess(error) && !needsYoutubeAccess(previewError) ? <YoutubeAccessBox onSaved={() => { setError(""); setRetry((n) => n + 1); }} /> : null}
      {note ? <p role="status" style={{ ...muted, margin: 0 }}>{note}</p> : null}

      <button type="button" id="run-agent-btn" className="btn-primary" disabled={busy || running || (uploading && kind === "file")} onClick={() => void start()} style={{ padding: "12px 0", fontSize: "0.95rem" }}>
        {running ? "Agent running…" : busy ? "Working…" : locked && project!.status === "review" ? "Run AI Reel Agent again" : locked ? "Run AI Reel Agent" : "Process video"}
      </button>
      {!locked && !media ? <p style={{ ...muted, margin: 0, fontSize: "0.76rem" }} data-testid="process-hint">{link.trim() ? "Process video will download the link into Media, then make your reels." : "Add a video first: upload one, paste a link, or choose one from Media."}</p> : null}
      {credits !== null ? <p style={{ ...muted, margin: 0, fontSize: "0.74rem" }}>Build Credits left: {credits}</p> : null}

      {confirm ? (
        <div role="dialog" aria-modal="true" aria-label="Cost estimate" style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(0,0,0,.6)", display: "grid", placeItems: "center", padding: 16 }}>
          <div style={{ ...card, maxWidth: 420, width: "100%", padding: "1.2rem 1.3rem", display: "grid", gap: 10 }}>
            <h3 style={{ margin: 0 }}>Run the AI Reel Agent?</h3>
            <p style={{ ...muted, margin: 0 }}>This uses up to <b style={{ color: "var(--text-primary)" }}>{confirm.estimate} Build Credits</b>: reading the whole video, then cutting, captioning and checking each reel for up to {project?.maxLoops ?? 3} passes. It is the most a run can cost: the credits are returned if nothing comes out.</p>
            {confirm.credits !== null ? <p style={{ ...muted, margin: 0 }}>You have {confirm.credits} credits{confirm.credits < confirm.estimate ? ", which is not enough. Choose fewer reels or ask your admin to top up." : "."}</p> : null}
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn-secondary" onClick={() => setConfirm(null)}>Cancel</button>
              <button type="button" className="btn-primary" disabled={busy || (confirm.credits !== null && confirm.credits < confirm.estimate)} onClick={() => void run()}>{busy ? "Starting…" : "Run"}</button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
