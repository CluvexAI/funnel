// Typed fetch helpers for /api/thumbnails.

import type { ThumbnailProject } from "@/lib/thumbnails/types";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string; status: number; code: string };

export async function api<T>(url: string, method = "GET", body?: unknown): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, { method, cache: "no-store", headers: body !== undefined ? { "Content-Type": "application/json" } : undefined, body: body !== undefined ? JSON.stringify(body) : undefined });
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; code?: string } & Record<string, unknown>;
    if (!res.ok || j.ok === false) return { ok: false, error: j.error ?? "Something went wrong.", status: res.status, code: j.code ?? "error" };
    return { ok: true, data: j as T };
  } catch {
    return { ok: false, error: "Could not reach the server.", status: 0, code: "network" };
  }
}

export interface ListData { projects: ThumbnailProject[]; count: number; limit: number | null; canCreate: boolean; blockedReason: string; credits: number | null; price: number; model: boolean; aiImages: boolean }
export interface ProjectData { project: ThumbnailProject; engine?: "model" | "rules"; fallbacks?: number; charged?: number }
export interface VideoChoice { id: string; title: string; thumb: string; publishedAt: string }
export interface ChannelChoice { id: string; name: string; needsReconnect: boolean }

/** Saves a downloaded file from a URL (an /api/uploads/ image). */
export function saveFromUrl(url: string, filename: string): void {
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
}

export async function downloadZip(id: string, variantIds: string[], pack: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetch(`/api/thumbnails/${id}/zip`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ variantIds, pack }) });
    if (!res.ok) { const j = (await res.json().catch(() => ({}))) as { error?: string }; return { ok: false, error: j.error ?? "The files could not be made." }; }
    const url = URL.createObjectURL(await res.blob());
    saveFromUrl(url, pack ? "ab-pack.zip" : "thumbnails.zip");
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return { ok: true };
  } catch { return { ok: false, error: "Could not reach the server." }; }
}
