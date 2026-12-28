// Asking GMB Everywhere what is wrong with a business's Google profile, and turning its answer into findings for the report.
//
// GMB Everywhere's own tools decide what is checked; this file only (1) picks the read-only tools that look at one profile, (2) fills their inputs from the
// business we are auditing, never guessing a required value, and (3) reads the answer into the same Check shape as the rest of the Google profile audit.
// It never calls a tool that could change the profile (post, reply, update, delete...).

import type { BusinessInput } from "../analyze";
import type { Check, CheckStatus } from "../deep";
import type { GmbeFacts } from "../profile-points";
import { callTool, GmbeAuthError, listTools, type ToolInfo } from "./client";
import { accessToken, cachedTools, markSignedOut, saveTools } from "./store";

type F = typeof fetch;
export const SOURCE = "GMB Everywhere";

const WRITES = /(^|[_\-\s])(create|add|update|edit|delete|remove|post|publish|reply|respond|send|submit|schedule|set|change|upload|approve|suggest[_-]?edit|bulk|import)([_\-\s]|$)/i;
const LOOKS: [RegExp, number][] = [[/audit/, 5], [/health/, 4], [/analy[sz]/, 3], [/optimi[sz]/, 3], [/(profile|listing|gbp|gmb|business)/, 2], [/(check|score|insight|review|flaw|issue|recommend)/, 1]];

/** The tools worth running for an audit, best first. Anything that could write is left out even when it is not marked read-only. */
export function pickAuditTools(tools: ToolInfo[], max = 3): ToolInfo[] {
  return tools
    .filter((t) => !WRITES.test(t.name) && !(t.readOnly === false && /^(create|update|delete|post|reply)/i.test(t.name)))
    .map((t) => ({ t, s: LOOKS.reduce((n, [re, w]) => n + (re.test(`${t.name} ${t.description}`.toLowerCase()) ? w : 0), 0) + (t.readOnly ? 1 : 0) }))
    .filter((x) => x.s >= 3)
    .sort((a, b) => b.s - a.s)
    .slice(0, max)
    .map((x) => x.t);
}

/** The tool's inputs from what we know about the business, or null when a REQUIRED input has nothing to fill it (so we skip the tool instead of guessing). */
export function argsFor(tool: ToolInfo, biz: BusinessInput): Record<string, unknown> | null {
  const props = ((tool.schema as { properties?: Record<string, { type?: string; enum?: unknown[]; description?: string }> }).properties) ?? {};
  const out: Record<string, unknown> = {};
  const q = [biz.name, biz.city].filter(Boolean).join(" ");
  for (const [key, def] of Object.entries(props)) {
    const k = key.toLowerCase().replace(/[^a-z]/g, "");
    let v: unknown;
    if (/placeid|cid|googleid|gmbid|locationid/.test(k)) v = biz.placeId;
    else if (/mapsurl|maplink|gmburl|profileurl|listingurl|googlemaps/.test(k)) v = biz.mapsUrl;
    else if (/website|domain|site|^url$|^link$/.test(k)) v = /^(url|link)$/.test(k) ? biz.mapsUrl ?? biz.website : biz.website;
    else if (/^(query|search|keyword|term|q)$/.test(k)) v = q;
    else if (/(businessname|companyname|^name$|^business$|^company$|placename)/.test(k)) v = biz.name;
    else if (/(city|location|address|area|region)/.test(k)) v = biz.city;
    else if (/(category|type)/.test(k)) v = biz.category;
    else if (/phone/.test(k)) v = biz.phone;
    if (v === undefined || v === "" || v === null) {
      if (tool.required.includes(key)) { const first = def?.enum?.[0]; if (first !== undefined) v = first; else return null; } else continue;
    }
    out[key] = def?.type === "number" || def?.type === "integer" ? Number(v) : def?.type === "string" || !def?.type ? String(v) : v;
  }
  for (const r of tool.required) if (!(r in out)) return null;
  return out;
}

// ─── reading the answer ──────────────────────────────────────────────────────────────────────────────────────────────

const clip = (s: unknown, n: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, n) : typeof s === "number" ? String(s) : "");
const field = (o: Record<string, unknown>, keys: RegExp): unknown => { for (const [k, v] of Object.entries(o)) if (keys.test(k) && v != null && typeof v !== "object") return v; return undefined; };
function statusOf(sev: string, hint: string): CheckStatus {
  const s = `${sev} ${hint}`.toLowerCase();
  if (/(pass|ok|good|done|complete|strong|great|success)/.test(sev.toLowerCase())) return "pass";
  if (/(critical|high|severe|fail|error|missing|urgent|bad|poor)/.test(s)) return "fail";
  return "warn";
}

