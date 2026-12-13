// "Also find new people on Google": when the Prospects form (job title, location, skills, company, ...) is searched in the LinkedIn database,
// this runs a Google search for the same people, has the LM Studio search agent read each result's META TITLE and META DESCRIPTION, and
// saves the people it finds to the LinkedIn database. The database search that follows then shows them with everyone else.
//   form filters -> Google operators (written by the agent, or by the built-in rules) -> Google results (an official search API)
//   -> the agent extracts name, job title, company, place, email and phone from each result's text -> LinkedIn database
// The place in the form is enforced: a result is saved only if its own text shows it. The built-in rules and reader are the fallback at
// every step, so a search never fails because the agent is off. Google itself is reached only through lib/outreach/serp-provider.ts.

import { askLmStudio } from "./lmstudio";
import { captureToDatabase } from "./linkedin";
import { builtinSerp, captureProfiles, type LeftOut, type Metered, SERP_SYSTEM } from "./extras";
import { cleanFilters, isEmpty, parseQuery, type Filters } from "./search";
import { buildQuery, cleanSerp, emptySerp, enrichWithAgent, needFrom, type SerpNeed, type SerpQuery } from "./serp";
import { fetchSerp, googleUsage, serpProvider, SERP_RESULTS_PER_PAGE, SERP_SETUP_HINT, SERPENT_MAX, type SerpFetch } from "./serp-provider";
import { cleanText } from "./model";
import { dialCodeFor, googleCountry, type GoogleCountry } from "./dial-codes";
import { newId } from "./model";
import { logSearch } from "./li-hub";
import { mutate } from "./store";
import { planVariants, type Variant } from "./serp-plan";
import { browserFallbackOn, browserFirst, browserPaused, fetchRecruitmentGeek } from "./rg-browser";
import { locationTerms, repo, type LiRecord } from "./linkedin-db";

const LABEL_OF: Record<string, string> = { decodo: "Decodo", brightdata: "Bright Data", "google-cse": "Google Programmable Search", dataforseo: "DataForSEO", recruitmentgeek: "Recruitment Geek (browser)" };
const today = (now: number) => new Date(now).toISOString().slice(0, 10);
const countGoogle = (now: number) => mutate((db) => { db.googleSearch = db.googleSearch.day === today(now) ? { day: db.googleSearch.day, n: db.googleSearch.n + 1 } : { day: today(now), n: 1 }; });

const phrase = (t: string): string => (/\s/.test(t) ? `"${t.replace(/"/g, "")}"` : t);
const orList = (a: string[]): string => a.map((x) => x.trim()).filter(Boolean).map(phrase).join(" OR ");

/** The Prospects form as Google operators, by rules: job titles and levels in the headline, skills in the description, the place and company as words. */
export function serpFromFilters(f: Filters): SerpQuery {
  const q = emptySerp();
  q.intitle = orList([...f.jobTitles, ...f.levels]);
  q.intext = orList([...f.skills, ...f.specialities]);
  q.location = f.locations.filter(Boolean).join(", ");
  q.email = f.email; // e.g. "@gmail.com": profiles whose text shows such an address
  q.phone = f.phoneCode; // e.g. "+91": and a number with that country code
  q.any = [f.company ? phrase(f.company) : "", [f.firstName, f.lastName].filter(Boolean).join(" ") ? phrase([f.firstName, f.lastName].filter(Boolean).join(" ")) : ""].filter(Boolean).join(" ");
  return q;
}

/** The form in words, for the agent. */
export function describeFilters(f: Filters): string {
  const parts = [
    f.jobTitles.length ? `job titles: ${f.jobTitles.join(", ")}` : "", f.levels.length ? `management level: ${f.levels.join(", ")}` : "", f.departments.length ? `department: ${f.departments.join(", ")}` : "",
    f.locations.length ? `location: ${f.locations.join(", ")}` : "", f.industries.length ? `industry: ${f.industries.join(", ")}` : "", f.skills.length ? `skills: ${f.skills.join(", ")}` : "",
    f.specialities.length ? `specialities: ${f.specialities.join(", ")}` : "", f.email ? `email provider: ${f.email}` : "", f.phoneCode ? `phone country code: ${f.phoneCode}` : "", f.company ? `company: ${f.company}` : "", [f.firstName, f.lastName].filter(Boolean).length ? `name: ${[f.firstName, f.lastName].filter(Boolean).join(" ")}` : "",
  ].filter(Boolean);
  return cleanText(`Find people with ${parts.join("; ")}`, 300);
}

