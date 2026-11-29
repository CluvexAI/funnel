// Phone country codes, to follow the place chosen in Prospect Search: "India" -> +91, "Kolkata, West Bengal, India" -> +91, "United States" -> +1.
// Pure. A place it does not know gives "", and the code already in the form is kept.

const BY_COUNTRY: Record<string, string> = {
  india: "+91", "united states": "+1", usa: "+1", us: "+1", "united states of america": "+1", canada: "+1", "united kingdom": "+44", uk: "+44", england: "+44", scotland: "+44", wales: "+44",
  ireland: "+353", australia: "+61", "new zealand": "+64", singapore: "+65", malaysia: "+60", indonesia: "+62", philippines: "+63", thailand: "+66", vietnam: "+84",
  "hong kong": "+852", china: "+86", japan: "+81", "south korea": "+82", korea: "+82", taiwan: "+886", bangladesh: "+880", pakistan: "+92", "sri lanka": "+94", nepal: "+977",
  bhutan: "+975", maldives: "+960", "united arab emirates": "+971", uae: "+971", dubai: "+971", "saudi arabia": "+966", qatar: "+974", kuwait: "+965", oman: "+968", bahrain: "+973",
  israel: "+972", turkey: "+90", egypt: "+20", nigeria: "+234", ghana: "+233", kenya: "+254", "south africa": "+27", ethiopia: "+251", morocco: "+212", tanzania: "+255", uganda: "+256",
  germany: "+49", france: "+33", italy: "+39", spain: "+34", portugal: "+351", netherlands: "+31", belgium: "+32", switzerland: "+41", austria: "+43", sweden: "+46", norway: "+47",
  denmark: "+45", finland: "+358", poland: "+48", "czech republic": "+420", czechia: "+420", hungary: "+36", romania: "+40", greece: "+30", ukraine: "+380", russia: "+7",
  brazil: "+55", argentina: "+54", chile: "+56", colombia: "+57", peru: "+51", mexico: "+52", "costa rica": "+506", panama: "+507",
};

// Indian places that are often typed on their own, without "India".
const INDIA = ["kolkata", "calcutta", "mumbai", "bombay", "delhi", "new delhi", "bengaluru", "bangalore", "hyderabad", "chennai", "pune", "ahmedabad", "jaipur", "lucknow", "surat", "kochi", "noida", "gurgaon", "gurugram",
  "west bengal", "maharashtra", "karnataka", "tamil nadu", "telangana", "gujarat", "rajasthan", "uttar pradesh", "kerala", "punjab", "odisha", "bihar", "assam"];

const norm = (s: string): string => s.toLowerCase().replace(/[^a-zÀ-ɏ\s]/g, " ").replace(/\s+/g, " ").trim();
const hasWord = (text: string, word: string): boolean => (` ${text} `).includes(` ${word} `);

/** The phone country code for the first place that names a country (or a well-known Indian place); "" when none does. */
export function dialCodeFor(locations: string[]): string {
  for (const loc of locations) {
    const t = norm(loc);
    if (!t) continue;
    // The country is usually the last part of "City, State, Country", so the parts are read from the end.
    const parts = loc.split(",").map(norm).filter(Boolean).reverse();
    for (const p of parts) if (BY_COUNTRY[p]) return BY_COUNTRY[p];
    for (const [name, code] of Object.entries(BY_COUNTRY)) if (name.length > 2 && hasWord(t, name)) return code;
    if (INDIA.some((w) => hasWord(t, w))) return "+91";
  }
  return "";
}

/** A code typed by a person -> "+91" form; "" when it is not a country code. */
export function cleanDialCode(v: unknown): string {
  const s = typeof v === "string" ? v.trim().replace(/^00/, "+") : "";
  const m = /^\+?\s*(\d{1,4})$/.exec(s);
  return m ? `+${m[1]}` : "";
}

/** An address provider typed by a person -> "@domain.tld" form; "" when it is not one. */
export function cleanEmailDomain(v: unknown): string {
  const s = typeof v === "string" ? v.trim().toLowerCase().replace(/^@/, "") : "";
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) ? `@${s}` : "";
}

/** The country Google is searched from, for a phone code: two-letter `gl`, the country's name (Decodo's `geo`), and DataForSEO's location code
 *  (2000 + the ISO 3166 number). +1 is the United States. null for a code not listed, so the search service's own default is used. */
export interface GoogleCountry { gl: string; name: string; locationCode: number }
const COUNTRY_BY_DIAL: Record<string, [string, string, number]> = {
  "+91": ["in", "India", 356], "+1": ["us", "United States", 840], "+44": ["gb", "United Kingdom", 826], "+61": ["au", "Australia", 36], "+64": ["nz", "New Zealand", 554],
  "+353": ["ie", "Ireland", 372], "+65": ["sg", "Singapore", 702], "+60": ["my", "Malaysia", 458], "+62": ["id", "Indonesia", 360], "+63": ["ph", "Philippines", 608],
  "+880": ["bd", "Bangladesh", 50], "+92": ["pk", "Pakistan", 586], "+94": ["lk", "Sri Lanka", 144], "+977": ["np", "Nepal", 524], "+971": ["ae", "United Arab Emirates", 784],
  "+966": ["sa", "Saudi Arabia", 682], "+974": ["qa", "Qatar", 634], "+234": ["ng", "Nigeria", 566], "+254": ["ke", "Kenya", 404], "+27": ["za", "South Africa", 710],
  "+49": ["de", "Germany", 276], "+33": ["fr", "France", 250], "+39": ["it", "Italy", 380], "+34": ["es", "Spain", 724], "+31": ["nl", "Netherlands", 528],
  "+55": ["br", "Brazil", 76], "+52": ["mx", "Mexico", 484], "+81": ["jp", "Japan", 392],
};
export function googleCountry(dial: unknown): GoogleCountry | null {
  const c = COUNTRY_BY_DIAL[cleanDialCode(dial)];
  return c ? { gl: c[0], name: c[1], locationCode: 2000 + c[2] } : null;
}
