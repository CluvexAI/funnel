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
//   seo-data       the SEO, AEO & GEO Optimizer of that workspace: rankings, backlinks, AI visibility and audit scores (read-only), and two REQUESTS (check
//                  positions, ask the AI engines) that cost credits and therefore wait in the approvals queue until a person approves them.
// The application tools work only inside an explicit workspace (a route that said which one): they never fall back to the agency's data, and they
// never return a phone number or an email address, so a model cannot be talked into reading contacts out.

import { fetchSerp, SERP_SETUP_HINT } from "@/lib/outreach/serp-provider";
import { searchPlaces } from "@/lib/client-portals/places";
import { fetchSeo } from "@/lib/ai-audit/dataforseo";
import { readCrm, writeCrm } from "@/lib/crm/store";
import { metered } from "@/lib/credits/meter";
import { planAiRun, runAiRun } from "@/lib/seo-geo/ai-visibility";
import { sourceMap, visibility, ENGINE_LABEL } from "@/lib/seo-geo/playbook/extras";
import { getPlaybook } from "@/lib/seo-geo/playbook/store";
import { listProjects, rankRows, type Project } from "@/lib/seo-geo/projects";
import { planRankCheck, runRankCheck } from "@/lib/seo-geo/rank-check";
import { listScans } from "@/lib/seo-geo/store";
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

