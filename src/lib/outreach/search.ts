// Prospect and company search over the people you have saved in Outreach. There is no outside people database behind this: a filter
// matches what is on the record (or, for management level and department, what the job title says). Pure and testable.

import { DEPARTMENTS, INDUSTRIES, LEVELS, SIZES, type Prospect } from "./model";
import { cleanDialCode, cleanEmailDomain } from "./dial-codes";
import { correctPlace } from "./place-names";

export interface Filters {
  jobTitles: string[];
  levels: string[];
  departments: string[];
  locations: string[];
  industries: string[];
  skills: string[];
  sizes: string[];
  revenueFrom?: number; revenueTo?: number;
  specialities: string[];
  foundedFrom?: number; foundedTo?: number;
  company: string;
  firstName: string;
  lastName: string;
  /** Google search terms, not database columns: an address provider ("@gmail.com") and a phone country code ("+91") added to the Google search. */
  email: string;
  phoneCode: string;
}

export const emptyFilters = (): Filters => ({ jobTitles: [], levels: [], departments: [], locations: [], industries: [], skills: [], sizes: [], specialities: [], company: "", firstName: "", lastName: "", email: "", phoneCode: "" });

const lc = (s: string) => s.toLowerCase();
const strs = (v: unknown, n = 12, len = 80): string[] => (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === "string").map((x) => x.replace(/[<>]/g, "").trim().slice(0, len)).filter(Boolean).slice(0, n);
const only = <T extends string>(list: readonly T[], v: unknown): string[] => strs(v, 12, 60).filter((x) => (list as readonly string[]).includes(x));
const num = (v: unknown): number | undefined => { const n = Number(v); return v === "" || v === null || v === undefined || !Number.isFinite(n) || n < 0 ? undefined : n; };

/** Filters from untrusted input: unknown dropdown values are dropped, numbers checked, text trimmed. */
export function cleanFilters(raw: unknown): Filters {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const t = (v: unknown, n = 100) => (typeof v === "string" ? v.replace(/[<>]/g, "").trim().slice(0, n) : "");
  return {
    jobTitles: strs(r.jobTitles), levels: only(LEVELS, r.levels), departments: only(DEPARTMENTS, r.departments), locations: strs(r.locations).map(correctPlace),
    industries: only(INDUSTRIES, r.industries), skills: strs(r.skills), sizes: only(SIZES, r.sizes), revenueFrom: num(r.revenueFrom), revenueTo: num(r.revenueTo),
    specialities: strs(r.specialities), foundedFrom: num(r.foundedFrom), foundedTo: num(r.foundedTo), company: t(r.company), firstName: t(r.firstName, 60), lastName: t(r.lastName, 60),
    email: cleanEmailDomain(r.email), phoneCode: cleanDialCode(r.phoneCode),
  };
}

// The address provider and phone code are always filled in on the form, so they do not count as a filter.
export const isEmpty = (f: Filters): boolean => Object.entries(f).every(([k, v]) => k === "email" || k === "phoneCode" || v === undefined || v === "" || (Array.isArray(v) && !v.length));

// ── Reading level and department from a job title ────────────────────────────

export function inferLevel(title: string): string {
  const t = lc(title);
  if (!t) return "";
  if (/\b(founder|co-?founder|owner|proprietor|managing partner)\b/.test(t)) return "Owner / Founder";
  if (/\b(chief|ceo|cfo|coo|cto|cmo|cio|ciso|cpo|c-level|president|managing director)\b/.test(t)) return "C-level";
  if (/\b(vp|vice president|svp|evp)\b/.test(t)) return "VP";
  if (/\bdirector\b/.test(t)) return "Director";
  if (/\bhead of\b|\bhead\b/.test(t)) return "Head";
  if (/\b(manager|lead|supervisor)\b/.test(t)) return "Manager";
  if (/\b(intern|trainee|apprentice)\b/.test(t)) return "Intern";
  if (/\b(senior|sr\.?|principal|staff)\b/.test(t)) return "Senior";
  if (/\b(junior|jr\.?|associate|assistant|entry)\b/.test(t)) return "Entry-level";
  return "Mid-level";
}

