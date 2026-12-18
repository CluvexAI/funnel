// Plugins that connect an agent to something outside its own prompt:
//
//   External providers (read-only; each call may cost the provider's credit, so an agent should call them when they help):
//     web-search     Google results through the search provider that is set up (Serpent, Decodo or Bright Data), the same one Outreach uses
//     places-lookup  Google Places: find the right business or address
//     seo-metrics    DataForSEO: the keywords, traffic and links of a website
//
//   The application itself (this app's Sales Pipeline, for the workspace the agent is working for):
//     cluvex-crm     look leads up, and ADD A NOTE to one. The note is never written when the agent asks: it waits in the approvals queue and is
//                    written, in the same workspace, when a person approves it (see runApprovedTool in ./tools.ts).
//
// The application tools work only inside an explicit workspace (a route that said which one): they never fall back to the agency's data, and they
// never return a phone number or an email address, so a model cannot be talked into reading contacts out.

import { fetchSerp, SERP_SETUP_HINT } from "@/lib/outreach/serp-provider";
import { searchPlaces } from "@/lib/client-portals/places";
import { fetchSeo } from "@/lib/ai-audit/dataforseo";
import { readCrm, writeCrm } from "@/lib/crm/store";
import { currentWorkspace, hasWorkspaceContext } from "@/lib/workspace-context";
import { redact } from "./redact";
import type { PluginManifest } from "./plugins";

const clip = (v: unknown, n: number): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, n) : "");
const intIn = (v: unknown, lo: number, hi: number, d: number): number => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const day = (at: unknown): string => (typeof at === "number" && at > 0 ? new Date(at).toISOString().slice(0, 10) : "—");

// ─── External providers ───────────────────────────────────────────────────────

