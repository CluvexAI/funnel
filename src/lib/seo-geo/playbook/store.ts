// The playbook's own record per website (keyed by host), per reseller workspace: market, competitors and what the owner recorded for each step.
import { ambientDoc } from "@/lib/workspace-context";
import { stepById } from "./steps";
import type { Recorded } from "./derive";
import { CLEAN, withExtras, type Extras } from "./extras";

export interface Playbook { host: string; market: string; competitors: string[]; steps: Record<string, Recorded>; data: Extras; updatedAt: number }
interface Db { version: 1; items: Playbook[] }
const io = ambientDoc("seo-geo-playbooks", "SEO_GEO_PLAYBOOK_PATH", "seo-geo-playbooks.json");
const load = (): Db => { const raw = io.read() as Partial<Db> | null; return { version: 1, items: Array.isArray(raw?.items) ? raw!.items : [] }; };
export const normHost = (h: string): string => h.trim().toLowerCase().replace(/^www\./, "");
const blank = (host: string): Playbook => ({ host, market: "", competitors: [], steps: {}, data: withExtras({}), updatedAt: 0 });

export const getPlaybook = (host: string): Playbook => {
  const p = load().items.find((x) => x.host === normHost(host));
  return p ? { ...p, data: withExtras(p.data) } : blank(normHost(host));
};

function put(pb: Playbook): Playbook {
  const db = load();
  pb.updatedAt = Date.now();
  db.items = [pb, ...db.items.filter((p) => p.host !== pb.host)].slice(0, 100);
  io.write(db);
  return pb;
}

export function setProfile(host: string, market: unknown, competitors: unknown): Playbook {
  const pb = getPlaybook(host);
  if (typeof market === "string") pb.market = market.trim().slice(0, 200);
  if (Array.isArray(competitors)) pb.competitors = competitors.filter((c): c is string => typeof c === "string").map((c) => c.trim().slice(0, 200)).filter(Boolean).slice(0, 3);
  return put(pb);
}

export interface StepUpdate { status?: unknown; note?: unknown; skippedWhy?: unknown; evidence?: { url: string; ok: boolean }[] }

export function updateStep(host: string, id: string, u: StepUpdate): Playbook | null {
  if (!stepById(id)) return null;
  const pb = getPlaybook(host);
  const cur: Recorded = pb.steps[id] ?? { status: "todo" };
  if (u.evidence?.length) cur.evidence = [...(cur.evidence ?? []), ...u.evidence.map((e) => ({ url: e.url.slice(0, 500), ok: e.ok, checkedAt: Date.now() }))].slice(-5);
  if (u.status === "todo" || u.status === "doing" || u.status === "done" || u.status === "skipped") {
    cur.status = u.status;
    if (u.status === "done") { cur.doneAt = Date.now(); cur.source = cur.evidence?.some((e) => e.ok) ? "link" : "self"; }
    else { delete cur.doneAt; delete cur.source; }
    if (u.status !== "skipped") delete cur.skippedWhy;
  } else if (cur.status === "done" && cur.evidence?.some((e) => e.ok)) cur.source = "link";
  if (typeof u.note === "string") cur.note = u.note.slice(0, 2000);
  if (typeof u.skippedWhy === "string" && cur.status === "skipped") cur.skippedWhy = u.skippedWhy.trim().slice(0, 300);
  pb.steps[id] = cur;
  return put(pb);
}

export const DATA_KINDS = Object.keys(CLEAN) as (keyof Extras)[];
/** Replaces one list or record of the guide's working data. The value is rebuilt from known fields, so only clean data is stored. */
export function setData(host: string, kind: string, value: unknown): Playbook | null {
  if (!DATA_KINDS.includes(kind as keyof Extras)) return null;
  const pb = getPlaybook(host);
  (pb.data as unknown as Record<string, unknown>)[kind] = CLEAN[kind as keyof Extras](value);
  return put(pb);
}