const DEPT_WORDS: [string, RegExp][] = [
  ["Sales", /\b(sales|business development|account executive|account manager|bdr|sdr)\b/],
  ["Marketing", /\b(marketing|seo|content|growth|brand|social media|communications|pr)\b/],
  ["Engineering", /\b(engineer|developer|software|devops|architect|programmer|data scientist|qa)\b/],
  ["Product", /\b(product manager|product owner|product)\b/],
  ["Design", /\b(design|designer|ux|ui|creative)\b/],
  ["Operations", /\b(operations|operations manager|logistics|supply chain|procurement|admin)\b/],
  ["Finance", /\b(finance|financial|accountant|accounting|controller|treasurer|cfo)\b/],
  ["Human resources", /\b(hr|human resources|recruit|talent|people)\b/],
  ["IT", /\b(it |information technology|system administrator|sysadmin|network|security)\b/],
  ["Customer support", /\b(customer (success|support|service)|support)\b/],
  ["Legal", /\b(legal|lawyer|attorney|counsel|compliance)\b/],
  ["Medical and health", /\b(doctor|dentist|physician|surgeon|nurse|clinic|medical|health|therapist|pharmac)/],
  ["Education", /\b(teacher|professor|lecturer|principal|trainer|coach|education)\b/],
  ["Consulting", /\b(consultant|consulting|advisor|adviser)\b/],
  ["Real estate", /\b(real estate|broker|realtor|property)\b/],
  ["Management", /\b(ceo|founder|owner|president|managing director|general manager)\b/],
];
export function inferDepartment(title: string): string {
  const t = `${lc(title)} `;
  for (const [d, re] of DEPT_WORDS) if (re.test(t)) return d;
  return "";
}

export const levelOf = (p: Pick<Prospect, "managementLevel" | "title">): string => p.managementLevel || inferLevel(p.title);
export const departmentOf = (p: Pick<Prospect, "department" | "title">): string => p.department || inferDepartment(p.title);

export { sizeBucket } from "./model";
import { sizeBucket } from "./model";

const ALIASES: Record<string, string[]> = { "united states": [" usa", " u.s", " us ", "united states", "america"], usa: [" usa", " us ", "united states"], uk: [" uk ", "united kingdom", "england", "britain"], "united kingdom": [" uk ", "united kingdom", "england"], uae: [" uae", "emirates", "dubai", "abu dhabi"], india: ["india"] };
const aliases = (place: string): string[] => ALIASES[lc(place).trim()] ?? [lc(place).trim()];
const hasAny = (hay: string, needles: string[]) => !needles.length || needles.some((n) => hay.includes(lc(n)));
const listHas = (items: string[] | undefined, needles: string[]) => !needles.length || (items ?? []).some((i) => needles.some((n) => lc(i).includes(lc(n))));

/** Company-side filters (also the company half of a person search). */
function companyMatches(p: Prospect, f: Filters): boolean {
  if (f.industries.length && !f.industries.includes(p.industry ?? "")) return false;
  if (f.sizes.length && !f.sizes.includes(sizeBucket(p.companySize ?? ""))) return false;
  if (f.revenueFrom !== undefined && !(p.revenue !== undefined && p.revenue >= f.revenueFrom)) return false;
  if (f.revenueTo !== undefined && !(p.revenue !== undefined && p.revenue <= f.revenueTo)) return false;
  if (f.foundedFrom !== undefined && !(p.founded !== undefined && p.founded >= f.foundedFrom)) return false;
  if (f.foundedTo !== undefined && !(p.founded !== undefined && p.founded <= f.foundedTo)) return false;
  if (!listHas(p.specialities, f.specialities)) return false;
  if (f.locations.length && !hasAny(` ${lc(p.location ?? "")} `, f.locations.flatMap(aliases))) return false;
  if (f.company) { const c = lc(f.company); if (!lc(p.company).includes(c) && !p.domain.includes(c.replace(/^www\./, ""))) return false; }
  return true;
}

export function personMatches(p: Prospect, f: Filters): boolean {
  if (!companyMatches(p, f)) return false;
  if (!hasAny(lc(p.title), f.jobTitles)) return false;
  if (f.levels.length && !f.levels.includes(levelOf(p))) return false;
  if (f.departments.length && !f.departments.includes(departmentOf(p))) return false;
  if (!listHas(p.skills, f.skills)) return false;
  if (f.firstName && !lc(p.firstName).includes(lc(f.firstName))) return false;
  if (f.lastName && !lc(p.lastName).includes(lc(f.lastName))) return false;
  return true;
}

export interface CompanyRow { key: string; name: string; domain: string; location: string; industry: string; size: string; revenue?: number; founded?: number; specialities: string[]; people: number; withEmail: number }

export function searchPeople(all: Prospect[], f: Filters): Prospect[] {
  return all.filter((p) => !p.trashedAt && personMatches(p, f));
}

