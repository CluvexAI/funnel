// Cluvex AI Assistant: the tools the model may ask for. The model only PROPOSES: the two that spend credits (find_leads, run_audit)
// never run when the model calls them; they become a pending action the reseller confirms with a tap (see run.ts). The rest only read.
// Everything here works through `ToolDeps`, so it can be tested without the real search, audit store or credits.

import { LIBRARY_TOOLS } from "@/lib/tool-library/catalogue";
import { STEP_TYPES } from "@/lib/websites/funnels/graph";
import { FUNNEL_KINDS, cleanFunnelSpec, stepNames, type BuiltFunnel, type FunnelSpec } from "@/lib/websites/funnels/build";
import { appOn, libraryOn } from "./admin-store";
import { indiaDay } from "./limits";
import type { Card } from "./store";

export interface FoundLead { name: string; category: string; phone: string; website: string; rating: number | null; reviews: number | null; mapsUrl: string; score: number; opportunities: string[] }
export interface AuditView { id: string; createdAt: number; name: string; status: string; percent: number; score: number | null; slug: string }
export interface LeadsOut { configured: boolean; error?: string; businesses: FoundLead[] }
export type Charged<T> = { ok: true; value: T } | { ok: false; error: string };

export interface ToolDeps {
  now: number;
  prices: () => { find: number; quick: number; deep: number };
  /** The audit form's own cleaning: the business, or the reason it is not valid. */
  business: (raw: Record<string, unknown>) => Record<string, unknown> | { error: string };
  search: (i: { query: string; location: string }) => Promise<LeadsOut>;
  startAudit: (biz: Record<string, unknown>, depth: "quick" | "deep") => AuditView;
  audits: () => AuditView[];
  /** The reseller's saved pipeline document, or null when there is none yet. */
  crm: () => unknown | null;
  actionsRanToday: () => number;
  /** Makes a new website with the funnel's pages, and the funnel joining them. Nothing is published. */
  buildFunnel: (spec: FunnelSpec) => BuiltFunnel;
  /** Charges credits for the work and returns them if it throws (lib/credits/meter.ts). */
  charge: <T>(tool: string, units: number, run: () => Promise<T>) => Promise<Charged<T>>;
}

export interface ToolResult { ok: boolean; text: string; cards: Card[]; /** find_leads: how many businesses were found. */ count?: number }

export const OPENABLE: Record<string, { label: string; href: string }> = {
  "lead-finder": { label: "Lead Finder", href: "/lead-finder" },
  "ai-audit": { label: "AI Audit", href: "/ai-audit" },
  pipeline: { label: "Sales Pipeline", href: "/pipeline" },
  outreach: { label: "Outreach", href: "/outreach" },
  "social-media": { label: "Social Media", href: "/social-media" },
  "client-portals": { label: "Client Portals", href: "/client-portals" },
  "ideal-persona": { label: "Ideal Customer Persona", href: "/ideal-persona" },
  funnels: { label: "Funnels", href: "/website-builder" },
  apps: { label: "All apps", href: "/apps" },
};

/** What open_tool may open RIGHT NOW: the apps the admin has left on, plus the Tool Library entries the admin has turned on (key "library:<key>"). */
export function openableNow(): Record<string, { label: string; href: string }> {
  const out: Record<string, { label: string; href: string }> = {};
  for (const [k, v] of Object.entries(OPENABLE)) if (appOn(k)) out[k] = v;
  for (const t of LIBRARY_TOOLS) if (t.status === "active" && t.href && /^\/[a-z0-9\-/]+$/.test(t.href) && libraryOn(t.key)) out[`library:${t.key}`] = { label: t.name, href: t.href };
  return out;
}

export const CONFIRM_TOOLS = ["find_leads", "run_audit", "build_funnel"] as const;
export const READ_TOOLS = ["audit_status", "draft_whatsapp", "list_pipeline", "daily_summary", "open_tool"] as const;
export const needsConfirm = (name: string): boolean => (CONFIRM_TOOLS as readonly string[]).includes(name);
export const isTool = (name: string): boolean => needsConfirm(name) || (READ_TOOLS as readonly string[]).includes(name);