export interface GoogleFound {
  ok: true;
  /** True when nothing was searched (not set up, over today's number, or Google could not be reached): the database search still runs. */
  skipped: boolean;
  why: string;
  q: string;
  page: number;
  found: number;
  /** Why the people found were saved to the list but not to the LinkedIn database (after one retry); "" when they were. */
  dbError: string;
  /** Every result the search service returned, LinkedIn or not (a gap with `found` means links that were not recognised as LinkedIn profiles). */
  results: number;
  added: number;
  duplicates: number;
  /** Results that did not show the place asked for. */
  filtered: number;
  /** Results the LM Studio agent read. */
  readBy: number;
  engine: string;
  /** The search service that answered, and the country Google was searched from ("" when the service picked one). */
  provider: string;
  country: string;
  used: number;
  limit: number;
  /** The people this search found that are in the LinkedIn database (new and already saved), as saved: shown in the results table. */
  rows: LiRecord[];
  /** Query variants (strict to loose) there are for this search, the one that ran, and what it changed. */
  variants: number; variant: number; variantLabel: string;
  /** Where the results returned went: LinkedIn people, other LinkedIn links (posts, jobs, schools), other sites; and whether the AI agent read them. */
  diag: { people: number; companies: number; otherLinkedin: number; otherSites: number; hosts: string[]; agentRead: boolean; /** Why the AI agent did not answer ("" when it did or was not asked). */ agentWhy: string };
  /** Who was not saved, and which of email, phone or location their text did not show. */
  leftOut: LeftOut[];
}
type Fail = { ok: false; status: number; error: string };
const skip = (why: string, page: number, now: number): GoogleFound => ({ ok: true, skipped: true, why, q: "", page, found: 0, results: 0, dbError: "", added: 0, duplicates: 0, filtered: 0, readBy: 0, engine: "none", provider: "", country: "", rows: [], variants: 1, variant: 0, variantLabel: "", diag: { people: 0, companies: 0, otherLinkedin: 0, otherSites: 0, hosts: [], agentRead: false, agentWhy: "" }, leftOut: [], ...googleUsage(now) });

export interface Deps { byUrls?: (urls: string[]) => Promise<LiRecord[]>; fetchSerp?: (q: string, page: number, country?: GoogleCountry | null, size?: number) => Promise<SerpFetch>; provider?: () => string | null; captureToDatabase?: typeof captureToDatabase; ask?: typeof askLmStudio; now?: number; configured?: () => boolean; browserFetch?: (q: string, page: number) => Promise<SerpFetch>; browserOn?: () => boolean }


// ── The plan of one search ───────────────────────────────────────────────────

interface Planned { query: SerpQuery; engine: string; why: string; plan: Variant[] }
const plans = new Map<string, { at: number; planned: Planned }>();
const PLAN_MS = 10 * 60_000;

/** The query and its variants for a form or sentence. The agent writes the operators (and up to three other wordings) when asked; otherwise, or when it
 *  does not answer, the rules do. Kept for ten minutes so the pages and variants of one search all see the same list. */
async function planFor(f: Filters, sentence: string, useAi: boolean, cacheOff: unknown, ask: typeof askLmStudio, strict = false): Promise<Planned> {
  const key = JSON.stringify([f, sentence, useAi, strict]);
  const hit = cacheOff ? undefined : plans.get(key);
  if (hit && Date.now() - hit.at < PLAN_MS) return hit.planned;
  let query = sentence ? { ...builtinSerp(sentence) } : serpFromFilters(f);
  let engine = "builtin", why = "";
  const extras: SerpQuery[] = [];
  const settle = (q: SerpQuery): SerpQuery => ({ ...q, email: q.email || f.email, phone: q.phone || f.phoneCode });
  if (useAi) {
    const r = await ask(SERP_SYSTEM, sentence || describeFilters(f), 900).catch((): { json: null; why: string } => ({ json: null, why: "The AI agent could not be reached." }));
    if (r.json) {
      const made = cleanSerp({ ...r.json, site: query.site });
      if (buildQuery(made).q.replace(/^site:\S+\s*/, "")) {
        query = made; engine = "lmstudio";
        const alts = Array.isArray(r.json.alternatives) ? (r.json.alternatives as unknown[]) : [];
        for (const a of alts.slice(0, 3)) { const x = settle(cleanSerp({ ...(a as object), site: query.site })); if (buildQuery(x).q.replace(/^site:\S+\s*/, "")) extras.push(x); }
      } else why = "The AI agent answered with an empty search, so the built-in rules were used.";
    } else why = (r as { why?: string }).why || "The AI agent did not answer, so the built-in rules were used.";
  }
  // The address provider and phone code from the form go into the Google search whichever way the operators were written.
  query = settle(query);
  const planned: Planned = { query, engine, why, plan: planVariants(query, locationTerms(f.locations), 6, extras, !strict) };
  if (!cacheOff) { if (plans.size >= 50) plans.delete(plans.keys().next().value as string); plans.set(key, { at: Date.now(), planned }); }
  return planned;
}

