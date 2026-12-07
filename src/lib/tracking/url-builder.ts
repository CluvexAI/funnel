// Ad URL builder: the tracking suffix to paste into each ad platform so campaign / ad set / ad / keyword reach the lead as cx_* fields.
// Macro syntax per platform's help pages (checked 2026-12); TikTok / Pinterest / Snapchat names can change, so the admin screen says
// "verify in the platform" and `auditUrl` proves what actually arrives on a live landing URL.
import { PLATFORMS, type Platform } from "./types";

const SUFFIX: Record<Platform, Record<string, string>> = {
  meta: { utm_source: "facebook", utm_medium: "paid", utm_campaign: "{{campaign.name}}", cx_cid: "{{campaign.id}}", cx_adset: "{{adset.id}}", cx_ad: "{{ad.id}}", cx_plc: "{{placement}}" },
  google: { utm_source: "google", utm_medium: "cpc", utm_campaign: "{campaignid}", cx_cid: "{campaignid}", cx_adset: "{adgroupid}", cx_ad: "{creative}", cx_kw: "{keyword}", cx_mt: "{matchtype}", cx_plc: "{placement}" },
  tiktok: { utm_source: "tiktok", utm_medium: "paid", utm_campaign: "__CAMPAIGN_NAME__", cx_cid: "__CAMPAIGN_ID__", cx_adset: "__AID__", cx_ad: "__CID__", cx_plc: "__PLACEMENT__" },
  pinterest: { utm_source: "pinterest", utm_medium: "paid", utm_campaign: "{campaignid}", cx_cid: "{campaignid}", cx_adset: "{adgroupid}", cx_ad: "{adid}" },
  snapchat: { utm_source: "snapchat", utm_medium: "paid", utm_campaign: "{{campaign.name}}", cx_cid: "{{campaign.id}}", cx_adset: "{{adSet.id}}", cx_ad: "{{ad.id}}" },
};

const raw = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `${k}=${v}`).join("&"); // macros must stay unencoded

/** The query string to paste into the platform's "URL parameters" / tracking-template field. */
export const suffixFor = (p: Platform): string => raw(SUFFIX[p]);

/** The full destination URL with the suffix appended (existing query kept). */
export function buildAdUrl(landing: string, p: Platform): { ok: true; url: string } | { ok: false; error: string } {
  let u: URL;
  try { u = new URL(landing.trim()); } catch { return { ok: false, error: "Enter a full URL such as https://yourdomain.com/f/offer." }; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { ok: false, error: "The URL must start with https://." };
  const base = u.toString().replace(/[?&]$/, "");
  return { ok: true, url: `${base}${u.search ? "&" : "?"}${suffixFor(p)}` };
}

export const ALL_SUFFIXES = (): { platform: Platform; suffix: string }[] => PLATFORMS.map((platform) => ({ platform, suffix: suffixFor(platform) }));

const UNRESOLVED = /^(\{.*\}|__.*__)$/;
/** Check a live landing URL (as the ad platform opened it): which tracking parameters arrived, and which macros were left unexpanded. */
export function auditUrl(landing: string): { ok: boolean; found: string[]; missing: string[]; unresolved: string[]; clickId?: string; error?: string } {
  let u: URL;
  try { u = new URL(landing.trim()); } catch { return { ok: false, found: [], missing: [], unresolved: [], error: "Enter a full URL." }; }
  const want = ["utm_source", "utm_campaign", "cx_cid", "cx_adset", "cx_ad"];
  const found = want.filter((k) => u.searchParams.has(k));
  const unresolved = [...u.searchParams.entries()].filter(([, v]) => UNRESOLVED.test(decodeURIComponent(v))).map(([k]) => k);
  const clickId = ["fbclid", "gclid", "gbraid", "wbraid", "ttclid", "epik", "ScCid", "sc_click_id"].find((k) => u.searchParams.has(k));
  return { ok: found.length === want.length && unresolved.length === 0, found, missing: want.filter((k) => !found.includes(k)), unresolved, clickId };
}
