// The large search sizes and the time estimate. No server code here: the Lead Finder form uses it in the browser too.

/** Leads a large search can ask for. Up to 30 a search runs on the page as before; these run in the background. */
export const BULK_COUNTS = [50, 100, 250, 500, 1000, 2500, 5000, 10000] as const;
export const isBulkCount = (n: number): boolean => (BULK_COUNTS as readonly number[]).includes(n);

/** One city is expected to give about this many businesses of a category. */
export const LEADS_PER_CITY = 20;

/** About how long a search of `cities` cities takes: ~1.5 minutes a city, ~6 with each business's website read for emails. */
export const estimateMinutes = (cities: number, withWebsites: boolean): number => Math.ceil(cities * (withWebsites ? 6 : 1.5));

/** "about 45 min", "about 2 h 30 min", "about 1 day 4 h". */
export function durationText(minutes: number): string {
  const m = Math.max(1, Math.round(minutes));
  if (m < 60) return `about ${m} min`;
  const h = Math.floor(m / 60), rest = Math.round((m % 60) / 5) * 5;
  if (h < 24) return rest > 0 && rest < 60 ? `about ${h} h ${rest} min` : `about ${rest === 60 ? h + 1 : h} h`;
  const d = Math.floor(h / 24), hh = h % 24;
  return `about ${d} day${d === 1 ? "" : "s"}${hh ? ` ${hh} h` : ""}`;
}
