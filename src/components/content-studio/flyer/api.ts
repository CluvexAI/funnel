// Browser calls to the Flyer Studio routes.

import type { ExportFormat, FlyerAspect, FlyerCampaign, FlyerDesign, FlyerProfile, FlyerProject, FlyerSpec, SavedOffer } from "@/lib/content-studio/flyer/types";
import type { OfferGoal, OfferIdea } from "@/lib/content-studio/flyer/offers";
import type { GoogleCheck } from "@/lib/content-studio/flyer/export";

export class FlyerApiError extends Error { code: string; status: number; constructor(m: string, code: string, status: number) { super(m); this.code = code; this.status = status; } }

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  let payload: Record<string, unknown> = {};
  try { payload = (await res.json()) as Record<string, unknown>; } catch { /* empty */ }
  if (!res.ok || payload.ok === false) throw new FlyerApiError(String(payload.error ?? `Request failed (${res.status})`), String(payload.code ?? "error"), res.status);
  return payload as T;
}
const b = (portalId: string) => `/api/content-studio/${encodeURIComponent(portalId)}/flyers`;
const body = (v: unknown): RequestInit => ({ body: JSON.stringify(v) });

export type FlyerRow = Omit<FlyerProject, "variants"> & { variantCount: number };
export interface Defaults { profile: FlyerProfile; catalogue: string[]; campaign: FlyerCampaign; design: FlyerDesign }
export interface TemplateInfo { id: string; name: string; blurb: string; kinds: string[]; schemes: string[] }

export const listFlyers = (p: string) => call<{ flyers: FlyerRow[]; offers: SavedOffer[]; defaults: Defaults }>(b(p));
export const createFlyer = (p: string, v: { name?: string; profile: FlyerProfile; campaign: FlyerCampaign; design: FlyerDesign }) => call<{ flyer: FlyerProject }>(b(p), { method: "POST", ...body(v) });
export const getFlyer = (p: string, id: string) => call<{ flyer: FlyerProject }>(`${b(p)}/${id}`);
export const patchFlyer = (p: string, id: string, v: Record<string, unknown>) => call<{ flyer: FlyerProject }>(`${b(p)}/${id}`, { method: "PATCH", ...body(v) });
export const deleteFlyer = (p: string, id: string) => call<Record<string, never>>(`${b(p)}/${id}`, { method: "DELETE" });
export const generateFlyers = (p: string, id: string, key: string, aspect: FlyerAspect = "landscape") => call<{ started: boolean; credits?: number; message?: string }>(`${b(p)}/${id}/generate`, { method: "POST", ...body({ key, aspect }) });
export const offerIdeas = (p: string, v: { profile: FlyerProfile; campaign: FlyerCampaign; goal: OfferGoal }) => call<{ ideas: OfferIdea[] }>(`${b(p)}/offers`, { method: "POST", ...body(v) });
export const saveOffer = (p: string, o: OfferIdea) => call<{ offer: SavedOffer }>(`${b(p)}/offers`, { method: "PUT", ...body(o) });
export const removeOffer = (p: string, id: string) => call<Record<string, never>>(`${b(p)}/offers?id=${encodeURIComponent(id)}`, { method: "DELETE" });
export const templates = (p: string) => call<{ templates: TemplateInfo[] }>(`${b(p)}/templates`);

const v = (p: string, id: string, vid: string) => `${b(p)}/${id}/variants/${vid}`;
export const saveVariant = (p: string, id: string, vid: string, spec: FlyerSpec, baseRev: number) => call<{ flyer: FlyerProject }>(v(p, id, vid), { method: "PUT", ...body({ spec, baseRev }) });
export const starVariant = (p: string, id: string, vid: string, favourite: boolean) => call<{ flyer: FlyerProject }>(v(p, id, vid), { method: "PATCH", ...body({ favourite }) });
export const duplicateVariant = (p: string, id: string, vid: string) => call<{ flyer: FlyerProject }>(v(p, id, vid), { method: "POST", ...body({}) });
export const deleteVariant = (p: string, id: string, vid: string) => call<{ flyer: FlyerProject }>(v(p, id, vid), { method: "DELETE" });
export const checkVariant = (p: string, id: string, vid: string) => call<{ flyer: FlyerProject }>(`${v(p, id, vid)}/quality`, { method: "POST", ...body({}) });
export const restyleVariant = (p: string, id: string, vid: string, o: { aspect?: FlyerAspect; newBackground?: boolean; key: string }) => call<{ variantId: string; flyer: FlyerProject }>(`${v(p, id, vid)}/restyle`, { method: "POST", ...body(o) });
export const exportVariant = (p: string, id: string, vid: string, o: { preset?: string; format?: ExportFormat }) => call<{ file: { url: string; bytes: number; width: number; height: number; format: string }; google: GoogleCheck; flyer: FlyerProject }>(`${v(p, id, vid)}/export`, { method: "POST", ...body(o) });
export const attachVariant = (p: string, id: string, vid: string, o: { mediaId?: string; postVariantId?: string } = {}) => call<{ postVariantId: string; created: boolean; flyer: FlyerProject }>(`${v(p, id, vid)}/attach`, { method: "POST", ...body(o) });
export const zipUrl = (p: string, id: string) => `${b(p)}/${id}/zip`;

/** A short key for one click: the same key always means the same run, so a retry cannot charge twice. */
export const newKey = (): string => `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
