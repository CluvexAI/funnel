"use client";

// The editor's Files tab: the pages and crawl files of the website, what the owner uploaded (in folders), download, upload and llms.txt.

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { EditorIcon } from "@/components/builder/editor-icons";
import type { FunnelDoc } from "@/components/builder/model";
import { uploadToStorage } from "@/lib/uploads/client";
import type { FilesPayload } from "@/lib/websites/files-view";
import { siteFiles } from "../site-media";
import { exportPages } from "./export-html";

/** Where pictures and videos the pages point at are listed, so they can be found and copied. */
const USED = "Used on pages";
type Item =
  | { kind: "folder"; key: string; name: string; path: string }
  | { kind: "file"; key: string; name: string; size: number | null; at: number; text?: string; url?: string; id?: string; publicUrl?: string };
type SortKey = "name" | "size" | "modified";

const sizeText = (n: number | null): string => (n === null ? "" : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const bytes = (s: string) => new TextEncoder().encode(s).length;
const kindOf = (file: File) => (file.type.startsWith("image/") && file.type !== "image/svg+xml" ? "image" : file.type.startsWith("video/") ? "video" : "file");
function saveBlob(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function FilesView({ siteId, doc, siteName }: { siteId: string; doc: FunnelDoc; siteName: string }) {
  const api = `/api/websites/${siteId}/files`;
  const [data, setData] = useState<FilesPayload | null>(null);
  const [trail, setTrail] = useState<string[]>([""]);
  const [at, setAt] = useState(0);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("name");
  const [list, setList] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const [uploadMenu, setUploadMenu] = useState(false);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [viewing, setViewing] = useState<{ name: string; text: string } | null>(null);
  const [llms, setLlms] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const folder = trail[at];

  useEffect(() => {
    fetch(api).then(async (r) => { const j = await r.json(); if (r.ok) setData(j as FilesPayload); else setNote({ text: j.error ?? "Could not load the files.", bad: true }); })
      .catch(() => setNote({ text: "Could not load the files.", bad: true }));
  }, [api]);

  /** One change on the server; returns its error, if any. */
  const send = useCallback(async (body: Record<string, unknown>): Promise<string | null> => {
    const res = await fetch(api, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as (FilesPayload & { error?: string }) | null;
    if (res?.ok && j) { setData(j); return null; }
    return j?.error ?? "Could not reach the server.";
  }, [api]);
  const act = async (body: Record<string, unknown>, ok = "") => { const e = await send(body); setNote(e ? { text: e, bad: true } : ok ? { text: ok } : null); return !e; };

  const upload = async (chosen: FileList | null) => {
    const files = [...(chosen ?? [])];
    const failed: string[] = [];
    for (const [i, file] of files.entries()) {
      setBusy(`Uploading ${i + 1} of ${files.length}…`);
      const inside = file.webkitRelativePath.split("/").slice(0, -1).join("/");
      const to = [folder === USED ? "" : folder, inside].filter(Boolean).join("/");
      const kind = kindOf(file);
      const sent = await uploadToStorage(file, { kind }).catch(() => ({ ok: false as const, error: "Upload failed." }));
      const error = sent.ok ? await send({ action: "add", url: sent.url, name: file.name, folder: to, size: file.size, type: file.type }) : sent.error;
      if (error) failed.push(`${file.name}: ${error}`);
    }
    setBusy("");
    if (files.length) setNote(failed.length ? { text: failed.slice(0, 3).join("  "), bad: true } : { text: `${files.length} file${files.length > 1 ? "s" : ""} uploaded.` });
  };

  const { pages, exportFailed } = useMemo(() => {
    if (!data) return { pages: [], exportFailed: false };
    try { return { pages: exportPages(doc, siteName, data.publicBase), exportFailed: false }; } catch (e) { console.error(e); return { pages: [], exportFailed: true }; }
  }, [doc, siteName, data]);

  const items = useMemo((): Item[] => {
    if (!data) return [];
    const live = (name: string) => (data.published ? `${data.publicBase}/${name}` : undefined);
    const textFile = (name: string, text: string, publicUrl?: string): Item => ({ kind: "file", key: `gen:${name}`, name, size: bytes(text), at: 0, text, publicUrl });
    const used = siteFiles(doc);
    const generated: Item[] = [
      ...pages.map((p) => textFile(p.name, p.content)),
      textFile("robots.txt", data.crawl.robots, live("robots.txt")),
      ...(data.crawl.sitemap ? [textFile("sitemap.xml", data.crawl.sitemap, live("sitemap.xml"))] : []),
      ...(data.llms !== null ? [textFile("llms.txt", data.llms, live("llms.txt"))] : []),
    ];
    const uploaded: Item[] = data.files.filter((f) => query || f.folder === folder).map((f) => ({ kind: "file", key: f.id, id: f.id, name: f.name, size: f.size, at: f.at, url: f.url }));
    const onPages: Item[] = used.map((url) => ({ kind: "file", key: `used:${url}`, name: url.split("?")[0].split("/").pop() || url, size: null, at: 0, url }));
    const folders: Item[] = [
      ...data.folders.filter((f) => (query ? true : f.split("/").slice(0, -1).join("/") === folder)).map((f): Item => ({ kind: "folder", key: `dir:${f}`, name: f.split("/").pop()!, path: f })),
      ...(folder === "" && used.length ? [{ kind: "folder", key: "used", name: USED, path: USED } as Item] : []),
    ];
    const here: Item[] = query ? [...folders, ...generated, ...uploaded] : folder === USED ? onPages : [...folders, ...(folder === "" ? generated : []), ...uploaded];
    const q = query.trim().toLowerCase();
    const by = (a: Item, b: Item): number => {
      if (a.kind === "folder" || b.kind === "folder") return a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "folder" ? -1 : 1;
      return sort === "size" ? (b.size ?? 0) - (a.size ?? 0) : sort === "modified" ? b.at - a.at : a.name.localeCompare(b.name);
    };
    return here.filter((i) => i.name.toLowerCase().includes(q)).sort(by);
  }, [data, pages, doc, folder, query, sort]);

  const open = (path: string) => { setTrail([...trail.slice(0, at + 1), path]); setAt(at + 1); setQuery(""); setMenu(null); };
  const download = (item: Item & { kind: "file" }) => {
    if (item.text !== undefined) saveBlob(new Blob([item.text], { type: "text/plain;charset=utf-8" }), item.name);
    else { const a = document.createElement("a"); a.href = item.id ? `${api}/${item.id}` : item.url!; a.download = item.name; if (!item.id) a.target = "_blank"; a.click(); }
  };
  const downloadAll = async () => {
    setBusy("Preparing the download…");
    const res = await fetch(`${api}/zip`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pages }) }).catch(() => null);
    setBusy("");
    if (!res?.ok) { setNote({ text: "The download could not be prepared.", bad: true }); return; }
    saveBlob(await res.blob(), `${siteName.replace(/[^\w-]+/g, "-").toLowerCase() || "website"}.zip`);
  };
  const newFolder = () => {
    const name = window.prompt("Folder name");
    if (name?.trim()) void act({ action: "folder", path: [folder === USED ? "" : folder, name.replace(/\//g, "-")].filter(Boolean).join("/") });
  };

  const actions = (item: Item): Array<[string, () => void]> => {
    if (item.kind === "folder") return [["Open", () => open(item.path)], ...(item.path === USED ? [] : [["Delete", () => void act({ action: "deleteFolder", path: item.path })] as [string, () => void]])];
    const out: Array<[string, () => void]> = [];
    if (item.name === "llms.txt" && item.text !== undefined) out.push(["Edit", () => setLlms(data!.llms)]);
    else if (item.text !== undefined) out.push(["View", () => setViewing({ name: item.name, text: item.text! })]);
    out.push(["Download", () => download(item)]);
    const address = item.publicUrl ?? (item.url ? new URL(item.url, window.location.origin).toString() : "");
    if (address) out.push(["Copy address", () => void navigator.clipboard?.writeText(address).then(() => setNote({ text: "Address copied." }))]);
    if (item.id) {
      out.push(["Rename", () => { const name = window.prompt("File name", item.name); if (name?.trim()) void act({ action: "rename", fileId: item.id, name }); }]);
      out.push(["Delete", () => { if (window.confirm(`Remove ${item.name} from this website's files?`)) void act({ action: "delete", fileId: item.id }, "Removed. Pages that already show it still do."); }]);
    }
    if (item.name === "llms.txt" && item.text !== undefined) out.push(["Delete", () => { if (window.confirm("Delete your llms.txt? The live site goes back to the automatic one.")) void act({ action: "llms-delete" }); }]);
    return out;
  };

  const thumb = (item: Item, height: number) => {
    if (item.kind === "file" && item.url && /\.(png|jpe?g|gif|webp|svg|avif)(\?|$)/i.test(item.url)) {
      // eslint-disable-next-line @next/next/no-img-element
      return <img src={item.url} alt="" style={{ width: "100%", height, objectFit: "cover", display: "block" }} />;
    }
    const colour = item.kind === "folder" ? "#f59e0b" : /\.(html|xml)$/i.test(item.name) ? "#22c55e" : "var(--text-muted)";
    return <span style={{ height, display: "grid", placeItems: "center", color: colour }}><EditorIcon name={item.kind === "folder" ? "folder" : /\.(html|xml)$/i.test(item.name) ? "code" : "file"} size={height > 40 ? 34 : 18} /></span>;
  };

  const card = (item: Item) => {
    const openItem = () => (item.kind === "folder" ? open(item.path) : actions(item)[0][1]());
    return (
      <div key={item.key} style={{ position: "relative", ...(list ? { display: "flex", alignItems: "center", borderBottom: "1px solid var(--border)" } : { border: "1px solid var(--border)", borderRadius: 10, background: "var(--bg-panel)" }) }}>
        <button type="button" onClick={openItem} style={{ flex: 1, minWidth: 0, border: "none", background: "none", padding: 0, cursor: "pointer", color: "var(--text-primary)", textAlign: "left", width: "100%", ...(list ? { display: "flex", alignItems: "center", gap: 12 } : {}) }}>
          <span style={{ display: "block", width: list ? 40 : "100%", background: "var(--bg-elevated)", overflow: "hidden", borderRadius: list ? 6 : "10px 10px 0 0" }}>{thumb(item, list ? 32 : 150)}</span>
          <span style={{ display: "block", flex: 1, minWidth: 0, padding: "8px 10px" }}>
            <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 600 }}>{item.name}</span>
            <span style={muted}>{item.kind === "folder" ? "Folder" : sizeText(item.size) || "Picture or video"}</span>
          </span>
        </button>
        <button type="button" aria-label={`Actions for ${item.name}`} aria-expanded={menu === item.key} onClick={() => setMenu(menu === item.key ? null : item.key)} style={{ ...square, ...(list ? {} : { position: "absolute", top: 6, right: 6 }) }}><EditorIcon name="more" size={15} /></button>
        {menu === item.key && (
          <div role="menu" style={{ ...popup, top: 40, right: 6 }}>
            {actions(item).map(([label, run]) => <button key={label} type="button" role="menuitem" onClick={() => { setMenu(null); run(); }} style={{ ...menuItem, color: label === "Delete" ? "var(--red-400)" : "var(--text-primary)" }}>{label}</button>)}
          </div>
        )}
      </div>
    );
  };

  const crumbs = folder ? folder.split("/") : [];
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: "var(--bg-base)", color: "var(--text-primary)", fontSize: "0.82rem" }}>
      <div style={{ padding: "8px 10px", borderBottom: "1px solid var(--border)", background: "var(--bg-panel)" }}>
        <input className="input" type="search" aria-label="Search files" placeholder="Search files…" value={query} onChange={(e) => setQuery(e.target.value)} style={{ width: 300, maxWidth: "100%" }} />
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "10px 14px", borderBottom: "1px solid var(--border)" }}>
        <button type="button" aria-label="Back" disabled={at === 0} onClick={() => setAt(at - 1)} style={{ ...square, opacity: at === 0 ? 0.4 : 1 }}>←</button>
        <button type="button" aria-label="Forward" disabled={at >= trail.length - 1} onClick={() => setAt(at + 1)} style={{ ...square, opacity: at >= trail.length - 1 ? 0.4 : 1 }}>→</button>
        <nav aria-label="Folder" style={{ display: "flex", alignItems: "center", gap: 4, flex: 1, minWidth: 120 }}>
          <button type="button" onClick={() => open("")} style={{ ...outline, fontWeight: 700 }}>All files</button>
          {crumbs.map((c, i) => <button key={i} type="button" onClick={() => open(crumbs.slice(0, i + 1).join("/"))} style={{ ...outline, border: "none" }}>/ {c}</button>)}
        </nav>
        {data && data.llms === null && <button type="button" onClick={() => setLlms(data.crawl.llmsSuggested)} style={outline}><EditorIcon name="sparkle" size={14} /> Create llms.txt</button>}
        <button type="button" onClick={() => void downloadAll()} disabled={!data || !!busy} style={outline}>↓ Download all</button>
        <span style={{ position: "relative" }}>
          <button type="button" aria-haspopup="menu" aria-expanded={uploadMenu} onClick={() => setUploadMenu(!uploadMenu)} disabled={!data || !!busy} style={outline}><EditorIcon name="up" size={14} /> Upload ▾</button>
          {uploadMenu && (
            <div role="menu" style={{ ...popup, top: 36, right: 0 }}>
              <button type="button" role="menuitem" style={menuItem} onClick={() => { setUploadMenu(false); fileInput.current?.click(); }}>Files</button>
              <button type="button" role="menuitem" style={menuItem} onClick={() => { setUploadMenu(false); folderInput.current?.click(); }}>Folder</button>
            </div>
          )}
        </span>
        <button type="button" aria-label="New folder" title="New folder" onClick={newFolder} disabled={!data} style={square}><EditorIcon name="plus" size={15} /></button>
        <select className="input" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} style={{ width: "auto" }}>
          <option value="name">Sort: Name</option>
          <option value="size">Sort: Size</option>
          <option value="modified">Sort: Last modified</option>
        </select>
        <span style={{ display: "inline-flex", border: "1px solid var(--border)", borderRadius: 8, padding: 2 }}>
          {([["Grid view", false, "layout"], ["List view", true, "layers"]] as const).map(([label, value, icon]) => <button key={label} type="button" aria-label={label} aria-pressed={list === value} onClick={() => setList(value)} style={{ ...square, border: "none", background: list === value ? "var(--bg-elevated)" : "transparent" }}><EditorIcon name={icon} size={15} /></button>)}
        </span>
        <input ref={fileInput} type="file" multiple hidden onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
        <input ref={folderInput} type="file" multiple hidden {...{ webkitdirectory: "" }} onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
      </div>
      {(busy || note) && <p role="status" style={{ margin: 0, padding: "8px 14px", color: busy ? "var(--text-muted)" : note!.bad ? "var(--red-400)" : "#22c55e" }}>{busy || note!.text}</p>}
      {exportFailed && <p role="alert" style={{ margin: 0, padding: "8px 14px", color: "var(--red-400)" }}>The page files (index.html) could not be built, so they are not listed or included in Download all.</p>}
      <div style={{ flex: 1, overflow: "auto", padding: 14 }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (data) void upload(e.dataTransfer.files); }}>
        {!data ? <p style={muted}>Loading files…</p> : items.length === 0 ? <p style={muted}>{query ? "No file matches your search." : "This folder is empty. Upload files, or drop them here."}</p> : (
          <div style={list ? { display: "block" } : { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 14 }}>{items.map(card)}</div>
        )}
        {data && !data.published && <p style={{ ...muted, marginTop: 14 }}>This website is a draft: these files are not public until you publish.</p>}
      </div>

      {(viewing || llms !== null) && (
        <div role="dialog" aria-modal="true" aria-label={viewing ? viewing.name : "llms.txt"} style={{ position: "fixed", inset: 0, zIndex: 95, background: "rgba(0,0,0,0.6)", display: "grid", placeItems: "center", padding: 20 }}>
          <div style={{ width: "min(760px, 100%)", background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 12, padding: 16 }}>
            <strong>{viewing ? viewing.name : "llms.txt"}</strong>
            {!viewing && <p style={muted}>A plain-text summary of your site for AI assistants. It is filled in from your pages: edit it freely. Your live site serves exactly what you save.</p>}
            <textarea className="input" aria-label={viewing ? viewing.name : "llms.txt content"} readOnly={!!viewing} value={viewing ? viewing.text : llms!} onChange={(e) => setLlms(e.target.value)} rows={18} spellCheck={false} style={{ width: "100%", boxSizing: "border-box", fontFamily: "monospace", fontSize: "0.76rem", resize: "vertical", marginTop: 8 }} />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 10 }}>
              {!viewing && <button type="button" style={{ ...outline, marginRight: "auto" }} onClick={() => setLlms(data!.crawl.llmsSuggested)}>Fill from my pages</button>}
              <button type="button" className="btn btn-secondary" onClick={() => { setViewing(null); setLlms(null); }}>{viewing ? "Close" : "Cancel"}</button>
              {!viewing && <button type="button" className="btn btn-primary" onClick={() => void act({ action: "llms", content: llms }, "llms.txt saved.").then((ok) => ok && setLlms(null))}>Save llms.txt</button>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const muted: CSSProperties = { color: "var(--text-muted)", fontSize: "0.72rem" };
const outline: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 12px", borderRadius: 8, border: "1px solid var(--border)", background: "transparent", color: "var(--text-primary)", cursor: "pointer", fontSize: "0.78rem" };
const square: CSSProperties = { display: "inline-grid", placeItems: "center", width: 30, height: 30, borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-panel)", color: "var(--text-primary)", cursor: "pointer" };
const popup: CSSProperties = { position: "absolute", zIndex: 20, minWidth: 150, padding: 4, background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 8, boxShadow: "0 8px 24px rgba(0,0,0,0.35)" };
const menuItem: CSSProperties = { display: "block", width: "100%", textAlign: "left", padding: "7px 10px", border: "none", background: "none", borderRadius: 6, cursor: "pointer", color: "var(--text-primary)", fontSize: "0.78rem" };
