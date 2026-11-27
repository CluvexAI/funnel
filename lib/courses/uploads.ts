// Cleanup of uploaded course videos / files that no lesson uses any more (server-only).
import { readdirSync, readFileSync, unlinkSync } from "node:fs";
import path from "node:path";
import { docsMention } from "@/lib/insforge/doc-store";
import { mayDeleteUpload } from "@/lib/uploads/owners";
import { removeUpload } from "@/lib/uploads/storage";
import { currentWorkspace } from "@/lib/workspace-context";
import { allLessons, type Course } from "./shared";

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** File names of /api/uploads/<file> videos and downloadable files used by a course's lessons. */
export function uploadedVideos(c: Pick<Course, "sections" | "looseLessons">): Set<string> {
  const out = new Set<string>();
  for (const l of allLessons(c)) {
    for (const url of [l.videoUrl, l.fileUrl]) {
      const m = (url ?? "").trim().match(/^\/api\/uploads\/([^/?#]+)$/);
      if (m && NAME.test(m[1]) && !m[1].includes("..")) out.add(m[1]);
    }
  }
  return out;
}

/** True when any JSON store under .data still mentions the file (another course, portal, webinar…). */
function stillReferenced(name: string): boolean {
  // Stores now live in InsForge (in-memory copy), so check there too — the .data files may be stale or absent.
  if (docsMention(name)) return true;
  const dir = path.join(/*turbopackIgnore: true*/ process.cwd(), ".data");
  let files: string[] = [];
  try { files = readdirSync(/*turbopackIgnore: true*/ dir).filter((f) => f.endsWith(".json")); } catch { return false; }
  return files.some((f) => { try { return readFileSync(path.join(/*turbopackIgnore: true*/ dir, f), "utf8").includes(name); } catch { return false; } });
}

/**
 * Deletes the uploaded files that `before` used but `after` doesn't, unless something else still references them.
 * Call AFTER the store has been updated. Never throws — a leftover file is harmless.
 */
export function removeOrphanedVideos(before: Set<string>, after: Set<string>): string[] {
  const removed: string[] = [];
  for (const name of before) {
    if (after.has(name) || stillReferenced(name) || !mayDeleteUpload(name, currentWorkspace())) continue; // only the owning workspace deletes a file
    try { unlinkSync(path.join(process.cwd(), "uploads", name)); removed.push(name); } catch { /* already gone */ }
    void removeUpload(name); // also delete the copy in storage, if any
  }
  return removed;
}