/** People grouped by company (domain, else name). Person-only filters don't apply; company filters do. */
export function searchCompanies(all: Prospect[], f: Filters): CompanyRow[] {
  const by = new Map<string, CompanyRow>();
  for (const p of all) {
    if (p.trashedAt || !(p.company || p.domain) || !companyMatches(p, f)) continue;
    const key = p.domain || lc(p.company);
    const cur = by.get(key) ?? { key, name: p.company || p.domain, domain: p.domain, location: "", industry: "", size: "", specialities: [], people: 0, withEmail: 0 };
    cur.location ||= p.location ?? ""; cur.industry ||= p.industry ?? ""; cur.size ||= p.companySize ?? "";
    cur.revenue ??= p.revenue; cur.founded ??= p.founded; cur.specialities = cur.specialities.length ? cur.specialities : p.specialities ?? [];
    if (p.firstName || p.email || p.linkedin) cur.people++;
    if (p.email) cur.withEmail++;
    by.set(key, cur);
  }
  return [...by.values()].sort((a, b) => b.people - a.people || a.name.localeCompare(b.name));
}

// ── Plain-language search ────────────────────────────────────────────────────

const LEVEL_WORDS: [string, string][] = [["founders", "Owner / Founder"], ["founder", "Owner / Founder"], ["owners", "Owner / Founder"], ["owner", "Owner / Founder"], ["ceos", "C-level"], ["ceo", "C-level"], ["c-level", "C-level"], ["cxo", "C-level"], ["vps", "VP"], ["vp", "VP"], ["directors", "Director"], ["director", "Director"], ["heads", "Head"], ["managers", "Manager"], ["manager", "Manager"], ["interns", "Intern"]];
const DEPT_QUERY: [string, string][] = [["sales", "Sales"], ["marketing", "Marketing"], ["engineering", "Engineering"], ["developers", "Engineering"], ["product", "Product"], ["design", "Design"], ["operations", "Operations"], ["finance", "Finance"], ["hr", "Human resources"], ["recruit", "Human resources"], ["it ", "IT"], ["support", "Customer support"], ["legal", "Legal"], ["medical", "Medical and health"], ["doctors", "Medical and health"], ["dentists", "Medical and health"], ["education", "Education"], ["consult", "Consulting"], ["real estate", "Real estate"]];
const INDUSTRY_QUERY: [string, string][] = [["healthcare", "Healthcare"], ["health care", "Healthcare"], ["dental", "Dental and medical clinics"], ["clinic", "Dental and medical clinics"], ["software", "Software and IT services"], ["saas", "Software and IT services"], ["it services", "Software and IT services"], ["marketing", "Marketing and advertising"], ["advertising", "Marketing and advertising"], ["real estate", "Real estate"], ["education", "Education and training"], ["restaurant", "Restaurants and food"], ["food", "Restaurants and food"], ["retail", "Retail and e-commerce"], ["e-commerce", "Retail and e-commerce"], ["ecommerce", "Retail and e-commerce"], ["manufactur", "Manufacturing"], ["construction", "Construction"], ["financ", "Financial services"], ["insurance", "Insurance"], ["legal", "Legal services"], ["consulting", "Consulting"], ["hotel", "Hospitality and travel"], ["travel", "Hospitality and travel"], ["fitness", "Fitness and wellness"], ["gym", "Fitness and wellness"], ["salon", "Beauty and salons"], ["beauty", "Beauty and salons"], ["automotive", "Automotive"], ["logistics", "Logistics and transport"], ["non-profit", "Non-profit"], ["nonprofit", "Non-profit"], ["media", "Media and entertainment"], ["agricultur", "Agriculture"], ["energy", "Energy"], ["telecom", "Telecommunications"]];

