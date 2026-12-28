// Ready-made skill packs an admin can add to the shared skill library with one action. A pack is a fixed file in this folder (the name is chosen from this list, never
// a path from the request), checked by the same rules as a skill typed in by hand, so a pack cannot hold anything a skill could not. Server only.

import { getAgent, getAgentSkills, saveSkill, setAgentSkills } from "../store";
import type { Actor } from "@/lib/admin/workspaces";
import paidAds from "./paid-ads.json";
import last30days from "./last30days.json";

interface PackSkill { name: string; description: string; instructions: string; files: { path: string; content: string }[] }
export interface Pack { label: string; source: string; skills: PackSkill[] }

export const SKILL_PACKS: Record<string, Pack> = {
  "paid-ads": { label: "Paid Ads audit and review (Claude Ads v3.0.0, MIT)", source: paidAds.source, skills: paidAds.skills as PackSkill[] },
  "last30days": { label: "Last 30 days research (last30days v5.1.2, MIT, adapted)", source: last30days.source, skills: last30days.skills as PackSkill[] },
};

export type ImportResult = { ok: true; added: string[]; enabledFor: string | null } | { ok: false; error: string; status: number };

/** Adds (or refreshes) every skill of a pack in the library, and optionally turns them all on for one agent, keeping the skills it already had. */
export function importSkillPack(pack: string, actor: Actor, enableFor?: string): ImportResult {
  const p = Object.prototype.hasOwnProperty.call(SKILL_PACKS, pack) ? SKILL_PACKS[pack] : null;
  if (!p) return { ok: false, error: "That skill pack does not exist.", status: 404 };
  if (enableFor && !getAgent(enableFor)) return { ok: false, error: "That agent does not exist.", status: 404 };
  const added: string[] = [];
  for (const s of p.skills) {
    const out = saveSkill(s, actor);
    if (!out.ok) return { ok: false, error: `${s.name}: ${out.error}`, status: out.status ?? 400 };
    added.push(s.name);
  }
  if (enableFor) {
    const have = getAgentSkills(enableFor).map((s) => s.name);
    const out = setAgentSkills(enableFor, [...new Set([...have, ...added])], actor);
    if (!out.ok) return { ok: false, error: out.error, status: out.status ?? 400 };
  }
  return { ok: true, added, enabledFor: enableFor ?? null };
}