type Item = { title: string; detail: string; fix: string; sev: string };
const ISSUE_KEYS = /(issue|problem|flaw|weakness|gap|missing|warning|error|recommend|suggest|opportunit|improv|todo|action|finding|insight|check)/i;
const GOOD_KEYS = /(strength|passed|good|positive|complete)/i;

function fromValue(v: unknown, kindOk: boolean, out: Item[], depth = 0): void {
  if (depth > 4 || out.length > 40) return;
  if (typeof v === "string") { const t = clip(v, 300); if (t.length > 8) out.push({ title: t.length > 90 ? `${t.slice(0, 87).trimEnd()}…` : t, detail: t.length > 90 ? t : "", fix: "", sev: kindOk ? "pass" : "" }); return; }
  if (Array.isArray(v)) { for (const x of v.slice(0, 40)) fromValue(x, kindOk, out, depth + 1); return; }
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    const title = clip(field(o, /^(title|name|issue|problem|label|check|field|item|area|category)$/i), 120);
    const detail = clip(field(o, /^(detail|details|description|message|reason|explanation|summary|finding|text)$/i), 300);
    const fix = clip(field(o, /^(fix|recommendation|recommend|action|how|solution|suggestion|advice|next_?step)$/i), 300);
    const sev = clip(field(o, /^(severity|priority|impact|status|level|result)$/i), 30);
    if (title || detail) { out.push({ title: title || detail.slice(0, 90), detail: title ? detail : "", fix, sev: kindOk && !sev ? "pass" : sev }); return; }
    for (const [k, x] of Object.entries(o)) { if (ISSUE_KEYS.test(k) || GOOD_KEYS.test(k) || depth === 0) fromValue(x, GOOD_KEYS.test(k), out, depth + 1); }
  }
}

/** One tool's answer as findings. JSON is read by its structure; plain text by its bullet or numbered lines. */
export function parseChecks(text: string, tool: string): Check[] {
  const items: Item[] = [];
  let json: unknown;
  try { json = JSON.parse(text); } catch { /* plain text */ }
  if (json !== undefined) fromValue(json, false, items);
  else for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:[-*•✓✗✔✘⚠]|\d+[.)])\s+(.{8,})$/u);
    if (m) { const t = clip(m[1].replace(/^\*\*(.+?)\*\*[:\s-]*/, "$1: "), 300); items.push({ title: t.length > 90 ? `${t.slice(0, 87).trimEnd()}…` : t, detail: t.length > 90 ? t : "", fix: "", sev: /^\s*[✓✔]/u.test(line) ? "pass" : "" }); }
  }
  const seen = new Set<string>();
  return items.filter((i) => { const k = i.title.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 14).map((i, n) => ({
    id: `gmbe-${tool}-${n}`.slice(0, 60), label: i.title, status: statusOf(i.sev, i.title), detail: i.detail || (i.fix ? "" : "Reported by GMB Everywhere."), fix: i.fix, source: SOURCE,
  }));
}

/**
 * The facts GMB Everywhere's answer states outright (claimed, verified, ids, services). It reads JSON by key and plain text by "Key: value" lines; a fact the answer does not
 * clearly state is left out, so the report says "not checked" instead of guessing.
 */