function openSeo(host: unknown): Project {
  if (!hasWorkspaceContext()) throw new Error("This call is not running for a workspace, so the SEO projects are not available to it.");
  const projects = listProjects();
  if (!projects.length) throw new Error("This workspace has no SEO project yet.");
  const h = clip(host, 200).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
  if (!h) { if (projects.length === 1) return projects[0]; throw new Error(`Say which website. Projects: ${projects.map((p) => p.host).join(", ")}.`); }
  const p = projects.find((x) => x.host === h);
  if (!p) throw new Error(`There is no SEO project for ${h}. Projects: ${projects.map((x) => x.host).join(", ")}.`);
  return p;
}
const HOST_PROP = { host: { type: "string", description: "The project's website, like example.com. Optional when the workspace has one project." } };
const pos = (n: number | null) => (n === null ? "not in the top 100" : `#${n}`);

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
  {
    id: "seo-data", name: "SEO data (this application)", description: "Reads the SEO, AEO & GEO Optimizer of the workspace the agent is working for: where the website ranks on Google, its backlinks, how often AI engines name or link it, and its latest audit scores. It can also ask for a fresh position check or AI-answer check, which costs credits and waits for a person's approval.",
    settings: [],
    functions: [
      {
        name: "seo_projects", description: "The websites this workspace tracks in the SEO tool, with how many keywords and backlink readings each has.", readOnly: true,
        inputSchema: { type: "object", properties: {} },
        run: async () => {
          if (!hasWorkspaceContext()) throw new Error("This call is not running for a workspace, so the SEO projects are not available to it.");
          const ps = listProjects();
          return ps.length ? ps.map((p) => `${p.host} (${clip(p.name, 60)}): ${new Set(p.ranks.map((r) => r.keyword)).size} keywords tracked, ${(p.backlinks ?? []).length} backlink readings`).join("\n") : "There are no SEO projects yet.";
        },
      },
      {
        name: "seo_rankings", description: "Where a website ranks on Google for each tracked keyword: the latest position, the change since the reading before it (positive = moved up) and the date.", readOnly: true,
        inputSchema: { type: "object", properties: HOST_PROP },
        run: async (a) => {
          const p = openSeo(a.host);
          const rows = rankRows(p.ranks);
          return rows.length ? `${p.host}\nkeyword | position | change | checked\n${rows.map((r) => `${clip(r.keyword, 80)} | ${pos(r.latest)} | ${r.change === null ? "first reading" : r.change > 0 ? `up ${r.change}` : r.change < 0 ? `down ${-r.change}` : "no change"} | ${r.date}`).join("\n")}` : `${p.host} has no positions logged yet.`;
        },
      },
      {
        name: "seo_backlinks", description: "The latest backlink reading of a website (links, referring sites, domain rank, spam score) and the change since the reading before it.", readOnly: true,
        inputSchema: { type: "object", properties: HOST_PROP },
        run: async (a) => {
          const p = openSeo(a.host);
          const list = p.backlinks ?? [];
          const last = list[list.length - 1], prev = list[list.length - 2];
          if (!last) return `${p.host} has no backlink reading yet.`;
          const d = (n: number | null, b: number | null | undefined) => (n === null || b === null || b === undefined ? "" : ` (${n - b >= 0 ? "+" : ""}${n - b})`);
          return `${p.host}, read ${last.date}: ${last.backlinks ?? "?"} backlinks${d(last.backlinks, prev?.backlinks)}, ${last.referringDomains ?? "?"} referring sites${d(last.referringDomains, prev?.referringDomains)}, domain rank ${last.rank ?? "?"}, spam score ${last.spamScore ?? "?"}%, new ${last.newBacklinks ?? "?"}, lost ${last.lostBacklinks ?? "?"}, broken ${last.brokenBacklinks ?? "?"}.`;
        },
      },
      {
        name: "seo_ai_visibility", description: "How often AI engines (ChatGPT, Gemini, Google AI and others the owner recorded) name or link a website when asked its tracked questions, by engine, with the sites they cite most.", readOnly: true,
        inputSchema: { type: "object", properties: HOST_PROP },
        run: async (a) => {
          const p = openSeo(a.host);
          const pb = getPlaybook(p.host);
          const v = visibility(pb.data.runs, pb.data.prompts);
          if (!v.all.runs) return `${p.host} has no AI answers recorded yet.`;
          const src = sourceMap(pb.data.runs, pb.competitors).flatMap((g) => g.domains).sort((x, y) => y.n - x.n).slice(0, 5).map((d) => `${d.domain} (${d.n})`);
          return [`${p.host}: named or linked in ${v.all.rate}% of ${v.all.runs} answers; linked to the site in ${v.all.linkRate}%.${v.small ? " Small sample: treat it as a hint." : ""}`,
            ...v.byEngine.map((e) => `${ENGINE_LABEL[e.engine]}: ${e.v.rate}% of ${e.v.runs}`), `Most cited sites: ${src.join(", ") || "none"}`].join("\n");
        },
      },
      {
        name: "seo_audit_scores", description: "The latest finished audit of a website: its SEO, AEO and GEO scores out of 100 and the date.", readOnly: true,
        inputSchema: { type: "object", properties: HOST_PROP },
        run: async (a) => {
          const p = openSeo(a.host);
          const s = listScans().filter((x) => x.host === p.host && x.status === "ready" && x.mode !== "draft").sort((x, y) => y.createdAt - x.createdAt)[0];
          return s ? `${p.host}, audited ${day(s.createdAt)} (${s.depth} scan): SEO ${s.scores.seo ?? "not measured"}, AEO ${s.scores.aeo ?? "not measured"}, GEO ${s.scores.geo ?? "not measured"}.` : `${p.host} has no finished audit yet.`;
        },
      },
      {
        name: "request_position_check", description: "Ask for a fresh Google position check of the keywords already tracked for a website (at most 10). It costs credits, so a person must approve it first; nothing is looked up until they do.", readOnly: false, applyOnApproval: true,
        inputSchema: { type: "object", properties: HOST_PROP },
        run: async (a) => {
          const p = openSeo(a.host);
          const plan = planRankCheck(p.id, {});
          if (!plan.ok) throw new Error(plan.error);
          const out = await metered(currentWorkspace(), "seo-geo-rank", () => runRankCheck(plan.plan), { units: plan.plan.keywords.length });
          if (!out.ok) throw new Error(out.error);
          return `Checked ${out.value.checked} keyword${out.value.checked === 1 ? "" : "s"} for ${p.host}${out.value.failed ? `; ${out.value.failed} could not be checked` : ""}. Use seo_rankings to read the positions.`;
        },
      },
      {
        name: "request_ai_check", description: "Ask for a fresh check of what ChatGPT, Gemini and Google AI answer to the website's tracked questions (up to 12 answers). It costs credits, so a person must approve it first; nothing is asked until they do.", readOnly: false, applyOnApproval: true,
        inputSchema: { type: "object", properties: HOST_PROP },
        run: async (a) => {
          const p = openSeo(a.host);
          const plan = planAiRun(p.host, {});
          if (!plan.ok) throw new Error(plan.error);
          const out = await metered(currentWorkspace(), "seo-geo-ai-run", () => runAiRun(plan.plan), { units: plan.plan.jobs.length });
          if (!out.ok) throw new Error(out.error);
          return `Recorded ${out.value.recorded} AI answer${out.value.recorded === 1 ? "" : "s"} for ${p.host}${out.value.failed ? `; ${out.value.failed} could not be asked` : ""}. Use seo_ai_visibility to read the result.`;
        },
      },
    ],
  },
];
