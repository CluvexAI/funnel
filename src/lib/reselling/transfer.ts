// When a reseller stops (trial or plan expired, suspended, blocked), their leads and clients go to the HOST reseller: the one whose signup
// link they joined through. Runs from the platform cron and right after an admin account action. Safe to repeat: leads and clients that have
// already moved are not moved again, and a lead that arrives later (a published page still takes sign-ups) moves on the next pass.
//
// What moves: the CRM leads with their notes, tasks, calls, history, consent records (into a pipeline copied from the reseller's, named
// "<pipeline> (from <reseller>)"), form submissions still waiting in their inbox, and their Reselling clients. Commission history, the
// reseller's own pages and their downline stay where they are.

import { recordAudit } from "@/lib/admin/audit";
import { resolveAccess } from "@/lib/admin/access";
import { effectiveAccountState } from "@/lib/auth/account-state";
import { getAuthDb, type AuthUser } from "@/lib/auth/store";
import { moveInbox, readCrm, readInbox, writeCrm } from "@/lib/crm/store";
import { carryOptOuts } from "@/lib/reactivation/run";
import { readReselling, writeReselling } from "@/lib/reselling/store";
import { safeWs } from "@/lib/workspace";

type Rec = Record<string, unknown>;
type CrmDoc = Rec & { pipelines: Rec[]; lanes: Rec[]; leads: Rec[] };
const ROOT = "rs-root";
const MOVED_SKIP = new Set(["pipelines", "lanes", "leads", "users"]);

/** Stopped for good (or until an admin releases it): ended trial / plan, suspended, blocked. A temporary pause does not move anything. */
export function isLapsed(u: AuthUser, now = Date.now()): boolean {
  if (u.kind !== "reseller" || !u.resellerId) return false;
  const state = effectiveAccountState(u, now);
  if (state === "expired") return true;
  if (state === "suspended") return resolveAccess(u.resellerId, u.accountState).hold?.kind !== "paused";
  return false;
}

/** The nearest sponsor up the chain who is still in good standing and has a login (so a workspace to receive the data). */
export function hostFor(resellerId: string, now = Date.now()): { id: string; name: string } | null {
  const rows = ((readReselling().doc?.resellers ?? []) as { id: string; name?: string; sponsorId?: string | null }[]).filter((r) => r && typeof r.id === "string");
  const users = getAuthDb().users.filter((u) => u.kind === "reseller" && u.resellerId);
  let cur: string | null | undefined = rows.find((r) => r.id === resellerId)?.sponsorId ?? users.find((u) => u.resellerId === resellerId)?.sponsorId ?? null;
  for (const seen = new Set<string>([resellerId]); cur && !seen.has(cur) && cur !== ROOT; ) {
    seen.add(cur);
    const login = users.find((u) => u.resellerId === cur);
    if (login && login.status === "active" && !isLapsed(login, now)) return { id: cur, name: rows.find((r) => r.id === cur)?.name ?? login.name };
    cur = rows.find((r) => r.id === cur)?.sponsorId ?? login?.sponsorId ?? null;
  }
  return null;
}

/** Ids are re-keyed per source reseller so two workspaces' default pipelines ("pl1") can sit side by side in the host's CRM. */
export const keyOf = (resellerId: string): string => safeWs(resellerId).slice(0, 12);
const mapId = (id: string, key: string) => `${id}~${key}`;

function deepRemap<T>(value: T, map: Map<string, string>): T {
  if (typeof value === "string") return (map.get(value) ?? value) as T;
  if (Array.isArray(value)) return value.map((v) => deepRemap(v, map)) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value as Rec).map(([k, v]) => [k, deepRemap(v, map)])) as T;
  return value;
}