export interface FindOpts { listId?: string; kind?: "google" | "goal"; goal?: string; /** Which query variant to run (0 = the exact search); see serp-plan.ts. */ variant?: number; /** Keep the email and phone terms in every Google query (few people, each showing one) instead of widening to title and place after the first query. */ strict?: boolean }

export async function googleFind(filtersRaw: unknown, pageRaw: unknown, useAi: boolean, meter: Metered, deps: Deps = {}, textRaw?: unknown, opts: FindOpts = {}): Promise<GoogleFound | Fail> {
  const now = deps.now ?? Date.now();
  const page = Math.min(9, Math.max(0, Math.floor(Number(pageRaw) || 0)));
  const f = cleanFilters(filtersRaw);
  // The plain-words box sends the sentence too: the operators are then written from the sentence itself, and the filters (read from the same
  // sentence) only supply the place that is enforced on what is saved.
  const sentence = cleanText(textRaw, 300);
  if (isEmpty(f) && !sentence) return { ok: false, status: 400, error: "Fill in at least one filter first." };
  // When the paid search services are out of today's searches, or none is set up, the same search is read in a browser from recruitmentgeek.com's
  // LinkedIn Xray page (not Google's own pages). The AI Employee still writes the operators and reads every result.
  const fallback = (deps.browserOn ?? browserFallbackOn)();
  const usage = googleUsage(now);
  const configured = (deps.configured ?? (() => serpProvider() !== null))();
  // recruitmentgeek.com in Chromium is the first choice; if it is paused (a robot check) or fails, the paid services take over for the search.
  const first = deps.browserFetch || deps.browserOn ? fallback : deps.fetchSerp ? false : browserFirst() && !browserPaused(); // a test that supplies its own search never opens a real browser
  // The daily number counts queries (a variant's first page), not pages: later pages of a query already counted are not stopped by it, and only go to the
  // browser when the number is passed, not when it was just reached by this very query.
  const overLimit = page === 0 ? usage.used >= usage.limit : usage.used > usage.limit;
  const viaBrowser = fallback && (first || !configured || overLimit);
  if (!configured && !viaBrowser) return skip(SERP_SETUP_HINT, page, now);
  if (!viaBrowser && page > 0 && (deps.provider ?? serpProvider)() === "serpent") return skip("Serpent already read all 100 Google results (ten pages) in the first search. Change the filters to find more people.", page, now);
  if (!viaBrowser && overLimit) return skip(`You've used your ${usage.limit} Google searches for today. The saved database is still searched.`, page, now);

  const ask = deps.ask ?? askLmStudio;
  let usedPaid = !viaBrowser;
  let agentWhy = "";
  const out = await meter(async () => {
    // 1. The operators: the agent writes them from the form (and a few other wordings); the built-in rules are the fallback. The plan is kept for a
    //    few minutes so every page of every variant of one search reads the same list, however the agent happens to answer each time.
    const planned = await planFor(f, sentence, useAi, deps.ask ? ask : null, ask, opts.strict === true);
    agentWhy = planned.why;
    let query = planned.query, engine = planned.engine;
    const plan = planned.plan;
    const vi = Math.min(plan.length - 1, Math.max(0, Math.floor(Number(opts.variant) || 0)));
    query = plan[vi].query;
    const built = buildQuery(query);
    // 2. Google's results for page `page`: meta title, meta description and link.
    // Google is searched from the country of the phone code (or of the place), as a person there would see it: "Kolkata" "+91" from the United States finds few.
    const country = googleCountry(f.phoneCode || query.phone.trim() || dialCodeFor(f.locations));
    // Serpent gives up to 100 results (ten Google pages) in one call, so one search reads them all; the others give one page of ten.
    const size = (deps.provider ?? serpProvider)() === "serpent" ? SERPENT_MAX : SERP_RESULTS_PER_PAGE;
    let got = viaBrowser
      ? await (deps.browserFetch ?? fetchRecruitmentGeek)(built.q, page)
      : await (deps.fetchSerp ?? ((q, p, c, n) => fetchSerp(q, p, undefined, undefined, c, n)))(built.q, page, country, size);
    let paid = !viaBrowser;
    if (viaBrowser && !got.ok && configured && !overLimit && !(page > 0 && (deps.provider ?? serpProvider)() === "serpent")) { // the browser search failed: the paid service answers instead
      const again = await (deps.fetchSerp ?? ((q, p, c, n) => fetchSerp(q, p, undefined, undefined, c, n)))(built.q, page, country, size);
      if (again.ok) { got = again; paid = true; }
    }
    if (!got.ok) throw new Error(`__skip__${got.error}`);
    usedPaid = paid;
    // 3. The agent reads each result; the place in the form is enforced on what is saved.
    const need: SerpNeed = { ...needFrom({ location: plan[vi].places.join(", ") }), email: [], phone: [] };
    const dial = /^\+\d{1,3}$/.test(f.phoneCode) ? f.phoneCode : /^\+\d{1,3}$/.test(query.phone.trim()) ? query.phone.trim() : "";
    const hostOf = (u: string): string => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return "?"; } };
    const isIn = (u: string) => /linkedin\.com\/in\//i.test(u), isCo = (u: string) => /linkedin\.com\/company\//i.test(u);
    const others = got.items.filter((x) => !isIn(x.url) && !isCo(x.url));
    const diag = { people: got.items.filter((x) => isIn(x.url)).length, companies: got.items.filter((x) => isCo(x.url)).length, otherLinkedin: others.filter((x) => /linkedin\.com/i.test(x.url)).length, otherSites: others.filter((x) => !/linkedin\.com/i.test(x.url)).length, hosts: [...new Set(others.map((x) => hostOf(x.url)))].slice(0, 5), agentRead: false, agentWhy: "" };
    const items = got.items.filter((x) => /linkedin\.com\/(in|company)\//i.test(x.url)).map((x) => ({ kind: "serp" as const, title: x.title, snippet: x.snippet, url: x.url, need, dial }));
    let readBy = 0, added = 0, duplicates = 0, filtered = 0, dbError = "";
    let leftOut: LeftOut[] = [];
    let rows: LiRecord[] = [];
    if (items.length) {
      const e = await enrichWithAgent(items, (system, sentence, max, payload) => (deps.ask ?? askLmStudio)(system, sentence, max, payload));
      readBy = e.read; diag.agentRead = e.read > 0; if (e.why && !agentWhy) agentWhy = e.why;
      const r = captureProfiles(e.items, now, { listId: opts.listId });
      if (r.ok) {
        added = r.added; duplicates = r.duplicates; filtered = r.filtered; leftOut = r.leftOut;
        // The people are in the list already; the LinkedIn database is what the search that follows reads, so a failed write is tried once more and
        // then said, never dropped (it once left 15 saved people out of the search with no word).
        const toDb = deps.captureToDatabase ?? captureToDatabase;
        let db = await toDb(r.records);
        if (!db.ok) db = await toDb(r.records);
        if (!db.ok) dbError = db.error;
        // The people found, as the database now holds them (with their saved ids), in Google's order: the table shows these even when the
        // database filters (job title words, place spelling) would not match them.
        const urls = r.records.filter((x) => x.kind === "person").map((x) => x.url);
        if (db.ok && urls.length) {
          const got = await (deps.byUrls ?? (async (u: string[]) => (await repo()).byUrls(u)))(urls).catch(() => [] as LiRecord[]);
          const at = new Map(urls.map((u, i) => [u, i]));
          rows = got.filter((x) => at.has(x.url)).sort((a, b) => at.get(a.url)! - at.get(b.url)!);
        }
      }
    }
    diag.agentWhy = readBy ? "" : agentWhy;
    return { q: built.q, provider: LABEL_OF[got.provider] ?? got.provider, country: country?.name ?? "", found: items.length, results: got.items.length, added, duplicates, filtered, readBy, dbError, rows, engine: readBy ? "lmstudio" : engine, variants: plan.length, variant: vi, variantLabel: plan[vi].label, diag, leftOut };
  });
  if (!out.ok) {
    const at = out.error.indexOf("__skip__");
    if (at >= 0) return skip(out.error.slice(at + 8), page, now);
    return { ok: false, status: out.status, error: out.error };
  }
  if (usedPaid && page === 0) countGoogle(now); // one paid query is one count, whatever its pages; a browser search costs nothing, so it is not counted
  logSearch({ at: now, kind: opts.kind ?? "google", q: out.value.q, page, found: out.value.found, added: out.value.added, filtered: out.value.filtered, readBy: out.value.readBy, engine: out.value.engine, goal: opts.goal, listId: opts.listId });
  return { ok: true, skipped: false, why: "", page, ...out.value, ...googleUsage(now) };
}

