"use client";

// AI Coding Agent: projects on the left, the conversation with the agent in the middle, the project's files, an editor and
// a live preview on the right. Everything goes through /api/ai-coding/*; the browser never talks to the coding runner and
// never sees its address, keys or the server's folders.

import { useCallback, useEffect, useRef, useState } from "react";
import { assetRefs, buildPreview, dataUri, localRefs, PREVIEW_SANDBOX } from "@/lib/ai-coding/preview";
import { CHAT_MIN, DEFAULT_COLUMNS, STEP, STORAGE_KEY, WIDE_ROW, fitColumns, parseColumns, resize, type Column, type Columns } from "@/lib/ai-coding/columns";

interface Status { enabled: boolean; configured: boolean; ready: boolean; runner?: "up" | "starting" | "down"; queued: number; pricePerRun: number; balance: number | null; maxProjects: number; livePreview?: boolean; github?: boolean }
interface Proj { id: string; name: string; updatedAt: number; runs: number; credits: number; canResume: boolean }
interface Step { kind: "text" | "tool" | "error"; text: string; /** The subagent that did this step; none = the main agent. */ agent?: string }
interface Turn { id: number; prompt: string; steps: Step[]; running: boolean; ok?: boolean; credits?: number; metered?: boolean; queued?: number }
type Reply = { ok: boolean; error?: string; [key: string]: unknown };

const call = async (path: string, init?: RequestInit): Promise<Reply> => {
  try {
    const res = await fetch(path, { ...init, headers: { ...(init?.body ? { "content-type": "application/json" } : {}), ...init?.headers } });
    const body = (await res.json().catch(() => ({}))) as Reply;
    return res.ok ? { ...body, ok: body.ok !== false } : { ...body, ok: false, error: typeof body.error === "string" ? body.error : "Something went wrong." };
  } catch {
    return { ok: false, error: "Could not reach the server." };
  }
};

const toolLine = (name: string, input: Record<string, unknown>): string => {
  if (name === "Agent") {
    const who = typeof input.subagent_type === "string" ? input.subagent_type : "an agent";
    const what = typeof input.description === "string" ? `: ${input.description.slice(0, 80)}` : "";
    return `Asked ${who}${what}`;
  }
  const file = typeof input.file_path === "string" ? input.file_path : typeof input.path === "string" ? input.path : typeof input.pattern === "string" ? input.pattern : "";
  const verb = name === "Write" ? "Wrote" : name === "Edit" ? "Edited" : name === "Read" ? "Read" : name === "Glob" || name === "Grep" ? "Searched" : name;
  return file ? `${verb} ${file}` : verb;
};

const panel: React.CSSProperties = { background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 12, display: "flex", flexDirection: "column", minHeight: 0 };
const small: React.CSSProperties = { fontSize: 12, color: "var(--text-muted)" };
const button = (primary = false): React.CSSProperties => ({ padding: "7px 12px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer", border: primary ? "none" : "1px solid var(--border)", background: primary ? "var(--accent)" : "transparent", color: primary ? "#fff" : "var(--text-primary)" });
const DIVIDER = 16; // the grab strip between two columns
const sizeButton: React.CSSProperties = { width: 24, height: 24, padding: 0, borderRadius: 6, fontSize: 14, lineHeight: 1, fontWeight: 700, cursor: "pointer", border: "1px solid var(--border)", background: "transparent", color: "var(--text-primary)" };
const field: React.CSSProperties = { width: "100%", padding: "8px 10px", borderRadius: 8, border: "1px solid var(--border)", background: "transparent", color: "var(--text-primary)", fontSize: 13, boxSizing: "border-box" };