/** Pure: copy every lead (and its records) from `src` into `host`, return both new documents. Nothing is mutated. */
export function transferLeads(srcIn: CrmDoc, hostIn: CrmDoc, key: string, fromName: string): { src: CrmDoc; host: CrmDoc; moved: number } {
  const src = structuredClone(srcIn) as CrmDoc;
  const host = structuredClone(hostIn) as CrmDoc;
  const hostLeadIds = new Set(host.leads.map((l) => String(l.id)));
  const leadIds = new Set(src.leads.map((l) => String(l.id)));
  if (!leadIds.size) return { src, host, moved: 0 };

  const map = new Map<string, string>();
  const usedPipelines = new Set(src.leads.map((l) => String(l.pipelineId)));
  for (const p of src.pipelines) if (usedPipelines.has(String(p.id))) map.set(String(p.id), mapId(String(p.id), key));
  for (const l of src.lanes) if (map.has(String(l.pipelineId))) map.set(String(l.id), mapId(String(l.id), key));

  const hostPipelineIds = new Set(host.pipelines.map((p) => String(p.id)));
  const hostLaneIds = new Set(host.lanes.map((l) => String(l.id)));
  for (const p of src.pipelines) {
    const to = map.get(String(p.id));
    if (!to || hostPipelineIds.has(to)) continue;
    host.pipelines.push({ ...(deepRemap(p, map) as Rec), id: to, name: `${String(p.name ?? "Pipeline")} (from ${fromName})` });
  }
  for (const l of src.lanes) {
    const to = map.get(String(l.id));
    if (!to || hostLaneIds.has(to)) continue;
    host.lanes.push({ ...(deepRemap(l, map) as Rec), id: to });
  }

  let moved = 0;
  for (const lead of src.leads) {
    if (hostLeadIds.has(String(lead.id))) continue; // already copied by an earlier, interrupted pass
    host.leads.push({
      ...(deepRemap(lead, map) as Rec),
      ownerId: null, // the old workspace's team members don't exist in the host's CRM
      agentRunStatus: "stopped", agentNextRunAt: null, agentStoppedReason: `Transferred from ${fromName}`, // the host decides when follow-up restarts
    });
    moved++;
  }
  for (const [k, v] of Object.entries(src)) {
    if (MOVED_SKIP.has(k) || !Array.isArray(v)) continue;
    const rows = v as Rec[];
    const mine = rows.filter((r) => r && typeof r === "object" && typeof r.leadId === "string" && leadIds.has(r.leadId));
    if (!mine.length) continue;
    const have = new Set(((host[k] as Rec[] | undefined) ?? []).map((r) => String(r.id ?? "")));
    host[k] = [...((host[k] as Rec[] | undefined) ?? []), ...mine.filter((r) => !r.id || !have.has(String(r.id))).map((r) => deepRemap(r, map))];
    src[k] = rows.filter((r) => !mine.includes(r));
  }
  src.leads = [];
  return { src, host, moved };
}

export interface TransferReport { from: string; to: string; leads: number; waiting: number; clients: number; note?: string }

function moveCrm(fromWs: string, toWs: string, fromName: string): { leads: number; waiting: number; note?: string } {
  const key = keyOf(fromWs);
  const src = readCrm(fromWs);
  let leads = 0;
  if (src.doc && Array.isArray((src.doc as CrmDoc).leads) && (src.doc as CrmDoc).leads.length) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const host = readCrm(toWs);
      if (!host.doc || !Array.isArray((host.doc as CrmDoc).leads)) return { leads: 0, waiting: 0, note: "The host's CRM hasn't been opened yet; will retry." };
      const out = transferLeads(src.doc as CrmDoc, host.doc as CrmDoc, key, fromName);
      // Host first: a failure here loses nothing. (Nothing to write when an interrupted earlier pass already copied everything.)
      if (out.moved > 0 && !writeCrm(out.host, host.rev, [], Date.now(), toWs).ok) continue;
      leads = out.moved;
      const s = writeCrm(out.src, src.rev, [], Date.now(), fromWs);
      if (!s.ok) return { leads, waiting: 0, note: "Copied to the host; the old workspace was busy and will be cleaned on the next pass." };
      break;
    }
  }
  const hostPipes = new Set((((readCrm(toWs).doc as CrmDoc | null)?.pipelines) ?? []).map((p) => String(p.id)));
  const waiting = readInbox(fromWs).length ? moveInbox(fromWs, toWs, (id) => (hostPipes.has(mapId(id, key)) ? mapId(id, key) : undefined)) : 0;
  return { leads, waiting };
}

function moveClients(fromId: string, toId: string): number {
  for (let attempt = 0; attempt < 2; attempt++) {
    const env = readReselling();
    const doc = env.doc as { clients?: { resellerId?: string }[] } | null;
    const mine = doc?.clients?.filter((c) => c?.resellerId === fromId) ?? [];
    if (!doc || !mine.length) return 0;
    for (const c of mine) c.resellerId = toId;
    if (writeReselling(JSON.stringify(doc), env.rev).ok) return mine.length;
  }
  return 0;
}

/** One pass over every reseller who has stopped. Returns what moved (empty when there was nothing to do). */
export function runResellerTransfers(now = Date.now()): TransferReport[] {
  const out: TransferReport[] = [];
  const names = new Map(((readReselling().doc?.resellers ?? []) as { id: string; name?: string }[]).map((r) => [r.id, r.name ?? ""]));
  for (const u of getAuthDb().users) {
    if (!isLapsed(u, now)) continue;
    const from = u.resellerId as string;
    if (from === ROOT) continue;
    const host = hostFor(from, now);
    if (!host) continue; // top-level reseller (the Company hosts them) or nobody in good standing above: leave the data where it is
    try {
      const fromName = names.get(from) || u.name || "a former reseller";
      const crm = moveCrm(from, host.id, fromName);
      carryOptOuts(from, host.id);
      const clients = moveClients(from, host.id);
      if (crm.leads || crm.waiting || clients) {
        out.push({ from, to: host.id, leads: crm.leads, waiting: crm.waiting, clients, note: crm.note });
        recordAudit({ actorId: "system", actorEmail: "system", action: "reseller.transfer", targetType: "reseller", targetId: from, reason: `Account stopped: leads and clients moved to host reseller ${host.name}`, details: { to: host.id, leads: crm.leads, waiting: crm.waiting, clients } });
      }
    } catch (e) {
      console.error(`[transfer] ${from} -> ${host.id} failed:`, e instanceof Error ? e.message : e);
    }
  }
  return out;
}

