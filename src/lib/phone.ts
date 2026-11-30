// Mobile numbers with a country code: the list of calling codes offered in forms, and validation.
// Pure code (no Node imports), used by the browser and the server.

/** Country calling codes offered at checkout: [country, dial code]. */
export const COUNTRY_DIAL: readonly (readonly [string, string])[] = [
  ["India", "91"], ["United States", "1"], ["Canada", "1"], ["United Kingdom", "44"], ["Australia", "61"], ["United Arab Emirates", "971"], ["Saudi Arabia", "966"],
  ["Singapore", "65"], ["Malaysia", "60"], ["Nepal", "977"], ["Bangladesh", "880"], ["Sri Lanka", "94"], ["Pakistan", "92"], ["Qatar", "974"], ["Kuwait", "965"],
  ["Oman", "968"], ["Bahrain", "973"], ["Germany", "49"], ["France", "33"], ["Italy", "39"], ["Spain", "34"], ["Netherlands", "31"], ["Ireland", "353"],
  ["Switzerland", "41"], ["Sweden", "46"], ["New Zealand", "64"], ["South Africa", "27"], ["Nigeria", "234"], ["Kenya", "254"], ["Egypt", "20"],
  ["Indonesia", "62"], ["Philippines", "63"], ["Thailand", "66"], ["Vietnam", "84"], ["Japan", "81"], ["South Korea", "82"], ["China", "86"], ["Hong Kong", "852"],
  ["Brazil", "55"], ["Mexico", "52"], ["Turkey", "90"], ["Russia", "7"],
];
/** The calling code to preselect for a product's currency. */
export const defaultDialFor = (currency: string): string => ({ USD: "1", CAD: "1", GBP: "44", EUR: "49", AUD: "61", AED: "971", SGD: "65" } as Record<string, string>)[currency] ?? "91";

/** A buyer's mobile number as "+<country code><number>" (digits only, 7 to 15 digits in all), or "" when it isn't one. */
export function cleanPhone(raw: unknown): string {
  const s = typeof raw === "string" ? raw.trim() : "";
  return /^\+[1-9]\d{6,14}$/.test(s) ? s : "";
}
/** Builds the number from the chosen country code and what the buyer typed (spaces, dashes and a leading 0 are ignored). */
export function joinPhone(dial: string, local: string): string {
  const digits = local.replace(/[^\d]/g, "").replace(/^0+/, "");
  return cleanPhone(`+${dial.replace(/\D/g, "")}${digits}`);
}
