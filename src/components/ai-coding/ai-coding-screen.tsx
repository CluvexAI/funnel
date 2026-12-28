"use client";

// AI Coding Agent: projects on the left, the conversation with the agent in the middle, the project's files, an editor and
// a live preview on the right. Everything goes through /api/ai-coding/*; the browser never talks to the coding runner and
// never sees its address, keys or the server's folders.

import { useCallback, useEffect, useRef, useState } from "react";
import { assetRefs, buildPreview, dataUri, localRefs, PREVIEW_SANDBOX } from "@/lib/ai-coding/preview";
import { McpServers } from "./mcp-servers";
import { CHAT_MIN, DEFAULT_COLUMNS, STEP, STORAGE_KEY, WIDE_ROW, fitColumns, parseColumns, resize, type Column, type Columns } from "@/lib/ai-coding/columns";

interface Status { enabled: boolean; configured: boolean; ready: boolean; runner?: "up" | "starting" | "down"; models?: string[]; queued: number; pricePerRun: number; balance: number | null; maxProjects: number; livePreview?: boolean; github?: boolean; userMcp?: boolean }
interface Proj { id: string; name: string; kind?: string; updatedAt: number; runs: number; credits: number; canResume: boolean }
interface KindInfo { key: string; label: string; blurb: string }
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