/** Reads a sentence like "Founders of US companies in healthcare industry" into filters. Only recognises what it can; the rest is left out. */
export function parseQuery(text: string): { filters: Filters; understood: string[] } {
  const f = emptyFilters();
  const understood: string[] = [];
  const q = ` ${lc(text).replace(/[^a-z0-9+&/\-, ]/g, " ")} `;
  for (const [w, lvl] of LEVEL_WORDS) if (new RegExp(`[ ,]${w.replace(/[-+]/g, "\\$&")}[ ,]`).test(q) && !f.levels.includes(lvl)) { f.levels.push(lvl); understood.push(`level: ${lvl}`); }
  // "Marketing directors" names a department; "in the marketing industry" names an industry.
  const usedAsDept = new Set<string>();
  // "Head of marketing", "director of sales": a level and a department, never the marketing industry.
  if (/[ ,]heads?\s+of\s/.test(q) && !f.levels.includes("Head")) { f.levels.push("Head"); understood.push("level: Head"); }
  for (const [w, d] of DEPT_QUERY) {
    if (new RegExp(`[ ,]${w.trim()}\\s+(?:director|manager|head|vp|lead|executive|specialist|professional|officer|team|people|engineer|developer)s?\\b`).test(q)
      || new RegExp(`[ ,](?:heads?|directors?|vps?|vice presidents?|managers?|chief)\\s+of\\s+${w.trim()}\\b`).test(q)) {
      usedAsDept.add(w.trim());
      if (!f.departments.includes(d)) { f.departments.push(d); understood.push(`department: ${d}`); }
    }
  }
  for (const [w, d] of INDUSTRY_QUERY) if (!usedAsDept.has(w) && q.includes(w) && !f.industries.includes(d)) { f.industries.push(d); understood.push(`industry: ${d}`); }
  if (!f.industries.length) for (const [w, d] of DEPT_QUERY) if (new RegExp(`[ ,]${w}`).test(q) && !f.departments.includes(d)) { f.departments.push(d); understood.push(`department: ${d}`); }
  // The place never runs over a linking word: "head of marketing in Kolkata" is Kolkata, not "marketing in kolkata".
  const loc = /\b(?:in|from|based in|located in|of)\s+(?:the\s+)?((?!(?:with|that|who|having|and|phone|email|number|in|of|from|at|for)\b)[a-z]{2,}(?:\s(?!(?:with|that|who|having|and|phone|email|number|in|of|from|at|for)\b)[a-z]{2,}){0,2})\b(?=\s+(?:companies|company|firms|startups|businesses|clinics|agencies|with|that|who|having|and|phone|email|number)\b|\s*\+?\d|\s*$|\s*,)/i.exec(text.replace(/[.]/g, " "));
  const place = loc?.[1]?.trim();
  if (place && !INDUSTRY_QUERY.some(([w]) => lc(place).includes(w)) && !/\b(industry|sector)\b/i.test(place)) { f.locations.push(place.replace(/^(us|usa|u s)$/i, "United States")); understood.push(`location: ${f.locations[0]}`); }
  else { const us = /\b(us|usa|american)\b/i.test(text); if (us) { f.locations.push("United States"); understood.push("location: United States"); } }
  const dial = /(?:^|[\s,(])(\+\d{1,3})(?=[\s,)]|$)/.exec(text);
  if (dial) { f.phoneCode = cleanDialCode(dial[1]); if (f.phoneCode) understood.push(`phone code: ${f.phoneCode}`); }
  const emp = /(\d[\d,]*)\s*(?:\+|-|to)?\s*(\d[\d,]*)?\s*employees/i.exec(text);
  if (emp) { const b = sizeBucket(emp[2] ?? emp[1]); if (b) { f.sizes.push(b); understood.push(`company size: ${b}`); } }
  const title = /\b(?:titled|job title|title)\s+([a-z ]{3,40})/i.exec(text);
  if (title) { f.jobTitles.push(title[1].trim()); understood.push(`job title: ${title[1].trim()}`); }
  return { filters: f, understood };
}

/** LinkedIn's industry wording ("Hospitals and Health Care", "IT Services and IT Consulting") onto our industry list; "Other" when nothing fits. */
export function matchIndustry(text: string): string {
  const t = lc(text);
  if (!t.trim()) return "";
  const hit = INDUSTRY_QUERY.find(([w]) => t.includes(w));
  if (hit) return hit[1];
  if (/hospital|medical|pharma|biotech/.test(t)) return "Healthcare";
  if (/information technology|computer|internet|software|it consulting/.test(t)) return "Software and IT services";
  if (/bank|invest|capital|accounting/.test(t)) return "Financial services";
  if (/design|public relations|market/.test(t)) return "Marketing and advertising";
  if (/higher education|e-learning|school|training/.test(t)) return "Education and training";
  if (/wellness|sport/.test(t)) return "Fitness and wellness";
  return "Other";
}

/** LinkedIn company sizes ("11-50 employees", "10,001+ employees", "1,001-5,000") onto our ranges, by the lower end. */
export function linkedinSize(text: string): string {
  const m = /(\d[\d,]*)/.exec(text);
  return m ? sizeBucket(m[1]) : "";
}
