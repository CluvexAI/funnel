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

/** Creates (or remakes) the flyer image and/or viral reel for a draft's topic. The reel renders in the background. */
export function createCreatives(portalId: string, variantId: string, kinds: ("flyer" | "video")[] = ["flyer", "video"]): Promise<{ status: "working" | "ready" | "failed" }> {
  return api(`${base(portalId)}/variants/${encodeURIComponent(variantId)}/creative`, { method: "POST", body: JSON.stringify({ kinds }) });
}

export interface GrantOption {
  kind: "facebook" | "instagram" | "gbp" | "linkedin";
  id: string;
  label: string;
  sub?: string;
}

/** Connects the accounts picked after a Facebook / Google sign-in popup (tokens never reach the browser). */
export function redeemGrant(portalId: string, grantId: string, picks: { kind: string; id: string }[]): Promise<{ connected: number }> {
  return api(`${base(portalId)}/connections/grant`, { method: "POST", body: JSON.stringify({ grantId, picks }) });
}

export interface PostNowResponse {
  ok: boolean;
  state: "published" | "failed" | "retrying" | "blocked";
  permalink?: string;
  error?: string;
  mode: "live" | "sandbox";
}

/** One-click direct posting of one platform variant. Resolves (does not throw) on a failed post so the UI can show why. */
export async function publishNow(portalId: string, variantId: string): Promise<PostNowResponse> {
  const res = await fetch(`${base(portalId)}/variants/${encodeURIComponent(variantId)}/publish-now`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  const json = (await res.json().catch(() => ({}))) as Partial<PostNowResponse> & { error?: string };
  if (res.status === 403) throw new CsApiError(json.error ?? "Not allowed.", "forbidden", 403);
  return { ok: Boolean(json.ok), state: json.state ?? "failed", permalink: json.permalink, error: json.error, mode: json.mode ?? "sandbox" };
}

// ── Video Studio (edit uploads, make reels from long videos, AI editor) ──
export interface EditClip {
  start: number;
  end: number;
  caption?: string;
}
export interface EditSpec {
  clips: EditClip[];
  aspect: "9:16" | "1:1" | "4:5" | "original";
  fit: "crop" | "blur";
  mute?: boolean;
}
export interface ReelPlan {
  title: string;
  hook?: string;
  reason?: string;
  clips: EditClip[];
}
export interface PlanVideoResponse {
  plans: ReelPlan[];
  provider: "anthropic" | "builtin";
  note?: string;
  durationSec: number;
  scenes: number;
  framesSeen: number;
}
export interface VideoJobView {
  id: string;
  state: "running" | "ready" | "failed";
  message: string;
  done: number;
  total: number;
  mediaId?: string;
  error?: string;
}

export function planVideo(portalId: string, body: { mediaId: string; instruction: string; mode: "edit" | "reels"; targetSeconds: number; count: number }): Promise<PlanVideoResponse> {
  return api(`${base(portalId)}/video`, { method: "POST", body: JSON.stringify({ action: "plan", ...body }) });
}

export function renderVideo(portalId: string, mediaId: string, spec: EditSpec, title: string): Promise<{ jobId: string }> {
  return api(`${base(portalId)}/video`, { method: "POST", body: JSON.stringify({ action: "render", mediaId, spec, title }) });
}

export function videoJob(portalId: string, jobId: string): Promise<{ job: VideoJobView }> {
  return api(`${base(portalId)}/video?jobId=${encodeURIComponent(jobId)}`);
}