const str = (_kind: "s", description: string) => ({ type: "string", description });
const BASE_DEFS = [
  { name: "find_leads", description: "Search local businesses by kind and city. Costs credits, so the reseller confirms first.", input_schema: { type: "object", properties: { query: str("s", "Kind of business, for example dentist or yoga studio"), city: str("s", "City or area, for example Pune") }, required: ["query", "city"] } },
  { name: "run_audit", description: "Run an AI audit report for one business. Costs credits, so the reseller confirms first. quick is cheaper; deep also crawls the website.", input_schema: { type: "object", properties: { name: str("s", "Business name"), website: str("s", "Business website, if known"), city: str("s", "City, if known"), depth: { type: "string", enum: ["quick", "deep"] } }, required: ["name"] } },
  { name: "build_funnel", description: "You CAN build funnels with this tool: use it whenever the reseller asks for a funnel, even if older instructions list other tools only. It builds a new funnel (a new website with one page per step, joined in order) for any business. The reseller confirms first; it is free and nothing is published. Write short plain copy for each step from what the reseller told you. Never invent prices, discounts, reviews, guarantees or results: leave a field out and the page keeps an 'Add your ...' placeholder. Leave steps out to use the usual steps for the kind.", input_schema: { type: "object", properties: { name: str("s", "Funnel name, for example Smile Dental free check-up"), kind: { type: "string", enum: Object.keys(FUNNEL_KINDS) }, steps: { type: "array", maxItems: 8, items: { type: "object", properties: { type: { type: "string", enum: [...STEP_TYPES] }, headline: str("s", "Page headline"), text: str("s", "One or two sentences under the headline"), button: str("s", "Button or form button label"), bullets: { type: "array", items: { type: "string" }, maxItems: 6 } }, required: ["type"] } } }, required: ["name", "kind"] } },
  { name: "audit_status", description: "Progress, score and report link of an audit the reseller already started. Give the audit id or the business name.", input_schema: { type: "object", properties: { id: str("s", "Audit id"), name: str("s", "Business name (or part of it)") } } },
  { name: "draft_whatsapp", description: "Make a WhatsApp link with your drafted message. Nothing is sent; the reseller presses send.", input_schema: { type: "object", properties: { phone: str("s", "Phone number with country code, if known"), message: str("s", "The message you wrote, short and polite") }, required: ["message"] } },
  { name: "list_pipeline", description: "The reseller's leads by stage, and follow-ups that are overdue. Optionally one pipeline by name.", input_schema: { type: "object", properties: { pipeline: str("s", "Pipeline name, optional") } } },
  { name: "daily_summary", description: "What happened today: new leads, audits started, actions the reseller confirmed.", input_schema: { type: "object", properties: {} } },
  { name: "open_tool", description: "Give the reseller a link to open one of their tools.", input_schema: { type: "object", properties: { tool: { type: "string", enum: Object.keys(OPENABLE) } }, required: ["tool"] } },
];
export const TOOL_DEFS = BASE_DEFS;
/** The tool list for this turn: the open_tool choices are the ones the admin allows right now. */
export function liveToolDefs() {
  return BASE_DEFS.map((d) => (d.name === "open_tool" ? { ...d, input_schema: { type: "object", properties: { tool: { type: "string", enum: Object.keys(openableNow()), description: "library:<key> entries are Tool Library tools." } }, required: ["tool"] } } : d));
}

const clean = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

// ─── what a confirm card is about ─────────────────────────────────────────────────────

export type Proposal = { ok: true; args: Record<string, unknown>; summary: string; credits: number } | { ok: false; text: string };

export function propose(name: string, raw: unknown, d: ToolDeps): Proposal {
  const a = obj(raw);
  const price = d.prices();
  if (name === "find_leads") {
    const query = clean(a.query, 80), city = clean(a.city, 80);
    if (!query || !city) return { ok: false, text: "Both the kind of business and the city are needed." };
    return { ok: true, args: { query, city }, summary: `Find ${query} in ${city} (up to 20 businesses)`, credits: price.find };
  }
  if (name === "run_audit") {
    const biz = d.business({ name: a.name, website: a.website, city: a.city });
    if ("error" in biz) return { ok: false, text: String(biz.error) };
    const depth = a.depth === "deep" ? "deep" : "quick";
    return { ok: true, args: { business: biz, depth }, summary: `${depth === "deep" ? "Deep" : "Quick"} audit of ${String(biz.name)}`, credits: depth === "deep" ? price.deep : price.quick };
  }
  if (name === "build_funnel") {
    const spec = cleanFunnelSpec(a);
    if (!spec) return { ok: false, text: "The funnel needs a name." };
    return { ok: true, args: { spec }, summary: `Build the ${FUNNEL_KINDS[spec.kind].label.toLowerCase()} "${spec.name}": ${stepNames(spec).join(" → ")}`, credits: 0 };
  }
  return { ok: false, text: `${name} does not need a confirm step.` };
}

