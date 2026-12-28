// VSL: the projects (one per AI Audit turned into a Video Sales Letter), per reseller workspace (ambientDoc). Phase 1 holds the audit it is made from, the ideal
// customer profile and the script. The video, the public page and the delivery are added to the same record in the next phases.

import { randomBytes } from "node:crypto";
import { ambientDoc } from "@/lib/workspace-context";
import { getAudit } from "@/lib/ai-audit/store";
import { auditIssues } from "./issues";
import { deriveIcp, type Icp } from "./icp";
import { listOffers } from "./offers";
import { buildScript, type VslScript, type Writer } from "./script";
import { refund } from "@/lib/credits/store";
import { currentWorkspace } from "@/lib/workspace-context";

/** drafting: the script is being written. scripted: the script is ready. failed: it could not be made (see `error`). */
export type VslStatus = "drafting" | "scripted" | "failed";

/** The video made from the script. rendering: being made in the background. done: `url` plays it. failed: see `error` (the credits were given back). */
export interface VslVideo {
  status: "rendering" | "done" | "failed";
  /** Which attempt this is. Part of the credit key, so making it again charges again after a refund. */
  runNo: number;
  personaId: string;
  presenterName: string;
  percent: number;
  stage: string;
  credits: number;
  url?: string;
  srtUrl?: string;
  durationSec?: number;
  error?: string;
  startedAt: number;
  finishedAt?: number;
}
export const VIDEO_STALE_MS = 45 * 60_000;
export const videoKey = (projectId: string, runNo: number): string => `vsl-video:${projectId}:${runNo}`;

/** What was sent, to whom, and how it went. The people's details stay in the reseller's workspace; the public page never shows them. */
export interface VslDelivery {
  email?: string;
  phone?: string;
  sentAt: number;
  subject: string;
  /** The reseller said the person agreed to be contacted (required before anything is sent). */
  consent: boolean;
  emailOk?: boolean;
  emailError?: string;
  whatsappOk?: boolean;
  whatsappError?: string;
  /** The 3-day nudge, sent once when the video was never opened. */
  reminderAt?: number;
  /** The person pressed "don't send me more" on the video page. */
  optedOutAt?: number;
}

/** What the person did with the video. Counts only: no IP addresses or browser details are kept. */
export interface VslWatch {
  views: number;
  plays: number;
  reached25: number;
  reached50: number;
  reached75: number;
  finished: number;
  ctaClicks: number;
  firstAt?: number;
  lastAt?: number;
}
export const emptyWatch = (): VslWatch => ({ views: 0, plays: 0, reached25: 0, reached50: 0, reached75: 0, finished: 0, ctaClicks: 0 });

export interface VslProject {
  id: string;
  auditId: string;
  businessName: string;
  status: VslStatus;
  icp: Icp;
  script?: VslScript;
  video?: VslVideo;
  delivery?: VslDelivery;
  watch?: VslWatch;
  error?: string;
  createdAt: number;
  updatedAt: number;
}

interface Db { version: 1; projects: VslProject[] }
const io = ambientDoc("vsl-projects", "VSL_PROJECTS_STORE_PATH", "vsl-projects-store.json");
export const MAX_PROJECTS = 100;
const STALE_MS = 10 * 60_000;

function load(): Db {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, projects: Array.isArray(raw?.projects) ? raw!.projects : [] };
}

export const listProjects = (): VslProject[] => load().projects.slice().sort((a, b) => b.createdAt - a.createdAt);

/** One project. A script that stopped (the server restarted while it was being written) is marked failed instead of spinning forever. */
export function getProject(id: string): VslProject | undefined {
  const p = load().projects.find((x) => x.id === id);
  if (p && p.status === "drafting" && Date.now() - p.createdAt > STALE_MS) return patchProject(id, { status: "failed", error: "The script was interrupted. Make it again." }) ?? p;
  // A video that stopped (the server restarted while it was being made) is failed, and its credits are given back, instead of spinning forever.
  if (p?.video?.status === "rendering" && Date.now() - p.video.startedAt > VIDEO_STALE_MS) {
    const ws = currentWorkspace();
    if (ws) refund(ws, videoKey(p.id, p.video.runNo));
    return patchProject(id, { video: { ...p.video, status: "failed", stage: "Stopped", error: "The video was interrupted. Your credits were given back. Make it again.", finishedAt: Date.now() } }) ?? p;
  }
  return p;
}

export function patchProject(id: string, fields: Partial<VslProject>): VslProject | undefined {
  const db = load();
  const p = db.projects.find((x) => x.id === id);
  if (!p) return undefined;
  Object.assign(p, fields, { updatedAt: Date.now() });
  io.write(db);
  return p;
}

export function deleteProject(id: string): boolean {
  const db = load();
  const next = db.projects.filter((p) => p.id !== id);
  if (next.length === db.projects.length) return false;
  io.write({ ...db, projects: next });
  return true;
}

export type Created = { ok: true; project: VslProject } | { ok: false; error: string; status: 400 | 404 | 409 };

/** Starts a project for an audit that is ready. The script itself is written by `writeScript`, which the caller runs after this returns. */
export function createProject(auditId: unknown): Created {
  const id = typeof auditId === "string" ? auditId.trim().slice(0, 80) : "";
  const audit = id ? getAudit(id) : undefined;
  if (!audit) return { ok: false, error: "That audit was not found.", status: 404 };
  if (audit.status !== "ready") return { ok: false, error: "The audit is still being made. Try again when it is ready.", status: 409 };
  const db = load();
  if (db.projects.some((p) => p.auditId === audit.id && p.status === "drafting")) return { ok: false, error: "A script is already being written for this audit.", status: 409 };
  if (db.projects.length >= MAX_PROJECTS) return { ok: false, error: `You can keep up to ${MAX_PROJECTS} video sales letters. Delete one first.`, status: 409 };
  const now = Date.now();
  const project: VslProject = { id: `vsl_${randomBytes(6).toString("hex")}`, auditId: audit.id, businessName: audit.business.name, status: "drafting", icp: deriveIcp(audit, auditIssues(audit)), createdAt: now, updatedAt: now };
  db.projects.push(project);
  io.write(db);
  return { ok: true, project };
}

/** Writes (or rewrites) the script of a project and saves it. Never throws: a failure is kept on the project. */
export async function writeScript(id: string, writer?: Writer): Promise<VslProject | undefined> {
  const p = load().projects.find((x) => x.id === id);
  if (!p) return undefined;
  const audit = getAudit(p.auditId);
  if (!audit) return patchProject(id, { status: "failed", error: "The audit this was made from no longer exists." });
  patchProject(id, { status: "drafting", error: undefined });
  try {
    const script = await buildScript({ audit, offers: listOffers(), writer });
    return patchProject(id, { status: "scripted", script, icp: deriveIcp(audit, auditIssues(audit)), error: undefined });
  } catch (e) {
    return patchProject(id, { status: "failed", error: (e instanceof Error ? e.message : "The script could not be written.").slice(0, 300) });
  }
}
