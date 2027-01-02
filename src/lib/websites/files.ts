// A website's own files (the editor's Files tab): what the owner uploaded, sorted into folders, and the llms.txt they wrote. The bytes live in the
// platform's upload store; this keeps the list. Removing a file here only takes it off the list, because a page may still show it.

import { randomBytes } from "node:crypto";
import { mayDeleteUpload } from "@/lib/uploads/owners";
import { currentWorkspace } from "@/lib/workspace-context";
import type { SiteFile } from "./file-types";
import { getSite, updateSite, type WebsiteRecord } from "./store";

export const MAX_FILES = 500, MAX_FOLDERS = 100, MAX_LLMS = 100_000;

/** A file or folder name: no path characters, no control characters, no leading dots. */
export const cleanName = (v: unknown): string => (typeof v === "string" ? v.replace(/[\\/<>:"|?*\u0000-\u001f]/g, "").replace(/^[.\s]+/, "").trim().slice(0, 120) : "");
/** "a/b/c", at most five levels, each part a clean name. */
export const cleanFolder = (v: unknown): string => (typeof v === "string" ? v.split("/").map((p) => cleanName(p).slice(0, 60)).filter(Boolean).slice(0, 5).join("/") : "");
/** Every folder on the way to this one: "a/b" gives "a" and "a/b". */
const ancestors = (path: string): string[] => path ? path.split("/").map((_, i, all) => all.slice(0, i + 1).join("/")) : [];

export const uploadName = (url: unknown): string | null => /^\/api\/uploads\/((?!dp-)[A-Za-z0-9][A-Za-z0-9._-]*)$/.exec(typeof url === "string" ? url : "")?.[1] ?? null;

export const filesOf = (s: WebsiteRecord): { files: SiteFile[]; folders: string[] } => ({ files: s.files ?? [], folders: s.folders ?? [] });

export type FileAction =
  | { action: "add"; url?: unknown; name?: unknown; folder?: unknown; size?: unknown; type?: unknown }
  | { action: "folder" | "deleteFolder"; path?: unknown }
  | { action: "rename"; fileId?: unknown; name?: unknown }
  | { action: "delete"; fileId?: unknown }
  | { action: "llms"; content?: unknown }
  | { action: "llms-delete" };

/** Applies one change. Returns an error sentence, or null when it was done. */
export function applyFileAction(id: string, req: FileAction, now = Date.now()): string | null {
  const site = getSite(id);
  if (!site) return "Website not found.";
  const { files, folders } = filesOf(site);
  const withFolders = (path: string): string[] => [...new Set([...folders, ...ancestors(path)])];

  switch (req.action) {
    case "add": {
      const stored = uploadName(req.url);
      // Only a file this account uploaded itself.
      if (!stored || !mayDeleteUpload(stored, currentWorkspace())) return "That upload could not be found.";
      if (files.length >= MAX_FILES) return `A website can hold ${MAX_FILES} files. Remove some first.`;
      const folder = cleanFolder(req.folder);
      const next = withFolders(folder);
      if (next.length > MAX_FOLDERS) return `A website can hold ${MAX_FOLDERS} folders.`;
      const file: SiteFile = { id: `f_${randomBytes(6).toString("hex")}`, name: cleanName(req.name) || stored, folder, url: String(req.url), size: Math.max(0, Math.round(Number(req.size) || 0)), type: String(req.type ?? "").slice(0, 100), at: now };
      updateSite(id, { files: [...files, file], folders: next });
      return null;
    }
    case "folder": {
      const path = cleanFolder(req.path);
      if (!path) return "Give the folder a name.";
      const next = withFolders(path);
      if (next.length > MAX_FOLDERS) return `A website can hold ${MAX_FOLDERS} folders.`;
      updateSite(id, { folders: next });
      return null;
    }
    case "deleteFolder": {
      const path = cleanFolder(req.path);
      if (files.some((f) => f.folder === path || f.folder.startsWith(`${path}/`)) || folders.some((f) => f.startsWith(`${path}/`))) return "Empty the folder before deleting it.";
      updateSite(id, { folders: folders.filter((f) => f !== path) });
      return null;
    }
    case "rename": {
      const name = cleanName(req.name);
      if (!name) return "Give the file a name.";
      if (!files.some((f) => f.id === req.fileId)) return "That file is no longer here.";
      updateSite(id, { files: files.map((f) => (f.id === req.fileId ? { ...f, name } : f)) });
      return null;
    }
    case "delete":
      updateSite(id, { files: files.filter((f) => f.id !== req.fileId) });
      return null;
    case "llms": {
      const content = typeof req.content === "string" ? req.content.replace(/\r\n/g, "\n") : "";
      if (!content.trim()) return "llms.txt can't be empty.";
      if (content.length > MAX_LLMS) return "llms.txt is too long.";
      updateSite(id, { llms: content });
      return null;
    }
    case "llms-delete":
      updateSite(id, { llms: undefined });
      return null;
    default:
      return "Unknown action.";
  }
}