// ── A goal for the AI Employee ───────────────────────────────────────────────

export const GOAL_MAX_PAGES = (): number => Math.min(10, Math.max(1, Number(process.env.OUTREACH_GOAL_MAX_PAGES) || 5));

export interface GoalInput { goal?: unknown; target?: unknown; listId?: unknown; listName?: unknown; useAi?: unknown }
export interface GoalResult {
  ok: true;
  listId: string;
  listName: string;
  /** Google results pages searched, LinkedIn results read, people saved to the list (new ones), and people already saved before. */
  pages: number; found: number; added: number; duplicates: number; filtered: number; readBy: number;
  q: string;
  /** Why it stopped: "target" reached, "no-more" results, "limit" (pages or today's number), or "skipped" (Google not set up). */
  stopped: "target" | "no-more" | "limit" | "skipped";
  why: string;
}

/** The AI Employee works to a goal such as "Find 50 freelance digital marketers in India": the LM Studio agent writes the Google operators from the
 *  goal, Google is searched page by page, each result's title and description is read, and the people are saved to the chosen list until the number
 *  asked for is reached or the results run out. Every page is one search in the AI Employee's search count. */
export async function runGoal(input: GoalInput, meter: Metered, deps: Deps = {}): Promise<GoalResult | Fail> {
  const goal = cleanText(input.goal, 300);
  if (!goal) return { ok: false, status: 400, error: "Describe the goal first, for example: Find 50 freelance digital marketers in India." };
  const target = Math.min(100, Math.max(5, Math.round(Number(input.target)) || 50));
  const useAi = input.useAi !== false;
  const filters = parseQuery(goal).filters;
  // The list the people go to: the one chosen, or a new one named after the goal.
  const chosen = typeof input.listId === "string" ? input.listId : "";
  const made = mutate((db) => {
    const found = db.lists.find((l) => l.id === chosen);
    if (found) return { id: found.id, name: found.name };
    const name = cleanText(input.listName, 80) || `AI Employee: ${goal.slice(0, 50)}`;
    const list = { id: newId("ls"), name, createdAt: deps.now ?? Date.now() };
    db.lists.push(list);
    return { id: list.id, name: list.name };
  });
  let pages = 0, found = 0, added = 0, duplicates = 0, filtered = 0, readBy = 0;
  let q = "", why = "", stopped: GoalResult["stopped"] = "limit";
  const maxPages = Math.min(GOAL_MAX_PAGES(), Math.ceil(target / 10) + 1);
  for (let page = 0; page < maxPages; page++) {
    const r = await googleFind(filters, page, useAi, meter, deps, goal, { listId: made.id, kind: "goal", goal });
    if (!r.ok) return r;
    if (r.skipped) { why = r.why; stopped = pages ? "limit" : "skipped"; break; }
    pages++; found += r.found; added += r.added; duplicates += r.duplicates; filtered += r.filtered; readBy += r.readBy; q = r.q;
    if (added >= target) { stopped = "target"; break; }
    if (r.found === 0) { stopped = "no-more"; break; }
    if (page === maxPages - 1) stopped = "limit";
  }
  return { ok: true, listId: made.id, listName: made.name, pages, found, added, duplicates, filtered, readBy, q, stopped, why };
}