/** Runs a confirmed action once. The caller has already moved it from pending to running, so it cannot run twice. */
export async function runConfirmed(tool: string, args: Record<string, unknown>, d: ToolDeps): Promise<ToolResult> {
  if (tool === "find_leads") {
    const query = clean(args.query, 80), city = clean(args.city, 80);
    const out = await d.charge("lead-finder", 1, async () => {
      const r = await d.search({ query, location: city });
      if (!r.configured) throw new Error("Lead search is not set up yet. Ask your admin to add the Google Maps key.");
      if (r.error) throw new Error(r.error);
      return r;
    });
    if (!out.ok) return { ok: false, text: out.error, cards: [] };
    const best = out.value.businesses.slice(0, 10);
    const cards: Card[] = best.length ? [{ type: "leads", query, city, items: best.map((b) => ({ name: b.name, category: b.category, phone: b.phone, website: b.website, rating: b.rating, reviews: b.reviews, mapsUrl: b.mapsUrl, score: b.score, why: b.opportunities.slice(0, 2) })) }] : [];
    return { ok: true, count: out.value.businesses.length, text: best.length ? `Found ${out.value.businesses.length} ${query} in ${city}. These ${best.length} look like the best ones to pitch.` : `No ${query} found in ${city}. Try another kind of business or a nearby city.`, cards };
  }
  if (tool === "run_audit") {
    const depth = args.depth === "deep" ? "deep" : "quick";
    const biz = obj(args.business);
    const out = await d.charge(depth === "deep" ? "ai-audit-deep" : "ai-audit", 1, async () => d.startAudit(biz, depth));
    if (!out.ok) return { ok: false, text: out.error, cards: [] };
    const a = out.value;
    return { ok: true, text: `Audit started for ${a.name}. It takes a few minutes; ask me for its status.`, cards: [{ type: "audit", id: a.id, name: a.name, status: a.status, percent: a.percent, score: a.score, href: `/ai-audit/${a.id}` }] };
  }
  if (tool === "build_funnel") {
    const spec = cleanFunnelSpec(args.spec);
    if (!spec) return { ok: false, text: "That funnel description could not be read. Ask me again.", cards: [] };
    const built = d.buildFunnel(spec);
    if (!built.ok) return { ok: false, text: built.error, cards: [] };
    return { ok: true, text: `Built "${built.name}" with ${built.steps.length} steps. Open it to edit the pages; nothing is published yet.`, cards: [{ type: "funnel", name: built.name, steps: built.steps, href: `/website-builder/funnels/${built.id}`, editHref: `/website-builder/${built.siteId}/editor` }] };
  }
  return { ok: false, text: "That action is not one the assistant can run.", cards: [] };
}

// ─── tools that only read ─────────────────────────────────────────────────────────────

interface CrmView { pipelines?: { id?: string; name?: string }[]; lanes?: { id?: string; pipelineId?: string; name?: string; sortOrder?: number }[]; leads?: { name?: string; pipelineId?: string; laneId?: string; createdAt?: number; nextTaskDueAt?: number }[] }
/** The saved pipeline document, trusted for nothing: a part that is not a list of records counts as empty. */
const crmOf = (doc: unknown): Required<CrmView> => {
  const o = obj(doc);
  const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as T[]) : []);
  return { pipelines: list(o.pipelines), lanes: list(o.lanes), leads: list(o.leads) };
};

