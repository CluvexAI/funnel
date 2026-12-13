// Query variants for one LinkedIn search, strict to loose. One Google query shows at most about 100 results and a narrow AND (title + email + place +
// phone) leaves a handful, so a search runs several variants and merges the people by profile link. Email and phone stay in every variant: they are
// enforced on what is saved, so dropping them from Google's query would only bring back people who are then left out. What widens is the job title
// (synonyms), the place (old names, the state) and the skills.
import { buildQuery, cleanSerp, type SerpQuery } from "./serp";

export interface Variant { query: SerpQuery; /** Places a saved result may show (lower case): the ones asked for plus the aliases this variant added. */ places: string[]; label: string }

/** Titles that mean much the same, matched by a word in the title asked for. */
const TITLES: [RegExp, string[]][] = [
  [/\b(software\s+)?(developer|programmer|engineer)\b/, ["developer", "software engineer", "programmer"]],
  [/\bfull[\s-]?stack\b/, ["full stack", "fullstack", "full-stack"]],
  [/\bdigital\s+market/, ["digital marketing", "digital marketer", "seo", "social media"]],
  [/\bmarketing\b/, ["marketing", "marketer", "growth"]],
  [/\b(ui|ux|graphic)?\s*designer\b/, ["designer", "ui ux", "creative"]],
  [/\bsales\b/, ["sales", "business development"]],
  [/\brecruit/, ["recruiter", "talent acquisition", "hr"]],
  [/\baccountant\b/, ["accountant", "chartered accountant", "finance"]],
  [/\bmanager\b/, ["manager", "head", "lead"]],
  [/\bfounder\b/, ["founder", "co-founder", "owner", "ceo"]],
];

/** A place and what else Google or LinkedIn may call it or place it in. */
const PLACES: Record<string, string[]> = {
  kolkata: ["calcutta", "west bengal"], calcutta: ["kolkata", "west bengal"],
  mumbai: ["bombay", "maharashtra"], bombay: ["mumbai", "maharashtra"], pune: ["maharashtra"], nagpur: ["maharashtra"],
  bengaluru: ["bangalore", "karnataka"], bangalore: ["bengaluru", "karnataka"], mysuru: ["mysore", "karnataka"],
  chennai: ["madras", "tamil nadu"], madras: ["chennai", "tamil nadu"], coimbatore: ["tamil nadu"],
  hyderabad: ["telangana"], delhi: ["new delhi", "ncr"], "new delhi": ["delhi", "ncr"], gurugram: ["gurgaon", "haryana"], gurgaon: ["gurugram", "haryana"], noida: ["uttar pradesh", "ncr"],
  ahmedabad: ["gujarat"], surat: ["gujarat"], vadodara: ["baroda", "gujarat"], rajkot: ["gujarat"],
  jaipur: ["rajasthan"], lucknow: ["uttar pradesh"], kochi: ["cochin", "kerala"], indore: ["madhya pradesh"], bhubaneswar: ["odisha"],
};

const strip = (s: string): string => s.toLowerCase().replace(/["()]/g, "").replace(/\s+/g, " ").trim();
const parts = (v: string): string[] => v.split(/\s*(?:,|;|\bOR\b|\|)\s*/i).map(strip).filter(Boolean);
const orList = (a: string[]): string => a.map((x) => (/\s/.test(x) ? `"${x}"` : x)).join(" OR ");
const uniq = (a: string[]): string[] => [...new Set(a)];

export function titleSynonyms(titles: string[]): string[] {
  const out: string[] = [];
  for (const t of titles) for (const [re, syn] of TITLES) if (re.test(t)) out.push(...syn);
  return uniq([...titles, ...out]).slice(0, 8);
}

export function placeAliases(places: string[]): string[] {
  const out: string[] = [];
  for (const p of places) out.push(...(PLACES[p] ?? []));
  return uniq(out).filter((x) => !places.includes(x)).slice(0, 6);
}

/** The variants for a query, strict first, at most `max`. `places` are the places the form asked for (lower case). Each differs from the others as a Google query. */
export function planVariants(base: SerpQuery, places: string[], max = 6, extras: SerpQuery[] = [], wide = false): Variant[] {
  const b0 = cleanSerp(base);
  // Wide: an email or phone term in the Google query keeps only the few profiles whose public text happens to show one (a handful of a hundred), so
  // after that one search the rest of the variants leave those terms out and the people are found by job title and place. Strict keeps them everywhere.
  const dropContact = wide && Boolean(b0.email || b0.phone);
  const b = dropContact ? { ...b0, email: "", phone: "" } : b0;
  const have = uniq(places.map(strip).filter(Boolean));
  const out: Variant[] = [];
  const seen = new Set<string>();
  const add = (query: SerpQuery, ps: string[], label: string) => {
    const q = buildQuery(query).q;
    if (!q || seen.has(q) || out.length >= max + Math.min(3, extras.length)) return;
    seen.add(q); out.push({ query: query, places: ps, label });
  };
  if (dropContact) add(b0, have, "with the email and phone you asked for");
  add(b, have, dropContact ? "job title and place only" : "exact search");
  // Other wordings the AI agent wrote for the same people come next; each keeps the places asked for and goes through the same cleaning.
  for (const x of extras.slice(0, 3)) add(cleanSerp(x), have, "the AI agent's other wording");

  const titles = parts(b.intitle);
  const syn = titleSynonyms(titles);
  const widerTitle = syn.length > titles.length;
  const aliases = placeAliases(have);
  const widePlaces = uniq([...have, ...aliases]);

  if (widerTitle) add({ ...b, intitle: orList(syn) }, have, "similar job titles");
  if (aliases.length && b.location) add({ ...b, location: widePlaces.join(", ") }, widePlaces, "other names of the place");
  if (widerTitle && aliases.length && b.location) add({ ...b, intitle: orList(syn), location: widePlaces.join(", ") }, widePlaces, "similar titles and place names");
  if (b.intext) add({ ...b, intext: "" }, have, "without the skills");
  if (titles.length) add({ ...b, intitle: "", any: [b.any, `(${orList(widerTitle ? syn : titles)})`].filter(Boolean).join(" "), location: aliases.length && b.location ? widePlaces.join(", ") : b.location }, aliases.length ? widePlaces : have, "title anywhere in the profile");
  return out;
}