export function parseGmbeFacts(text: string): GmbeFacts {
  const found = new Map<string, unknown>();
  const key = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, "");
  const keep = (k: string, v: unknown) => { const n = key(k); if (n && !found.has(n)) found.set(n, v); };
  const walk = (v: unknown, depth = 0) => {
    if (depth > 5 || v === null || typeof v !== "object") return;
    if (Array.isArray(v)) { for (const x of v.slice(0, 40)) walk(x, depth + 1); return; }
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) { keep(k, x); walk(x, depth + 1); }
  };
  let parsed: unknown;
  // Ids such as the CID have 19 digits, more than a JavaScript number holds exactly: read them as text, so none is rounded.
  try { parsed = JSON.parse(text.replace(/(:\s*)(-?\d{16,})(?=\s*[,}\]])/g, "$1\"$2\"")); } catch { /* plain text */ }
  if (parsed !== undefined) walk(parsed);
  else for (const line of text.split(/\r?\n/)) { const m = line.match(/^\s*(?:[-*•]\s*)?\**([A-Za-z][A-Za-z0-9 _()\/-]{1,40}?)\**\s*:\s*\**(.+?)\**\s*$/); if (m) keep(m[1], m[2]); }
  const get = (...names: string[]) => { for (const n of names) if (found.has(n)) return found.get(n); return undefined; };
  const str = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
  const bool = (v: unknown): boolean | null => {
    if (typeof v === "boolean") return v;
    const s = str(v).toLowerCase();
    if (!s) return null;
    if (/^(no|false|unclaimed|not (claimed|verified)|unverified)\b/.test(s)) return false;
    if (/^(yes|true|claimed|verified)\b/.test(s)) return true;
    return null;
  };
  const out: GmbeFacts = {};
  const claimed = bool(get("isclaimed", "claimed", "claimstatus", "businessstatus"));
  if (claimed !== null) out.claimed = claimed;
  const verified = bool(get("isverified", "verified", "isbusinessverified", "verificationstatus"));
  if (verified !== null) out.verified = verified;
  const kg = str(get("kgid", "knowledgepanelid", "kgmid", "knowledgegraphid"));
  if (/^\/[gm]\/[A-Za-z0-9_]+$/.test(kg)) out.kgId = kg;
  const place = str(get("placeid"));
  if (/^ChIJ[A-Za-z0-9_-]{16,}$/.test(place)) out.placeId = place;
  const cid = str(get("cid", "cidvalue", "cidnumber"));
  if (/^\d{5,25}$/.test(cid)) out.cid = cid;
  const profile = str(get("businessprofileid", "profileid"));
  if (/^\d{5,25}$/.test(profile)) out.profileId = profile;
  const services = get("services", "servicelist");
  if (Array.isArray(services)) out.services = services.map((s) => (typeof s === "string" ? s : str((s as { name?: unknown })?.name))).map((s) => s.trim()).filter(Boolean).slice(0, 30);
  else if (typeof services === "string") out.services = /^(none|not found|no services?( found)?|services? not found|n\/a|-)\.?$/i.test(services.trim()) ? [] : services.split(/[,;|]/).map((s) => s.trim()).filter(Boolean).slice(0, 30);
  return out;
}

export interface GmbeResult { connected: boolean; checks: Check[]; tools: string[]; note: string; /** What its answers stated about the profile (claimed, ids, services). */ facts?: GmbeFacts }

/** Runs GMB Everywhere's profile tools for this business. Never throws: an audit must finish even when GMB Everywhere is slow, signed out or answers oddly. */
export async function gmbEverywhereChecks(biz: BusinessInput, f: F = fetch): Promise<GmbeResult | null> {
  const token = await accessToken(f).catch(() => null);
  if (!token) return null;
  try {
    let tools = cachedTools();
    if (!tools.length) { tools = await listTools(token, f); saveTools(tools); }
    const chosen = pickAuditTools(tools);
    if (!chosen.length) return { connected: true, checks: [], tools: [], note: "GMB Everywhere is connected, but none of its tools audits a single Google profile." };
    const checks: Check[] = [], used: string[] = [], facts: GmbeFacts = {};
    for (const t of chosen) {
      const args = argsFor(t, biz);
      if (!args) continue;
      const r = await callTool(token, t.name, args, f);
      if (!r.ok || !r.text) continue;
      for (const [k, v] of Object.entries(parseGmbeFacts(r.text))) if ((facts as Record<string, unknown>)[k] === undefined) (facts as Record<string, unknown>)[k] = v;
      const got = parseChecks(r.text, t.name);
      if (got.length) { checks.push(...got); used.push(t.name); }
    }
    const seen = new Set<string>();
    const unique = checks.filter((c) => { const k = c.label.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 20);
    return { connected: true, checks: unique, tools: used, facts, note: unique.length ? `${unique.length} finding${unique.length === 1 ? "" : "s"} from GMB Everywhere.` : "GMB Everywhere was asked about this profile but reported nothing we could read." };
  } catch (e) {
    if (e instanceof GmbeAuthError) { markSignedOut(); return { connected: false, checks: [], tools: [], note: "The GMB Everywhere sign-in ended. Connect it again in AI Audit." }; }
    return { connected: true, checks: [], tools: [], note: "GMB Everywhere could not be reached for this audit." };
  }
}
