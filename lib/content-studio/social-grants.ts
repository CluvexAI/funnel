// Content Studio — short-lived "pick what to connect" grants. After a Facebook / Google sign-in the popup
// callback lists the Pages, Instagram accounts or Business Profile locations the user manages. The tokens
// stay HERE, server-side (in memory, 15 minutes, one portal); the browser only gets labels + a grant id and
// sends back the picks. Nothing secret is ever posted to the opener window.

import { randomBytes } from "node:crypto";

export type CandidateKind = "facebook" | "instagram" | "gbp" | "linkedin" | "youtube" | "tiktok" | "pinterest" | "threads" | "bluesky";

export interface GrantCandidate {
  kind: CandidateKind;
  id: string;
  label: string;
  sub?: string;
  /** Page token / IG (page) token / Google access token. Server-side only. */
  token: string;
  expiresAt: number | null;
  /** Google only — lets scheduled posts keep working after the 1 h access token expires. */
  refreshToken?: string;
  extra?: Record<string, unknown>;
}

export interface GrantView {
  kind: CandidateKind;
  id: string;
  label: string;
  sub?: string;
}

interface Grant {
  id: string;
  portalId: string;
  provider: "facebook" | "google" | "instagram" | "linkedin" | "tiktok" | "pinterest" | "threads";
  candidates: GrantCandidate[];
  createdAt: number;
}

const TTL_MS = 15 * 60_000;
const g = globalThis as unknown as { __csGrants?: Map<string, Grant> };
const grants = (): Map<string, Grant> => (g.__csGrants ??= new Map());

function sweep(now: number): void {
  for (const [k, v] of grants()) if (now - v.createdAt > TTL_MS) grants().delete(k);
}

export function createGrant(portalId: string, provider: Grant["provider"], candidates: GrantCandidate[], now = Date.now()): { grantId: string; options: GrantView[] } {
  sweep(now);
  const id = randomBytes(18).toString("base64url");
  grants().set(id, { id, portalId, provider, candidates, createdAt: now });
  return { grantId: id, options: candidates.map(({ kind, id: cid, label, sub }) => ({ kind, id: cid, label, sub })) };
}

/** Looks a grant up for ONE portal (never another's) without consuming it. */
export function getGrant(grantId: string, portalId: string, now = Date.now()): Grant | null {
  sweep(now);
  const gr = grants().get(grantId);
  return gr && gr.portalId === portalId ? gr : null;
}

export function dropGrant(grantId: string): void {
  grants().delete(grantId);
}