const panel: React.CSSProperties = { background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 16, display: "flex", flexDirection: "column", minHeight: 0 };
const small: React.CSSProperties = { fontSize: 12, color: "var(--text-muted)" };
const button = (primary = false): React.CSSProperties => ({ padding: "7px 12px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer", border: primary ? "none" : "1px solid var(--border)", background: primary ? "var(--accent)" : "transparent", color: primary ? "#fff" : "var(--text-primary)" });
const DIVIDER = 16; // the grab strip between two columns
const sizeButton: React.CSSProperties = { width: 24, height: 24, padding: 0, borderRadius: 6, fontSize: 14, lineHeight: 1, fontWeight: 700, cursor: "pointer", border: "1px solid var(--border)", background: "transparent", color: "var(--text-primary)" };
const pill = (primary = false): React.CSSProperties => ({ ...button(primary), borderRadius: 999 });
const warning: React.CSSProperties = { padding: "10px 14px", borderRadius: 12, fontSize: 13, color: "var(--text-primary)", background: "color-mix(in srgb, #F59E0B 14%, transparent)", border: "1px solid color-mix(in srgb, #F59E0B 30%, transparent)" };
const chipSelect: React.CSSProperties = { padding: "5px 10px", borderRadius: 999, border: "1px solid var(--border)", background: "var(--bg-panel)", color: "var(--text-primary)", fontSize: 12, cursor: "pointer", maxWidth: 170 };
const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
const ATTACH_MAX_FILES = 5;
const ATTACH_MAX_BYTES = 200_000;
const TEXT_FILE = /\.(txt|md|markdown|json|csv|tsv|html?|css|scss|js|jsx|ts|tsx|mjs|cjs|svg|xml|ya?ml|toml|ini|sql|py|rb|go|rs|java|php|sh)$/i;
/** "claude-sonnet-5-6" -> "Sonnet 5.6" */
const modelName = (id: string): string => { const m = /^claude-([a-z]+)-(\d+)-(\d+)$/.exec(id); return m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}.${m[3]}` : id; };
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
  const [adding, setAdding] = useState(false);
  const [kinds, setKinds] = useState<KindInfo[]>([]);
  const [kind, setKind] = useState("blank");
  const [createError, setCreateError] = useState("");
  const [model, setModel] = useState(""); // "" = the default model (the first the admin allows)
  const [effort, setEffort] = useState(1); // index into EFFORTS; 1 = medium, the default (sent only when changed)
  const [menu, setMenu] = useState<"" | "model" | "attach">("");
  const [attached, setAttached] = useState<{ name: string; path: string }[]>([]);
  const [uploading, setUploading] = useState(0);
  const fileInput = useRef<HTMLInputElement | null>(null);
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
    if (r.ok) { setProjects(r.projects as Proj[]); if (Array.isArray(r.kinds)) setKinds(r.kinds as KindInfo[]); }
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
    const r = await call("/api/ai-coding/projects", { method: "POST", body: JSON.stringify({ name: title, ...(kind !== "blank" ? { kind } : {}) }) });
    if (!r.ok) return setCreateError(String(r.error ?? "Could not add the project."));
    setName(""); setKind("blank"); setNotice(""); setCreateError(""); setAdding(false);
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

  // The agent forgets the conversation so far; the project's files stay.
  const newSession = async () => {
    if (!selected || running) return;
    const r = await call(`/api/ai-coding/projects/${selected}`, { method: "PATCH", body: JSON.stringify({ newSession: true }) });
    if (!r.ok) return setNotice(String(r.error ?? "Could not start a new session."));
    setTurns([]);
    setNotice("New session: the agent starts fresh and does not remember earlier runs. The project's files are kept.");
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

  // The "+" button: text files go into the project's attachments folder, and the next request tells the agent where they are.
  const attach = async (picked: File[]) => {
    if (!selected || !picked.length) return;
    const room = ATTACH_MAX_FILES - attached.length;
    if (room <= 0) return setNotice(`You can attach up to ${ATTACH_MAX_FILES} files to one request.`);
    setMenu(""); setUploading((n) => n + 1);
    const done: { name: string; path: string }[] = [];
    const skipped: string[] = [];
    for (const file of picked.slice(0, room)) {
      const safe = file.name.replace(/[^A-Za-z0-9._-]/g, "-").replace(/^[.-]+/, "").slice(0, 80);
      if (!safe || !TEXT_FILE.test(safe)) { skipped.push(`${file.name} (text files only)`); continue; }
      if (file.size > ATTACH_MAX_BYTES) { skipped.push(`${file.name} (over 200 KB)`); continue; }
      const path = `attachments/${safe}`;
      const r = await call(`/api/ai-coding/projects/${selected}/file`, { method: "PUT", body: JSON.stringify({ path, content: await file.text(), expected: null }) });
      if (r.ok) done.push({ name: file.name, path }); else skipped.push(`${file.name} (${String(r.error ?? "not saved")})`);
    }
    if (picked.length > room) skipped.push(`${picked.length - room} more (limit ${ATTACH_MAX_FILES})`);
    setAttached((all) => [...all.filter((f) => !done.some((d) => d.path === f.path)), ...done]);
    setUploading((n) => n - 1);
    setNotice(skipped.length ? `Not attached: ${skipped.join("; ")}` : "");
    if (done.length) await loadFiles(selected);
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
    setPrompt(""); setNotice(""); setRunning(true); setMenu(""); setAttached([]);
    setTurns((all) => [...all, { id, prompt: text, steps: [], running: true }]);
    const controller = new AbortController();
    stop.current = controller;
    let changed = false;
    try {
      const res = await fetch(`/api/ai-coding/projects/${selected}/run`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt: attached.length ? `${text}\n\nFiles I attached (already in the project): ${attached.map((f) => f.path).join(", ")}` : text, mode: plan ? "plan" : "edit", ...(model ? { model } : {}), ...(effort !== 1 ? { effort: EFFORTS[effort] } : {}) }), signal: controller.signal });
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

  const runnerNote = status.runner === "starting"
    ? "The coding agent is starting. This can take a few seconds, and this page will update by itself."
    : "The coding agent is not running right now. It is being started again; if this stays, ask your admin to check the coding runner.";
  const lockedNote = !status.ready ? "Send is locked until the coding agent is running." : !current ? "Send is locked until you choose or add a project." : "";
  const canSend = !!current && status.ready && !running && uploading === 0 && !!prompt.trim();
  const hint = (text: string) => <div style={{ margin: "auto", maxWidth: 440, textAlign: "center", color: "var(--text-muted)", fontSize: 14, lineHeight: 1.5 }}>{text}</div>;

  return (
    <div style={{ padding: 24, display: "flex", flexDirection: "column", gap: 16, height: "calc(100vh - 56px)", boxSizing: "border-box" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        {wide && status.enabled && status.configured && (
          <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }} role="group" aria-label="Column widths">
            <span style={{ ...small, fontWeight: 600 }}>Column width</span>
            {sizer("projects", "Projects")}
            {sizer("files", "Files")}
            <button style={{ ...pill(), padding: "3px 10px", fontSize: 12 }} onClick={resetCols}>Reset</button>
          </div>
        )}
        <span style={{ marginLeft: "auto", ...small }}>
          {status.balance === null ? <>Company account: not metered · <a href="/control/ruflo" style={{ color: "var(--accent)" }}>Connect Claude Code</a></> : `${status.balance} credits · a run holds ${status.pricePerRun} and returns what it does not use`}
        </span>
      </div>

      {(!status.enabled || !status.configured) && (
        <div style={{ ...panel, padding: 16, color: "var(--text-secondary)", fontSize: 14 }}>
          {!status.enabled ? "The AI Coding Agent is switched off." : "The AI Coding Agent is not set up yet. Ask your admin to connect the coding runner."}
        </div>
      )}

      {status.enabled && status.configured && (
        <div ref={rowRef} style={{ display: "flex", gap: wide ? 0 : 16, flex: 1, minHeight: 0, flexWrap: wide ? "nowrap" : "wrap" }}>
          <aside style={{ ...panel, width: wide ? shown.projects : 230, flexShrink: 0, padding: 14, gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <span style={{ fontWeight: 700, fontSize: 14, color: "var(--text-primary)" }}>Projects</span>
              <button style={{ ...pill(), padding: "5px 12px", fontSize: 12 }} onClick={() => { setAdding((v) => !v); setCreateError(""); }} aria-expanded={adding}>{adding ? "Cancel" : "New project"}</button>
            </div>
            {(adding || projects.length === 0) && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {kinds.length > 1 && (
                  <>
                    <select style={field} aria-label="Kind of project" value={kind} onChange={(e) => setKind(e.target.value)}>
                      {kinds.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
                    </select>
                    <span style={small}>{kinds.find((k) => k.key === kind)?.blurb}</span>
                  </>
                )}
                <div style={{ display: "flex", gap: 6 }}>
                <input style={field} placeholder="New project name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void create()} />
                <button style={pill(true)} onClick={() => void create()} disabled={!name.trim()}>Add</button>
                </div>
                {createError && <span role="alert" style={{ ...small, color: "var(--red-400)" }}>{createError}</span>}
              </div>
            )}
            <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
              {projects.length === 0 && <span style={small}>No projects yet.</span>}
              {projects.map((p) => {
                const on = p.id === selected;
                return (
                  <button key={p.id} onClick={() => choose(p.id)} aria-current={on} style={{ textAlign: "left", padding: "9px 12px", borderRadius: 12, cursor: "pointer", color: "var(--text-primary)", fontSize: 14, fontWeight: 600, background: on ? "color-mix(in srgb, var(--accent) 14%, transparent)" : "transparent", border: `1px solid ${on ? "color-mix(in srgb, var(--accent) 45%, transparent)" : "transparent"}` }}>
                    {p.name}<div style={{ ...small, fontWeight: 400 }}>{p.kind && p.kind !== "blank" ? `${kinds.find((k) => k.key === p.kind)?.label ?? p.kind} · ` : ""}{p.runs} run{p.runs === 1 ? "" : "s"}</div>
                  </button>
                );
              })}
            </div>
            {status.userMcp && <McpServers max={5} />}
            {current && <button style={{ ...pill(), marginTop: "auto" }} onClick={() => void remove()} disabled={running}>Forget this project</button>}
          </aside>
          {wide && divider("projects", "Projects width")}

          <section style={{ ...panel, ...(wide ? { flex: "1 1 0", minWidth: CHAT_MIN } : { flex: "1 1 340px" }), padding: 0, gap: 0, overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "16px 22px 8px" }}>
              <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: "var(--text-primary)" }}>Coding Agent</h1>
              <button style={{ ...pill(), padding: "6px 14px", fontSize: 13 }} onClick={() => void newSession()} disabled={!current || running} title="The agent forgets the conversation so far. The project's files are kept.">New session</button>
            </div>
            {!status.ready && <div role="status" style={{ ...warning, margin: "4px 22px 0" }}>{runnerNote}</div>}
            <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 12, padding: "12px 22px" }}>
              {!current ? hint("Add or choose a project, then describe what to build.") : turns.length === 0 ? hint("Describe a coding task. The agent works only inside its project folder. For example: “a landing page for a dental clinic with a booking form”.") : null}
              {turns.map((t) => (
                <div key={t.id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ alignSelf: "flex-end", maxWidth: "90%", background: "var(--accent)", color: "#fff", padding: "8px 14px", borderRadius: 16, fontSize: 14, whiteSpace: "pre-wrap" }}>{t.prompt}</div>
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
            <div style={{ padding: "0 22px 18px", display: "flex", flexDirection: "column", gap: 8 }}>
              {lockedNote && <div style={warning}>{lockedNote}</div>}
              <div style={{ position: "relative", border: "1.5px solid var(--accent)", borderRadius: 18, padding: "12px 14px 10px", background: "var(--bg-panel)", display: "flex", flexDirection: "column", gap: 8 }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void attach(Array.from(e.dataTransfer.files)); }}>
                {menu === "model" && (
                  <div role="dialog" aria-label="Model and effort" style={{ position: "absolute", bottom: "100%", left: 0, marginBottom: 8, width: "min(100%, 340px)", boxSizing: "border-box", padding: 8, borderRadius: 14, border: "1px solid var(--border)", background: "var(--bg-panel)", boxShadow: "0 10px 30px rgba(0,0,0,0.25)", zIndex: 5 }}>
                    <div style={{ ...small, padding: "4px 8px" }}>Select a model</div>
                    {["", ...(status.models ?? [])].map((m) => (
                      <button key={m || "default"} onClick={() => { setModel(m); setMenu(""); }} style={{ display: "flex", width: "100%", justifyContent: "space-between", alignItems: "center", textAlign: "left", padding: "7px 8px", borderRadius: 8, border: "none", cursor: "pointer", color: "var(--text-primary)", fontSize: 13, background: m === model ? "color-mix(in srgb, var(--accent) 14%, transparent)" : "transparent" }}>
                        <span>{m ? modelName(m) : "Default (recommended)"}{!m && status.models?.[0] ? <span style={{ ...small, display: "block" }}>{modelName(status.models[0])}, the model your admin chose</span> : null}</span>
                        {m === model && <span aria-hidden>✓</span>}
                      </button>
                    ))}
                    <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 6, padding: "8px 8px 2px", borderTop: "1px solid var(--border)", fontSize: 13, color: "var(--text-primary)" }}>
                      <span>Effort <span style={{ ...small, textTransform: "capitalize" }}>({EFFORTS[effort]})</span></span>
                      <input type="range" min={0} max={EFFORTS.length - 1} value={effort} aria-label="Effort" onChange={(e) => setEffort(Number(e.target.value))} />
                    </label>
                  </div>
                )}
                {(attached.length > 0 || uploading > 0) && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, fontSize: 12 }}>
                    {attached.map((f) => (
                      <span key={f.path} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 8px", borderRadius: 8, border: "1px solid var(--border)", color: "var(--text-primary)" }}>
                        📎 {f.name}
                        <button aria-label={`Remove ${f.name}`} style={{ border: "none", background: "transparent", color: "var(--text-muted)", cursor: "pointer", padding: 0 }} onClick={() => setAttached((all) => all.filter((x) => x.path !== f.path))}>✕</button>
                      </span>
                    ))}
                    {uploading > 0 && <span style={small}>Uploading…</span>}
                  </div>
                )}
                <textarea
                  aria-label="Ask the coding agent"
                  rows={2}
                  style={{ width: "100%", boxSizing: "border-box", resize: "none", border: "none", outline: "none", background: "transparent", color: "var(--text-primary)", fontSize: 14, fontFamily: "inherit", padding: 0 }}
                  placeholder="Ask the coding agent…  (Enter to send, Shift+Enter for a new line)"
                  value={prompt}
                  maxLength={20000}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (canSend) void send(); } }}
                  disabled={running}
                />
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <input ref={fileInput} type="file" multiple hidden onChange={(e) => { void attach(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
                  <button aria-label="Attach files" title="Attach text files to this request" style={{ ...pill(), width: 30, height: 30, padding: 0, fontSize: 18, lineHeight: 1 }} disabled={!current || running} onClick={() => fileInput.current?.click()}>+</button>
                  <button aria-label="Model and effort" aria-expanded={menu === "model"} style={{ ...chipSelect, maxWidth: 230, whiteSpace: "nowrap" }} disabled={running} onClick={() => setMenu(menu === "model" ? "" : "model")}>
                    {model ? modelName(model) : "Default"} <span style={{ color: "var(--text-muted)", textTransform: "capitalize" }}>{EFFORTS[effort]}</span>
                  </button>
                  <select style={chipSelect} aria-label="Mode" value={plan ? "plan" : "edit"} onChange={(e) => setPlan(e.target.value === "plan")} disabled={running}>
                    <option value="edit">Auto edit</option>
                    <option value="plan">Plan only (change nothing)</option>
                  </select>
                  <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
                    {running && <button style={pill()} onClick={() => stop.current?.abort()}>Stop</button>}
                    <button style={{ ...pill(true), padding: "7px 20px", opacity: canSend ? 1 : 0.5 }} onClick={() => void send()} disabled={!canSend}>{running ? "Working…" : "Send"}</button>
                  </span>
                </div>
              </div>
            </div>
          </section>
          {wide && divider("files", "Files width")}

          <section style={{ ...panel, ...(wide ? { flex: "0 0 auto", width: shown.files, minWidth: 0 } : { flex: "1.2 1 380px" }), padding: 12, gap: 10 }}>
            {!current ? <span style={small}>The project's files appear here.</span> : (
              <>
                <div style={{ display: "flex", gap: 6 }}>
                  <button style={pill(tab === "files")} onClick={() => setTab("files")}>Files</button>
                  <button style={pill(tab === "preview")} onClick={() => void showPreview()}>Preview</button>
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