export async function runRead(name: string, raw: unknown, d: ToolDeps): Promise<ToolResult> {
  const a = obj(raw);
  if (name === "audit_status") {
    const id = clean(a.id, 40), q = clean(a.name, 120).toLowerCase();
    const list = d.audits();
    const hit = id ? list.find((x) => x.id === id) : q ? list.filter((x) => x.name.toLowerCase().includes(q)).sort((x, y) => y.createdAt - x.createdAt)[0] : [...list].sort((x, y) => y.createdAt - x.createdAt)[0];
    if (!hit) return { ok: false, text: "No audit found for that. Ask for a new audit or check the name.", cards: [] };
    const done = hit.status === "ready";
    return {
      ok: true,
      text: done ? `${hit.name}: the audit is ready${hit.score != null ? `, overall score ${hit.score} out of 100` : ""}.` : hit.status === "failed" ? `${hit.name}: the audit failed.` : `${hit.name}: the audit is still running (${hit.percent}%).`,
      cards: [{ type: "audit", id: hit.id, name: hit.name, status: hit.status, percent: hit.percent, score: hit.score, href: `/ai-audit/${hit.id}`, ...(done && hit.slug ? { shareHref: `/audit/${hit.slug}` } : {}) }],
    };
  }
  if (name === "draft_whatsapp") {
    const message = clean(a.message, 1000);
    if (!message) return { ok: false, text: "There is no message to draft.", cards: [] };
    const digits = clean(a.phone, 30).replace(/\D/g, "");
    const to = digits.length >= 8 && digits.length <= 15 ? digits : "";
    return { ok: true, text: to ? "The draft is ready. Press the button to open WhatsApp; nothing has been sent." : "The draft is ready, but there is no phone number. Open WhatsApp, choose the contact and paste it; nothing has been sent.", cards: [{ type: "whatsapp", to, text: message, href: `https://wa.me/${to}?text=${encodeURIComponent(message)}` }] };
  }
  if (name === "list_pipeline") {
    const crm = crmOf(d.crm());
    const want = clean(a.pipeline, 80).toLowerCase();
    const pipelines = (crm.pipelines ?? []).filter((p) => p.id && p.name && (!want || p.name.toLowerCase().includes(want)));
    if (!pipelines.length) return { ok: true, text: want ? "No pipeline with that name." : "No pipeline data is saved yet. Open the Sales Pipeline once and it will appear here.", cards: [] };
    const leads = crm.leads ?? [];
    const overdue: { name: string; lane: string; dueAt: number }[] = [];
    const view = pipelines.map((p) => {
      const lanes = (crm.lanes ?? []).filter((l) => l.pipelineId === p.id && l.name).sort((x, y) => (x.sortOrder ?? 0) - (y.sortOrder ?? 0));
      return {
        name: String(p.name), lanes: lanes.map((l) => {
          const here = leads.filter((x) => x.pipelineId === p.id && x.laneId === l.id);
          for (const x of here) if (typeof x.nextTaskDueAt === "number" && x.nextTaskDueAt < d.now && x.name) overdue.push({ name: String(x.name).slice(0, 80), lane: String(l.name), dueAt: x.nextTaskDueAt });
          return { name: String(l.name), count: here.length };
        }),
      };
    });
    overdue.sort((x, y) => x.dueAt - y.dueAt);
    const total = view.reduce((n, p) => n + p.lanes.reduce((m, l) => m + l.count, 0), 0);
    return { ok: true, text: `${total} lead${total === 1 ? "" : "s"} across ${view.length} pipeline${view.length === 1 ? "" : "s"}; ${overdue.length} follow-up${overdue.length === 1 ? " is" : "s are"} overdue.`, cards: [{ type: "pipeline", pipelines: view.slice(0, 5), overdue: overdue.slice(0, 10) }] };
  }
  if (name === "daily_summary") {
    const day = indiaDay(d.now);
    const newLeads = (crmOf(d.crm()).leads ?? []).filter((l) => typeof l.createdAt === "number" && indiaDay(l.createdAt) === day).length;
    const audits = d.audits().filter((x) => indiaDay(x.createdAt) === day).length;
    const ran = d.actionsRanToday();
    return { ok: true, text: `Today so far: ${newLeads} new lead${newLeads === 1 ? "" : "s"} in the pipeline, ${audits} audit${audits === 1 ? "" : "s"} started, and ${ran} action${ran === 1 ? "" : "s"} you confirmed with me.`, cards: [] };
  }
  if (name === "open_tool") {
    const open = openableNow();
    const t = open[clean(a.tool, 40)];
    if (!t) return { ok: false, text: Object.keys(open).length ? `I can open: ${Object.values(open).map((x) => x.label).join(", ")}.` : "Your admin has not turned on any tool for me to open.", cards: [] };
    return { ok: true, text: `Here is ${t.label}.`, cards: [{ type: "link", label: t.label, href: t.href }] };
  }
  return { ok: false, text: `You do not have a tool called ${name}.`, cards: [] };
}