export function AiCodingScreen() {
  const [status, setStatus] = useState<Status | null>(null);
  const [projects, setProjects] = useState<Proj[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [notice, setNotice] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [prompt, setPrompt] = useState("");
  const [plan, setPlan] = useState(false);
  const [running, setRunning] = useState(false);
  const [files, setFiles] = useState<string[]>([]);
  const [tab, setTab] = useState<"files" | "preview">("files");
  const [openPath, setOpenPath] = useState<string | null>(null);
  const [original, setOriginal] = useState("");
  const [draft, setDraft] = useState("");
  const [preview, setPreview] = useState("");
  const [gh, setGh] = useState<{ connected: boolean; login?: string; installUrl?: string; repos: { name: string; push: boolean }[] } | null>(null);
  const [repo, setRepo] = useState("");
  const stop = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement | null>(null);

  // Column widths: Projects and Files are set by the person (buttons, dragging or arrow keys on a divider), the conversation takes the rest.
  // The saved widths are read after mount so the first render never depends on browser storage.
  // The screen only shows "Loading…" until the server answers, so reading storage here cannot change what the first render shows.
  const [cols, setCols] = useState<Columns>(() => { try { return parseColumns(localStorage.getItem(STORAGE_KEY)); } catch { return DEFAULT_COLUMNS; } });
  const [rowW, setRowW] = useState(0);
  const [dragging, setDragging] = useState<Column | null>(null);
  const [hot, setHot] = useState<Column | null>(null);
  const drag = useRef<{ column: Column; x: number; start: Columns } | null>(null);
  const watcher = useRef<ResizeObserver | null>(null);
  const rowRef = useCallback((el: HTMLDivElement | null) => {
    watcher.current?.disconnect();
    watcher.current = null;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setRowW(el.clientWidth));
    ro.observe(el);
    setRowW(el.clientWidth);
    watcher.current = ro;
  }, []);
  const wide = rowW >= WIDE_ROW; // enough room for three columns side by side
  const room = rowW > 0 ? rowW - 2 * DIVIDER : 0; // what Projects, the conversation and Files share
  const shown = fitColumns(cols, room);

  const loadStatus = useCallback(async () => {
    const r = await call("/api/ai-coding/status");
    if (r.ok) setStatus(r as unknown as Status);
    return r;
  }, []);
  const loadProjects = useCallback(async () => {
    const r = await call("/api/ai-coding/projects");
    if (r.ok) setProjects(r.projects as Proj[]);
  }, []);
  const loadFiles = useCallback(async (id: string) => {
    const r = await call(`/api/ai-coding/projects/${id}/tree`);
    setFiles(r.ok ? (r.files as string[]) : []);
  }, []);

  const loadGithub = useCallback(async () => {
    const base = await call("/api/ai-coding/github");
    if (!base.ok || base.available !== true) return setGh(null);
    let repos: { name: string; push: boolean }[] = [];
    if (base.connected === true) {
      const r = await call("/api/ai-coding/github?repos=1");
      if (r.ok && Array.isArray(r.repos)) repos = (r.repos as { name: string; push: boolean }[]).filter((x) => x.push);
      else if (r.error) setNotice(String(r.error));
    }
    setGh({ connected: base.connected === true, login: typeof base.login === "string" ? base.login : undefined, installUrl: typeof base.installUrl === "string" ? base.installUrl : undefined, repos });
    if (repos.length === 1) setRepo((cur) => cur || repos[0].name);
  }, []);

  const connectGithub = async () => {
    const r = await call("/api/ai-coding/github", { method: "POST", body: JSON.stringify({ action: "connect" }) });
    if (r.ok && typeof r.url === "string") window.location.assign(r.url);
    else setNotice(String(r.error ?? "Could not start the GitHub sign-in."));
  };

  const pushGithub = async () => {
    if (!selected || !repo) return setNotice("Choose a repository first.");
    setNotice("Pushing to GitHub…");
    const r = await call(`/api/ai-coding/projects/${selected}/github`, { method: "POST", body: JSON.stringify({ repo }) });
    const extra = [Number(r.deleted) ? `${r.deleted} removed` : "", Number(r.skipped) ? `${r.skipped} too large, left out` : ""].filter(Boolean).join(", ");
    setNotice(r.ok ? `Pushed ${String(r.count)} files to github.com/${repo}${extra ? ` (${extra})` : ""}` : String(r.error ?? "The push did not work."));
    if (!r.ok && r.code === "not_connected") void loadGithub();
  };

  useEffect(() => {
    void (async () => {
      const r = await loadStatus();
      // Nothing else is asked for while the tool is switched off or not set up
      if (r.ok && r.enabled === true && r.configured === true) { void loadProjects(); if (r.github === true) void loadGithub(); }
    })();
  }, [loadStatus, loadProjects, loadGithub]);
  useEffect(() => { bottom.current?.scrollIntoView?.({ block: "end" }); }, [turns]);
  // While the coding runner is starting (or down), ask again every few seconds so the page wakes up by itself.
  const waiting = !!status && status.enabled && status.configured && !status.ready;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void loadStatus(), 5000);
    return () => clearInterval(t);
  }, [waiting, loadStatus]);

  const choose = (id: string) => {
    if (running || id === selected) return;
    setSelected(id); setTurns([]); setOpenPath(null); setOriginal(""); setDraft(""); setPreview(""); setTab("files"); setNotice("");
    void loadFiles(id);
  };

  const create = async () => {
    const title = name.trim();
    if (!title) return;
    const r = await call("/api/ai-coding/projects", { method: "POST", body: JSON.stringify({ name: title }) });
    if (!r.ok) return setNotice(String(r.error ?? "Could not add the project."));
    setName(""); setNotice("");
    await loadProjects();
    const id = (r.project as { id?: string } | undefined)?.id ?? (typeof r.id === "string" ? r.id : undefined);
    if (id) choose(id);
  };

  const remove = async () => {
    if (!selected || running) return;
    if (typeof window !== "undefined" && typeof window.confirm === "function" && !window.confirm("Forget this project and its files? This cannot be undone.")) return;
    const r = await call(`/api/ai-coding/projects/${selected}`, { method: "DELETE" });
    if (!r.ok) return setNotice(String(r.error ?? "Could not remove the project."));
    setSelected(null); setTurns([]); setFiles([]); setOpenPath(null); setPreview("");
    await loadProjects();
  };

  const openFile = async (path: string) => {
    if (!selected) return;
    const r = await call(`/api/ai-coding/projects/${selected}/file?path=${encodeURIComponent(path)}`);
    if (!r.ok) return setNotice(String(r.error ?? "Could not open the file."));
    const text = typeof r.content === "string" ? r.content : "";
    setOpenPath(path); setOriginal(text); setDraft(text); setNotice("");
  };

  const save = async () => {
    if (!selected || !openPath) return;
    const r = await call(`/api/ai-coding/projects/${selected}/file`, { method: "PUT", body: JSON.stringify({ path: openPath, content: draft, expected: original }) });
    if (!r.ok) return setNotice(String(r.error ?? "Could not save the file."));
    setOriginal(draft); setNotice(`Saved ${openPath}`);
    if (tab === "preview") await showPreview();
  };

  const openLive = async () => {
    if (!selected) return;
    const r = await call(`/api/ai-coding/projects/${selected}/preview-link`, { method: "POST", body: JSON.stringify({}) });
    if (r.ok && typeof r.url === "string") window.open(r.url, "_blank", "noopener,noreferrer");
    else setNotice(String(r.error ?? "The live preview is not available."));
  };

  const showPreview = async () => {
    if (!selected) return;
    setTab("preview");
    const home = await call(`/api/ai-coding/projects/${selected}/file?path=index.html`);
    if (!home.ok) return setPreview("");
    const html = home.content as string;
    const loaded: Record<string, string> = {};
    await Promise.all(localRefs(html).map(async (p) => {
      const r = await call(`/api/ai-coding/projects/${selected}/file?path=${encodeURIComponent(p)}`);
      if (r.ok) loaded[p] = r.content as string;
    }));
    // Images and fonts the page and its stylesheets use are fetched as bytes and shown inline
    const assets: Record<string, string> = {};
    await Promise.all(assetRefs(html, ...Object.entries(loaded).filter(([p]) => /\.css$/i.test(p)).map(([, css]) => css)).map(async (p) => {
      const r = await call(`/api/ai-coding/projects/${selected}/file?path=${encodeURIComponent(p)}&encoding=base64`);
      const uri = r.ok && typeof r.content === "string" ? dataUri(p, r.content) : null;
      if (uri) assets[p] = uri;
    }));
    setPreview(buildPreview(html, loaded, assets));
  };

  const patchTurn = (id: number, fn: (t: Turn) => Turn) => setTurns((all) => all.map((t) => (t.id === id ? fn(t) : t)));

  const send = async () => {
    const text = prompt.trim();
    if (!selected || !text || running) return;
    const id = Date.now();
    setPrompt(""); setNotice(""); setRunning(true);
    setTurns((all) => [...all, { id, prompt: text, steps: [], running: true }]);
    const controller = new AbortController();
    stop.current = controller;
    let changed = false;
    try {
      const res = await fetch(`/api/ai-coding/projects/${selected}/run`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt: text, mode: plan ? "plan" : "edit" }), signal: controller.signal });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        patchTurn(id, (t) => ({ ...t, running: false, ok: false, steps: [{ kind: "error", text: body.error ?? "The run could not start." }] }));
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const handle = (line: string) => {
        let e: { type?: string; [key: string]: unknown };
        try { e = JSON.parse(line); } catch { return; }
        if (e.type === "queued") patchTurn(id, (t) => ({ ...t, queued: Number(e.position) || 1 }));
        else if (e.type === "text") patchTurn(id, (t) => ({ ...t, queued: undefined, steps: [...t.steps, { kind: "text", text: String(e.text ?? ""), agent: typeof e.agent === "string" ? e.agent : undefined }] }));
        else if (e.type === "tool") { if (e.name === "Write" || e.name === "Edit") changed = true; patchTurn(id, (t) => ({ ...t, queued: undefined, steps: [...t.steps, { kind: "tool", text: toolLine(String(e.name), (e.input ?? {}) as Record<string, unknown>), agent: typeof e.agent === "string" ? e.agent : undefined }] })); }
        else if (e.type === "error") patchTurn(id, (t) => ({ ...t, steps: [...t.steps, { kind: "error", text: String(e.message ?? "Something went wrong.") }] }));
        else if (e.type === "done") patchTurn(id, (t) => ({ ...t, running: false, ok: e.ok === true, credits: Number(e.credits) || 0, metered: e.metered === true, steps: e.ok === true || !e.result ? t.steps : [...t.steps, { kind: "error", text: String(e.result) }] }));
      };
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let at: number;
        while ((at = buffer.indexOf("\n")) >= 0) { handle(buffer.slice(0, at)); buffer = buffer.slice(at + 1); }
      }
      if (buffer.trim()) handle(buffer);
    } catch {
      patchTurn(id, (t) => ({ ...t, running: false, steps: [...t.steps, { kind: "error", text: "Stopped." }] }));
    } finally {
      patchTurn(id, (t) => ({ ...t, running: false }));
      setRunning(false);
      stop.current = null;
      void loadStatus();
      void loadProjects();
      if (selected) {
        await loadFiles(selected);
        if (changed && openPath) await openFile(openPath);
        if (changed && tab === "preview") await showPreview();
      }
    }
  };

  const saveCols = (c: Columns) => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(c)); } catch { /* not saved */ } };
  const widen = (column: Column, by: number) => { const next = resize(shown, column, by, room); setCols(next); saveCols(next); };
  const resetCols = () => { setCols(DEFAULT_COLUMNS); saveCols(DEFAULT_COLUMNS); };
  // The Projects divider widens Projects when dragged right; the Files divider widens Files when dragged left.
  const dir = (column: Column) => (column === "projects" ? 1 : -1);
  const grab = (column: Column) => (e: React.PointerEvent<HTMLDivElement>) => {
    drag.current = { column, x: e.clientX, start: shown };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDragging(column);
    e.preventDefault();
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    setCols(fitColumns({ ...d.start, [d.column]: d.start[d.column] + dir(d.column) * (e.clientX - d.x) }, room, d.column));
  };
  const release = () => { if (!drag.current) return; drag.current = null; setDragging(null); saveCols(shown); };
  const divider = (column: Column, label: string) => (
    <div
      role="separator" aria-orientation="vertical" aria-label={label} aria-valuenow={shown[column]} tabIndex={0}
      onPointerDown={grab(column)} onPointerMove={move} onPointerUp={release} onPointerCancel={release}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        widen(column, (e.key === "ArrowRight" ? 1 : -1) * dir(column) * STEP);
      }}
      onDoubleClick={resetCols}
      onPointerEnter={() => setHot(column)} onPointerLeave={() => setHot((h) => (h === column ? null : h))}
      title={`${label}: drag left or right, or use the arrow keys. Double-click to reset all widths.`}
      style={{ flex: `0 0 ${DIVIDER}px`, display: "flex", justifyContent: "center", cursor: "col-resize", touchAction: "none", userSelect: "none", outlineOffset: -2 }}
    >
      {/* Like the editor's own dividers: a thin bar the full height of the columns, faint at rest, solid accent colour (and a little thicker)
          while it is hovered, focused or dragged. */}
      <div style={{ width: dragging === column || hot === column ? 4 : 2, height: "100%", borderRadius: 2, background: dragging === column || hot === column ? "var(--accent)" : "var(--border)", transition: "background 0.12s, width 0.12s" }} />
    </div>
  );
  const sizer = (column: Column, name: string) => (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      <span style={small}>{name}</span>
      <button style={sizeButton} aria-label={`Make ${name} narrower`} title={`Make ${name} narrower`} onClick={() => widen(column, -STEP)}>−</button>
      <button style={sizeButton} aria-label={`Make ${name} wider`} title={`Make ${name} wider`} onClick={() => widen(column, STEP)}>+</button>
    </span>
  );

  const current = projects.find((p) => p.id === selected) ?? null;
  const dirty = openPath !== null && draft !== original;

  if (!status) return <div style={{ padding: 24, color: "var(--text-secondary)" }}>Loading…</div>;

  return (
    <div style={{ padding: 24, display: "flex", flexDirection: "column", gap: 16, height: "calc(100vh - 56px)", boxSizing: "border-box" }}>
      <header style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
        <h1 style={{ margin: 0, fontSize: 22, color: "var(--text-primary)" }}>AI Coding Agent</h1>
        <span style={small}>Describe what to build. The agent writes the files; you review, edit and preview them.</span>
        <span style={{ marginLeft: "auto", ...small }}>
          {status.balance === null ? "Company account: not metered" : `${status.balance} credits · a run holds ${status.pricePerRun} and returns what it does not use`}
        </span>
      </header>

      {wide && status.enabled && status.configured && (
        <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap", marginTop: -6 }} role="group" aria-label="Column widths">
          <span style={{ ...small, fontWeight: 600 }}>Column width</span>
          {sizer("projects", "Projects")}
          {sizer("files", "Files")}
          <button style={{ ...button(), padding: "3px 10px", fontSize: 12 }} onClick={resetCols}>Reset</button>
        </div>
      )}

      {!status.ready && (
        <div style={{ ...panel, padding: 16, color: "var(--text-secondary)", fontSize: 14 }}>
          {!status.enabled ? "The AI Coding Agent is switched off." : !status.configured ? "The AI Coding Agent is not set up yet. Ask your admin to connect the coding runner." : status.runner === "starting" ? "The coding agent is starting. This can take a few seconds, and this page will update by itself." : "The coding agent is not running right now. It is being started again; if this stays, ask your admin to check the coding runner."}
        </div>
      )}

      {status.enabled && status.configured && (
        <div ref={rowRef} style={{ display: "flex", gap: wide ? 0 : 16, flex: 1, minHeight: 0, flexWrap: wide ? "nowrap" : "wrap" }}>
          <aside style={{ ...panel, width: wide ? shown.projects : 230, flexShrink: 0, padding: 12, gap: 10 }}>
            <div style={{ fontWeight: 600, fontSize: 13, color: "var(--text-label)" }}>Projects</div>
            <div style={{ display: "flex", gap: 6 }}>
              <input style={field} placeholder="New project name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void create()} />
              <button style={button(true)} onClick={() => void create()} disabled={!name.trim()}>Add</button>
            </div>
            <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
              {projects.length === 0 && <span style={small}>No projects yet.</span>}
              {projects.map((p) => (
                <button key={p.id} onClick={() => choose(p.id)} style={{ ...button(), textAlign: "left", fontWeight: 500, borderColor: p.id === selected ? "var(--accent)" : "var(--border)" }}>
                  {p.name}<div style={small}>{p.runs} run{p.runs === 1 ? "" : "s"}</div>
                </button>
              ))}
            </div>
            {current && <button style={{ ...button(), marginTop: "auto" }} onClick={() => void remove()} disabled={running}>Forget this project</button>}
          </aside>
          {wide && divider("projects", "Projects width")}

          <section style={{ ...panel, ...(wide ? { flex: "1 1 0", minWidth: CHAT_MIN } : { flex: "1 1 340px" }), padding: 12, gap: 10 }}>
            {!current ? <span style={small}>Choose or add a project to start.</span> : (
              <>
                <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 12 }}>
                  {turns.length === 0 && <span style={small}>Tell the agent what to build, for example “a landing page for a dental clinic with a booking form”.</span>}
                  {turns.map((t) => (
                    <div key={t.id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <div style={{ alignSelf: "flex-end", maxWidth: "90%", background: "var(--accent)", color: "#fff", padding: "8px 12px", borderRadius: 12, fontSize: 14, whiteSpace: "pre-wrap" }}>{t.prompt}</div>
                      {t.queued ? <span style={small}>Waiting in line (position {t.queued})…</span> : null}
                      {t.steps.map((s, i) => (
                        <div key={i} style={{ fontSize: s.kind === "text" ? 14 : 12, whiteSpace: "pre-wrap", color: s.kind === "error" ? "#F87171" : s.kind === "tool" ? "var(--text-muted)" : "var(--text-primary)", fontFamily: s.kind === "tool" ? "ui-monospace, monospace" : undefined, paddingLeft: s.agent ? 10 : undefined, borderLeft: s.agent ? "2px solid var(--accent)" : undefined }}>{s.agent ? <b style={{ color: "var(--accent)", marginRight: 6 }}>{s.agent}</b> : null}{s.text}</div>
                      ))}
                      {t.running && !t.queued && <span style={small}>Working…</span>}
                      {!t.running && t.ok !== undefined && <span style={small}>{t.ok ? "Done" : "Stopped"}{t.metered ? ` · ${t.credits} credits` : ""}</span>}
                    </div>
                  ))}
                  <div ref={bottom} />
                </div>
                <textarea style={{ ...field, resize: "vertical", minHeight: 70 }} placeholder="What should the agent build or change?" value={prompt} maxLength={20000} onChange={(e) => setPrompt(e.target.value)} disabled={running} />
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <label style={{ ...small, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={plan} onChange={(e) => setPlan(e.target.checked)} disabled={running} /> Plan only (change nothing)</label>
                  <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
                    {running && <button style={button()} onClick={() => stop.current?.abort()}>Stop</button>}
                    <button style={button(true)} onClick={() => void send()} disabled={running || !prompt.trim() || !status.ready}>{running ? "Working…" : "Run"}</button>
                  </span>
                </div>
              </>
            )}
          </section>
          {wide && divider("files", "Files width")}

          <section style={{ ...panel, ...(wide ? { flex: "0 0 auto", width: shown.files, minWidth: 0 } : { flex: "1.2 1 380px" }), padding: 12, gap: 10 }}>
            {!current ? <span style={small}>The project's files appear here.</span> : (
              <>
                <div style={{ display: "flex", gap: 6 }}>
                  <button style={button(tab === "files")} onClick={() => setTab("files")}>Files</button>
                  <button style={button(tab === "preview")} onClick={() => void showPreview()}>Preview</button>
                  {status?.livePreview && <button style={button()} onClick={() => void openLive()}>Open live preview</button>}
                  {gh && !gh.connected && <button style={button()} onClick={() => void connectGithub()}>Connect GitHub</button>}
                  {gh?.connected && <>
                    <select style={{ ...field, width: 190 }} aria-label="Repository" value={repo} onChange={(e) => setRepo(e.target.value)}>
                      <option value="">{gh.repos.length ? "Choose a repository" : "No repositories yet"}</option>
                      {gh.repos.map((r) => <option key={r.name} value={r.name}>{r.name}</option>)}
                    </select>
                    <button style={button()} disabled={!repo} onClick={() => void pushGithub()}>Push to GitHub</button>
                    {gh.installUrl && <a style={{ ...small, alignSelf: "center" }} href={gh.installUrl} target="_blank" rel="noopener noreferrer">Add repositories</a>}
                    <button style={{ ...button(), fontSize: 11 }} onClick={() => void loadGithub()}>Refresh</button>
                  </>}
                  {notice && <span style={{ ...small, marginLeft: "auto", alignSelf: "center" }}>{notice}</span>}
                </div>
                {tab === "files" ? (
                  <div style={{ display: "flex", gap: 10, flex: 1, minHeight: 0 }}>
                    <div style={{ width: 170, overflowY: "auto", display: "flex", flexDirection: "column", gap: 2 }}>
                      {files.length === 0 && <span style={small}>No files yet.</span>}
                      {files.map((f) => (
                        <button key={f} onClick={() => void openFile(f)} style={{ ...button(), textAlign: "left", fontSize: 12, padding: "4px 8px", borderColor: f === openPath ? "var(--accent)" : "transparent", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={f}>{f}</button>
                      ))}
                    </div>
                    <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
                      {openPath ? (
                        <>
                          <textarea spellCheck={false} style={{ ...field, flex: 1, fontFamily: "ui-monospace, monospace", fontSize: 12, resize: "none", whiteSpace: "pre" }} value={draft} onChange={(e) => setDraft(e.target.value)} />
                          <button style={button(true)} onClick={() => void save()} disabled={!dirty || running}>Save {openPath}</button>
                        </>
                      ) : <span style={small}>Choose a file to read or edit it.</span>}
                    </div>
                  </div>
                ) : preview ? (
                  <iframe title="Preview" sandbox={PREVIEW_SANDBOX} srcDoc={preview} style={{ flex: 1, border: "1px solid var(--border)", borderRadius: 8, background: "#fff", minHeight: 300 }} />
                ) : <span style={small}>The preview shows index.html once the agent has made one.</span>}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
