// Places typed on the Prospects form are corrected to the spelling LinkedIn and Google use ("mombai" -> "Mumbai"), and some places are also
// known by another name ("Mumbai" = "Bombay"). Without this, the place check drops every result, because none of them contains the typo.

/** Canonical place -> other names it is known by. Names are lower case. */
export const PLACE_ALIASES: Record<string, string[]> = {
  mumbai: ["bombay", "navi mumbai"], kolkata: ["calcutta"], bengaluru: ["bangalore"], chennai: ["madras"], delhi: ["new delhi", "ncr"], pune: ["poona"],
  hyderabad: ["secunderabad"], ahmedabad: [], jaipur: [], lucknow: [], kanpur: [], nagpur: [], indore: [], bhopal: [], patna: [], surat: [], vadodara: ["baroda"],
  chandigarh: [], coimbatore: [], kochi: ["cochin"], thiruvananthapuram: ["trivandrum"], visakhapatnam: ["vizag"], gurgaon: ["gurugram"], noida: [], guwahati: [],
  bhubaneswar: [], ranchi: [], dehradun: [], amritsar: [], ludhiana: [], mysore: ["mysuru"], nashik: [], rajkot: [], howrah: [], siliguri: [], durgapur: [],
  // Indian states, often typed in place of a city.
  gujarat: [], maharashtra: [], "west bengal": [], karnataka: [], "tamil nadu": [], kerala: [], rajasthan: [], "uttar pradesh": [], punjab: [], haryana: [],
  telangana: [], odisha: ["orissa"], bihar: [], assam: [], jharkhand: [], "madhya pradesh": [], "andhra pradesh": [], goa: [], uttarakhand: [],
  dubai: [], singapore: [], london: [], toronto: [], sydney: [], melbourne: [], "new york": [], "san francisco": [], karachi: [], lahore: [], dhaka: [], nairobi: [], lagos: [],
};

const NAMES = Object.keys(PLACE_ALIASES);
const KNOWN = new Set([...NAMES, ...Object.values(PLACE_ALIASES).flat()]);

function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

/** A place with an obvious typo put right ("Mombai" -> "Mumbai"); anything else, and anything already spelled right, is returned as typed. */
export function correctPlace(place: string): string {
  const p = place.trim().toLowerCase();
  if (p.length < 5 || KNOWN.has(p) || p.includes(",")) return place;
  let best = "", bestD = 3;
  for (const n of NAMES) {
    if (Math.abs(n.length - p.length) > 2) continue;
    const d = distance(p, n);
    if (d < bestD) { best = n; bestD = d; }
  }
  const limit = p.length <= 6 ? 1 : 2;
  return best && bestD <= limit ? best.replace(/(^|\s)(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()) : place;
}

/** The place and the other names it is known by, lower case ("mumbai" -> ["mumbai", "bombay", "navi mumbai"]). */
export function placeNames(place: string): string[] {
  const p = place.trim().toLowerCase();
  const home = NAMES.find((n) => n === p || PLACE_ALIASES[n].includes(p));
  return home ? [home, ...PLACE_ALIASES[home]] : [p];
}
