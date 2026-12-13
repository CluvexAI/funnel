"use client";

// Short Video Reels: the studio, a three-column workspace: Setup (video, goal, audience, length, count, platforms, transcript, Run), the reels with a live four-step stepper, and the review of the selected
// reel. Progress arrives by server-sent events (with polling as the fallback). Browser-only state (the last project) is read after mount so the first render never depends on it.

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Counts, type MediaItemPublic, type MediaStats, type Progress, type PublicProject, type PublicReel } from "./api";
import { MediaLibrary } from "./media-library";
import { Stepper } from "./reels-panel";
import { ResultsView } from "./results-view";
import { SetupPanel } from "./setup-panel";
import { SocialConnectModal } from "./social-connect-modal";
import { card, err, muted, pill } from "./ui";
import { confirmDialog } from "@/components/ui/dialogs";

const KEY = "cluvex.short-reels.project";
const STATUS_TEXT: Record<string, { label: string; color: string }> = { draft: { label: "Not run", color: "#94A3B8" }, running: { label: "Running", color: "#38BDF8" }, review: { label: "Ready", color: "#22C55E" }, failed: { label: "Stopped", color: "#EF4444" } };

export function ReelStudio() {
  const [mounted, setMounted] = useState(false);
  const [projects, setProjects] = useState<PublicProject[]>([]);
  const [stt, setStt] = useState(false);
  const [credits, setCredits] = useState<number | null>(null);
  const [project, setProject] = useState<PublicProject | null>(null);
  const [reels, setReels] = useState<PublicReel[]>([]);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [live, setLive] = useState<Progress | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  /** Changes only when another project is opened or a new one is started, so the form keeps what was typed while a project is being made. */
  const [setupKey, setSetupKey] = useState(0);
  /** The Media library, and the video chosen in it for the next project. */
  const [media, setMedia] = useState<MediaItemPublic[]>([]);
  const [mediaStats, setMediaStats] = useState<MediaStats | null>(null);
  const [mediaId, setMediaId] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState("");
  const [brands, setBrands] = useState<{ id: string; name: string }[]>([]);
  const [showConnect, setShowConnect] = useState(false);
  const source = useRef<EventSource | null>(null);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);

  const stop = useCallback(() => {
    source.current?.close(); source.current = null;
    if (poll.current) { clearInterval(poll.current); poll.current = null; }
  }, []);

  const loadAll = useCallback(async () => {
    const [r, b] = await Promise.all([api.projects(), api.brands()]);
    if (r.ok) { setProjects(r.data.projects); setStt(r.data.stt); setCredits(r.data.credits); } else setError(r.error);
    if (b.ok) { setBrands(b.data.brands); }
  }, []);

  const loadMedia = useCallback(async () => {
    const r = await api.media();
    if (r.ok) { setMedia(r.data.items); setMediaStats(r.data.stats); setMediaError(""); } else setMediaError(`Media could not be loaded: ${r.error}`);
  }, []);

  // While a video is downloading, Media is refreshed every 2 seconds so it shows the progress and then the finished video.
  const downloading = media.some((m) => m.status === "downloading");
  useEffect(() => {
    if (!downloading) return;
    const t = setInterval(() => void loadMedia(), 2000);
    return () => clearInterval(t);
  }, [downloading, loadMedia]);

  const loadProject = useCallback(async (id: string) => {
    const [p, r] = await Promise.all([api.project(id), api.reels(id)]);
    if (p.ok) setProject(p.data.project); else { setError(p.error); return null; }
    if (r.ok) { setReels(r.data.reels); setCounts(r.data.counts); setSelected((s) => (s && r.data.reels.some((x) => x.id === s) ? s : r.data.reels[0]?.id ?? null)); }
    return p.data.project;
  }, []);

  const watch = useCallback((id: string) => {
    stop();
    const finish = async () => { stop(); setLive(null); await loadProject(id); await loadAll(); };
    const startPolling = () => {
      if (poll.current) return;
      poll.current = setInterval(async () => {
        const p = await api.project(id);
        if (!p.ok) return;
        setProject(p.data.project);
        setLive({ status: p.data.project.status, stages: p.data.project.stages, progress: p.data.project.progress, message: p.data.project.message, error: p.data.project.error, updatedAt: p.data.project.updatedAt });
        if (p.data.project.status !== "running") void finish();
      }, 3000);
    };
    if (typeof EventSource === "undefined") { startPolling(); return; }
    const es = new EventSource(`/api/short-reels/projects/${id}/events`);
    source.current = es;
    es.addEventListener("stage", (e) => { try { setLive(JSON.parse((e as MessageEvent).data) as Progress); } catch { /* ignore a bad line */ } });
    es.addEventListener("end", () => void finish());
    es.onerror = () => { es.close(); source.current = null; startPolling(); };
  }, [loadAll, loadProject, stop]);

  const open = useCallback(async (id: string) => {
    setError(""); setLive(null); setReels([]); setCounts(null); setSelected(null); setSetupKey((k) => k + 1);
    try { window.localStorage.setItem(KEY, id); } catch { /* not remembered */ }
    const p = await loadProject(id);
    if (p?.status === "running") watch(id);
  }, [loadProject, watch]);

  useEffect(() => {
    setMounted(true);
    void (async () => {
      await loadAll();
      await loadMedia();
      let last: string | null = null;
      try { last = window.localStorage.getItem(KEY); } catch { /* none */ }
      if (last) void open(last);
    })();
    return stop;
  }, [loadAll, loadMedia, open, stop]);

  const onNew = () => { stop(); setSetupKey((k) => k + 1); setMediaId(null); setProject(null); setReels([]); setCounts(null); setSelected(null); setLive(null); setError(""); try { window.localStorage.removeItem(KEY); } catch { /* ignore */ } };
  const onProject = (p: PublicProject) => { setProject(p); try { window.localStorage.setItem(KEY, p.id); } catch { /* ignore */ } void loadAll(); void loadMedia(); };
  /** A video arrived in Media (uploaded or downloaded): the library is reloaded and the video is chosen for the project. */
  const onMedia = async (id: string) => { await loadMedia(); setMediaId(id); };
  /** "Use for a new project" on a card in Media: a fresh project, with that video, and the page goes back up to Setup. */
  const useMedia = (id: string) => { onNew(); setMediaId(id); try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch { /* ignore */ } };
  const onRun = (id: string) => { setProject((p) => (p ? { ...p, status: "running", error: "", progress: 1, message: "Starting…" } : p)); watch(id); void loadAll(); };
  const refresh = useCallback(async () => { if (project) await loadProject(project.id); }, [project, loadProject]);
  const approveAll = async () => { if (!project) return; setBusy(true); await api.approveAll(project.id); setBusy(false); await refresh(); };
  const remove = async () => {
    if (!project || !(await confirmDialog(`Delete "${project.name}" with all its reels and covers? This cannot be undone.`))) return;
    const r = await api.deleteProject(project.id);
    if (!r.ok) { setError(r.error); return; }
    onNew(); await loadAll(); await loadMedia();
  };

  const running = project?.status === "running";
  const reel = reels.find((r) => r.id === selected) ?? null;

  return (
    <div style={{ maxWidth: 1500, margin: "0 auto", display: "grid", gap: "1rem" }}>
      <div>
        <Link href="/tool-library" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.82rem", color: "var(--text-secondary)", textDecoration: "none", marginBottom: 8 }}>← Back to Tool Library</Link>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div>
            <h1 className="page-title" style={{ margin: 0 }}>Short Video Reels</h1>
            <p className="page-subtitle" style={{ margin: "0.2rem 0 0" }}>Turn one long video into captioned, goal-matched vertical clips for Instagram Reels and YouTube Shorts.</p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn-secondary" style={{ padding: "4px 12px", fontSize: "0.78rem" }} onClick={() => setShowConnect(true)}>
              🔗 Connect Accounts (YouTube &amp; Instagram)
            </button>
            {project && !running ? <button type="button" className="btn-secondary" style={{ padding: "4px 12px", fontSize: "0.78rem", color: "#EF4444" }} onClick={() => void remove()}>Delete project</button> : null}
          </div>
        </div>
      </div>

      {mounted && projects.length ? (
        <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 2 }} aria-label="Recent projects">
          <span style={{ ...muted, alignSelf: "center", whiteSpace: "nowrap" }}>Recent projects</span>
          {projects.slice(0, 12).map((p) => {
            const t = STATUS_TEXT[p.status] ?? STATUS_TEXT.draft;
            return (
              <button key={p.id} type="button" onClick={() => void open(p.id)} aria-pressed={project?.id === p.id} style={{ ...card, padding: "6px 12px", cursor: "pointer", whiteSpace: "nowrap", display: "flex", gap: 8, alignItems: "center", borderColor: project?.id === p.id ? "var(--accent)" : "var(--border)", color: "var(--text-primary)", fontSize: "0.8rem" }}>
                {p.name} <span style={pill(t.color)}>{t.label}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {error ? <p role="alert" style={err}>{error}</p> : null}

      {!project || !reels.length ? (
        // The form stays in the same place when the project is made, so what was typed and any message are kept.
        <div style={{ display: "grid", gap: "1rem", maxWidth: project ? 720 : 1100, width: "100%", margin: "0 auto" }}>
          {project ? <Stepper project={project} live={live} /> : null}
          <SetupPanel key={`setup-${setupKey}`} project={project} stt={stt} credits={credits} running={!!running} onProject={onProject} onRun={onRun} onNew={onNew} media={media.find((m) => m.id === mediaId) ?? null} onMedia={(id) => void onMedia(id)} onClearMedia={() => setMediaId(null)} />
        </div>
      ) : (
        <div style={{ display: "grid", gap: "1.2rem" }}>
          {running ? <Stepper project={project} live={live} /> : null}
          <ResultsView key={project.id} project={project} reels={reels} counts={counts} selected={selected} onSelect={setSelected} onBack={onNew} onDelete={() => void remove()} onApproveAll={() => void approveAll()} running={!!running} busy={busy} onChange={refresh} />
          <details style={{ ...card, padding: "0.8rem 1rem" }}>
            <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: "0.9rem" }}>Project settings &amp; run again</summary>
            <div style={{ marginTop: 12 }}><SetupPanel key={`setup-${setupKey}`} project={project} stt={stt} credits={credits} running={!!running} onProject={onProject} onRun={onRun} onNew={onNew} media={media.find((m) => m.id === mediaId) ?? null} onMedia={(id) => void onMedia(id)} onClearMedia={() => setMediaId(null)} /></div>
          </details>
        </div>
      )}

      <MediaLibrary items={media} stats={mediaStats} loadError={mediaError} selectedId={mediaId} onUse={useMedia} onChanged={loadMedia} />

      {showConnect ? (
        <SocialConnectModal
          brandId={brands[0]?.id || ""}
          brands={brands}
          onClose={() => setShowConnect(false)}
          onChanged={() => { void loadAll(); }}
        />
      ) : null}
    </div>
  );
}
