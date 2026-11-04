// Content Studio — API client. Thin fetch wrapper over /api/content-studio/[portalId]/*.

import type {
  BrandProfile,
  ConnectionView,
  ContentIdea,
  CsSettings,
  MediaAsset,
  PostVariant,
  PublishJobView,
  StudioSnapshot,
} from "./types";

export class CsApiError extends Error {
  code: string;
  status: number;
  constructor(message: string, code: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  let payload: Record<string, unknown> = {};
  try {
    payload = (await res.json()) as Record<string, unknown>;
  } catch {
    payload = {};
  }
  if (!res.ok || payload.ok === false) {
    throw new CsApiError(String(payload.error ?? `Request failed (${res.status})`), String(payload.code ?? "error"), res.status);
  }
  return payload as T;
}

const base = (portalId: string) => `/api/content-studio/${encodeURIComponent(portalId)}`;

export function fetchSnapshot(portalId: string): Promise<StudioSnapshot> {
  return api<StudioSnapshot>(base(portalId));
}

export function runJobs(portalId: string): Promise<Record<string, unknown>> {
  return api(`${base(portalId)}/run-jobs`, { method: "POST", body: "{}" });
}

export function saveBrandProfile(portalId: string, patch: Partial<BrandProfile>): Promise<{ brandProfile: BrandProfile }> {
  return api(`${base(portalId)}/brand-profile`, { method: "PUT", body: JSON.stringify(patch) });
}

export function saveSettings(portalId: string, patch: Partial<CsSettings>): Promise<{ settings: CsSettings }> {
  return api(`${base(portalId)}/settings`, { method: "PUT", body: JSON.stringify(patch) });
}

export function setKillSwitch(portalId: string, killSwitch?: boolean, pausedAll?: boolean): Promise<{ killSwitch: boolean; pausedAll: boolean }> {
  return api(`${base(portalId)}/kill-switch`, { method: "POST", body: JSON.stringify({ killSwitch, pausedAll }) });
}

export function runResearch(portalId: string, competitors: string[] = []): Promise<{ ideas: ContentIdea[]; provider: string }> {
  return api(`${base(portalId)}/research`, { method: "POST", body: JSON.stringify({ competitors }) });
}

export function ideaAction(
  portalId: string,
  ideaId: string,
  action: "draft" | "schedule" | "dismiss",
  opts: { platforms?: string[]; scheduledAt?: number } = {},
): Promise<Record<string, unknown>> {
  return api(`${base(portalId)}/ideas/${encodeURIComponent(ideaId)}`, {
    method: "POST",
    body: JSON.stringify({ action, ...opts }),
  });
}

export function createItem(portalId: string, body: Record<string, unknown>): Promise<{ item: { id: string } }> {
  return api(`${base(portalId)}/calendar`, { method: "POST", body: JSON.stringify(body) });
}

export function patchItem(portalId: string, itemId: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  return api(`${base(portalId)}/calendar/${encodeURIComponent(itemId)}`, { method: "PATCH", body: JSON.stringify(body) });
}

export function deleteItem(portalId: string, itemId: string): Promise<Record<string, unknown>> {
  return api(`${base(portalId)}/calendar/${encodeURIComponent(itemId)}`, { method: "DELETE", body: "{}" });
}

export function patchVariant(portalId: string, variantId: string, body: Record<string, unknown>): Promise<{ variant: PostVariant }> {
  return api(`${base(portalId)}/variants/${encodeURIComponent(variantId)}`, { method: "PATCH", body: JSON.stringify(body) });
}

export function variantAction(
  portalId: string,
  variantId: string,
  action: string,
  opts: { scheduledAt?: number } = {},
): Promise<Record<string, unknown>> {
  return api(`${base(portalId)}/variants/${encodeURIComponent(variantId)}`, {
    method: "POST",
    body: JSON.stringify({ action, ...opts }),
  });
}

export function queueAction(portalId: string, jobId: string, action: "retry" | "cancel"): Promise<{ jobs: PublishJobView[] }> {
  return api(`${base(portalId)}/queue/${encodeURIComponent(jobId)}`, { method: "POST", body: JSON.stringify({ action }) });
}

export function connectSocial(
  portalId: string,
  body: { platform: string; externalId: string; name?: string; accessToken: string; scopes?: string; extra?: Record<string, unknown> },
): Promise<{ connection: ConnectionView }> {
  return api(`${base(portalId)}/connections`, { method: "POST", body: JSON.stringify(body) });
}

export function disconnectSocial(portalId: string, connectionId: string): Promise<Record<string, unknown>> {
  return api(`${base(portalId)}/connections`, { method: "DELETE", body: JSON.stringify({ connectionId }) });
}

export async function uploadMedia(portalId: string, file: File, altText = ""): Promise<{ media: MediaAsset }> {
  const form = new FormData();
  form.append("file", file);
  if (altText) form.append("altText", altText);
  const res = await fetch(`${base(portalId)}/media`, { method: "POST", body: form });
  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || payload.ok === false) {
    throw new CsApiError(String(payload.error ?? `Upload failed (${res.status})`), String(payload.code ?? "error"), res.status);
  }
  return payload as { media: MediaAsset };
}

export function fetchAnalytics(portalId: string): Promise<Record<string, unknown>> {
  return api(`${base(portalId)}/analytics`);
}