export const PROVIDER_PLUGINS: PluginManifest[] = [
  {
    id: "web-search", name: "Web search (Google results)", description: "Searches Google through the search provider set up in the connector library (Serpent, Decodo or Bright Data) and returns titles, links and snippets. Each search uses the provider's credit.",
    settings: [{ key: "maxResults", label: "Most results to return", hint: "1 to 10.", type: "number", default: "5" }],
    functions: [{
      name: "search", description: "Search Google for a query and return the top results (title, link, snippet).", readOnly: true,
      inputSchema: { type: "object", properties: { query: { type: "string", description: "What to search for, in plain words (at most 200 characters)." } }, required: ["query"] },
      run: async (a, cfg, deps) => {
        const q = clip(a.query, 200);
        if (q.length < 2) throw new Error("Give something to search for.");
        const r = await fetchSerp(q, 0, process.env, deps.fetchImpl ?? fetch);
        if (!r.ok) throw new Error(r.error || SERP_SETUP_HINT);
        const max = intIn(cfg.maxResults, 1, 10, 5);
        const rows = r.items.slice(0, max).map((it, i) => `${i + 1}. ${clip(it.title, 140)} — ${clip(it.url, 200)}\n   ${clip(it.snippet, 220)}`);
        return rows.length ? `Results from ${r.provider}:\n${rows.join("\n")}` : "No results.";
      },
    }],
  },
  {
    id: "places-lookup", name: "Google Places lookup", description: "Finds a business or an address on Google Maps (needs the Google Maps key in the connector library). Returns the name, address, city and Google place id.",
    settings: [{ key: "maxResults", label: "Most places to return", hint: "1 to 5.", type: "number", default: "3" }],
    functions: [{
      name: "find_place", description: "Find a business or address by name and city, for example \"Anand Dental Clinic Pune\".", readOnly: true,
      inputSchema: { type: "object", properties: { query: { type: "string", description: "The business name, with the city if known." } }, required: ["query"] },
      run: async (a, cfg) => {
        const q = clip(a.query, 160);
        if (q.length < 2) throw new Error("Give a business name or address.");
        const r = await searchPlaces(q);
        if (!r.configured) throw new Error("The Google Maps key is not set up, so places cannot be looked up.");
        if (r.error) throw new Error(`Google Places said: ${clip(r.error, 160)}`);
        const rows = r.suggestions.slice(0, intIn(cfg.maxResults, 1, 5, 3)).map((p, i) => `${i + 1}. ${clip(p.name, 120)} — ${clip(p.address, 200)} (city: ${clip(p.city, 60) || "unknown"}; place id: ${clip(p.placeId, 80)})`);
        return rows.length ? rows.join("\n") : "No matching place found.";
      },
    }],
  },
  {
    id: "seo-metrics", name: "SEO metrics (DataForSEO)", description: "How a website does in Google: keywords it ranks for, estimated monthly visits, backlinks and domain strength. Needs DataForSEO to be set up; a lookup costs a small amount and is cached for the day.",
    settings: [],
    functions: [{
      name: "domain_overview", description: "SEO figures for a website address (Google India).", readOnly: true,
      inputSchema: { type: "object", properties: { website: { type: "string", description: "The site, such as example.com or https://example.com." } }, required: ["website"] },
      run: async (a, _cfg, deps) => {
        const w = clip(a.website, 200);
        if (w.length < 3) throw new Error("Give a website address.");
        const s = await fetchSeo(w, process.env, deps.now?.() ?? Date.now());
        if (!s) throw new Error("DataForSEO is not set up, or has no data for that site.");
        const n = (v: number | null): string => (v === null ? "unknown" : String(v));
        return [
          `Site: ${s.domain}`, `Keywords ranked in Google: ${n(s.totalKeywords)} (top 3: ${n(s.inTop3)}, top 10: ${n(s.inTop10)})`, `Estimated monthly visits from Google: ${n(s.estimatedTraffic)}`,
          `Backlinks: ${n(s.backlinks)} from ${n(s.referringDomains)} sites; domain strength ${n(s.domainStrength)} of 100; spam score ${n(s.spamScore)}`,
          s.top.length ? `Best keywords: ${s.top.slice(0, 5).map((k) => `${clip(k.keyword, 60)} (#${k.position})`).join(", ")}` : "",
        ].filter(Boolean).join("\n");
      },
    }],
  },
];

// ─── The application: the Sales Pipeline of one workspace ──────────────────────────────

interface Row { [k: string]: unknown }
interface Crm { ws: string | null; rev: number; doc: Row & { pipelines: Row[]; lanes: Row[]; leads: Row[]; notes?: Row[]; tasks?: Row[] } }

function openCrm(): Crm {
  if (!hasWorkspaceContext()) throw new Error("This call is not running for a workspace, so the sales pipeline is not available to it.");
  const ws = currentWorkspace();
  const env = readCrm(ws);
  const d = env.doc as Row | null;
  if (!d || !Array.isArray(d.pipelines) || !Array.isArray(d.lanes) || !Array.isArray(d.leads)) throw new Error("This workspace has no sales pipeline data yet.");
  return { ws, rev: env.rev, doc: d as Crm["doc"] };
}
const laneName = (c: Crm, id: unknown): string => clip((c.doc.lanes.find((l) => l.id === id) ?? {}).name, 60) || "?";
const pipeName = (c: Crm, id: unknown): string => clip((c.doc.pipelines.find((p) => p.id === id) ?? {}).name, 60) || "?";
/** A lead as the model may see it: who and where it stands. No phone, no email, no form answers. */
const leadLine = (c: Crm, l: Row): string =>
  `${clip(l.id, 60)} | ${clip(l.name, 80) || "(no name)"} | ${pipeName(c, l.pipelineId)} / ${laneName(c, l.laneId)} | ${clip(l.city, 50) || "—"} | ${clip(l.category, 50) || "—"} | from ${clip(l.origin, 20) || "form"} | updated ${day(l.updatedAt)}${l.doNotContact ? " | DO NOT CONTACT" : ""}${typeof l.auditScore === "number" ? ` | audit score ${l.auditScore}` : ""}`;
const HEADER = "id | name | pipeline / stage | city | category | origin | updated";

export const APP_PLUGINS: PluginManifest[] = [
  {
    id: "cluvex-crm", name: "Sales Pipeline (this application)", description: "Reads the leads and stages of the Sales Pipeline of the workspace the agent is working for, and can add a note to a lead after a person approves it. Phone numbers and email addresses are never shown to the agent.",
    settings: [],
    functions: [
      {
        name: "pipeline_summary", description: "How many leads are in each stage of each pipeline.", readOnly: true,
        inputSchema: { type: "object", properties: {} },
        run: async () => {
          const c = openCrm();
          const out = c.doc.pipelines.map((p) => {
            const lanes = c.doc.lanes.filter((l) => l.pipelineId === p.id).sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder));
            return `${clip(p.name, 60)}: ${lanes.map((l) => `${clip(l.name, 40)} ${c.doc.leads.filter((x) => x.laneId === l.id).length}`).join(", ") || "no stages"}`;
          });
          return out.length ? out.join("\n") : "There are no pipelines yet.";
        },
      },
      {
        name: "find_leads", description: "Find leads by words in the name, city, category or website, and/or by stage name. Returns up to 20, newest first, without contact details.", readOnly: true,
        inputSchema: { type: "object", properties: { query: { type: "string", description: "Words to look for in the lead's name, city, category or website." }, stage: { type: "string", description: "A stage name, such as \"Report Sent\"." }, limit: { type: "integer", description: "How many to return (1 to 20, default 10)." } } },
        run: async (a) => {
          const c = openCrm();
          const q = clip(a.query, 100).toLowerCase();
          const st = clip(a.stage, 60).toLowerCase();
          const rows = c.doc.leads
            .filter((l) => !q || [l.name, l.city, l.category, l.website].some((v) => clip(v, 200).toLowerCase().includes(q)))
            .filter((l) => !st || laneName(c, l.laneId).toLowerCase() === st)
            .sort((x, y) => Number(y.updatedAt) - Number(x.updatedAt))
            .slice(0, intIn(a.limit, 1, 20, 10));
          return rows.length ? `${HEADER}\n${rows.map((l) => leadLine(c, l)).join("\n")}` : "No lead matches.";
        },
      },
      {
        name: "get_lead", description: "One lead in detail: where it stands, its latest notes and its open tasks. No contact details.", readOnly: true,
        inputSchema: { type: "object", properties: { lead_id: { type: "string", description: "The lead's id, from find_leads." } }, required: ["lead_id"] },
        run: async (a) => {
          const c = openCrm();
          const id = clip(a.lead_id, 80);
          const l = c.doc.leads.find((x) => x.id === id);
          if (!l) throw new Error("There is no lead with that id.");
          const notes = (c.doc.notes ?? []).filter((n) => n.leadId === id).sort((x, y) => Number(y.createdAt) - Number(x.createdAt)).slice(0, 5)
            .map((n) => `- (${day(n.createdAt)}) ${redact(clip(n.body, 400))}`);
          const tasks = (c.doc.tasks ?? []).filter((t) => t.leadId === id && t.status === "open").slice(0, 5).map((t) => `- ${clip(t.title, 100)} (due ${day(t.dueAt)})`);
          return [`${HEADER}\n${leadLine(c, l)}`, `Created ${day(l.createdAt)}; last contacted ${day(l.lastContactedAt)}; website ${clip(l.website, 120) || "—"}`, `Notes:\n${notes.join("\n") || "- none"}`, `Open tasks:\n${tasks.join("\n") || "- none"}`].join("\n");
        },
      },
      {
        name: "add_lead_note", description: "Add a note to a lead (for example what was learned or what to do next). A person must approve it first; it is not written until they do.", readOnly: false, applyOnApproval: true,
        inputSchema: { type: "object", properties: { lead_id: { type: "string", description: "The lead's id, from find_leads." }, note: { type: "string", description: "The note, one to three sentences (at most 600 characters)." } }, required: ["lead_id", "note"] },
        run: async (a) => {
          const c = openCrm();
          const id = clip(a.lead_id, 80);
          if (!c.doc.leads.some((x) => x.id === id)) throw new Error("There is no lead with that id.");
          const body = redact(clip(a.note, 600));
          if (body.length < 3) throw new Error("Give the note's text.");
          const now = Date.now();
          const note = { id: `note_${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`, leadId: id, authorId: "agent", authorName: "AI agent (approved by a person)", body, pinned: false, createdAt: now };
          const doc = { ...c.doc, notes: [...(c.doc.notes ?? []), note] };
          const w = writeCrm(doc, c.rev, [], now, c.ws);
          if (!w.ok) throw new Error(w.reason === "conflict" ? "The pipeline was changed by someone else just now. Ask for the note again." : w.error);
          return "The note was added to the lead.";
        },
      },
    ],
  },
];
