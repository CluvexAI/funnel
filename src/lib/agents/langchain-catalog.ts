// LangChain tools an admin can import onto an agent (Connectors > Tools for function calling > Plugin). Each one is a real LangChain tool
// (`tool()` from @langchain/core/tools) whose input is a Zod schema; the JSON schema the model sees is made from that same Zod schema, and
// the arguments are checked by Zod before the tool runs. They reach the agent as plugins ("lc-…"), so the gate in ./tools.ts still applies
// (access, approval, pause, limits, run log). No API keys are needed. Server only.

import { tool, type StructuredToolInterface } from "@langchain/core/tools";
import { z } from "zod";
import { assertPublicUrl, type ToolDeps } from "./net-guard";

export interface LcSetting { key: string; label: string; hint?: string; type: "text" | "number" | "boolean" | "select"; options?: string[]; default?: string }
export interface LcCatalogEntry {
  id: string; name: string; description: string; settings: LcSetting[];
  fn: string; fnDescription: string;
  schema: z.ZodObject<z.ZodRawShape>;
  /** Builds the LangChain tool for one call, with this call's settings and network helpers. */
  make: (cfg: Record<string, string>, deps: ToolDeps) => StructuredToolInterface;
}

const get = async (url: string, deps: ToolDeps): Promise<unknown> => {
  const u = await assertPublicUrl(url, deps);
  const res = await (deps.fetchImpl ?? fetch)(u, { redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { accept: "application/json", "user-agent": "agent-tools/1.0" } });
  if (!res.ok) throw new Error(`The service answered HTTP ${res.status}.`);
  return res.json();
};
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) + "…" : s);

const wikiSchema = z.object({ query: z.string().min(2).max(200).describe("What to look up, for example 'Eiffel Tower'."), lang: z.string().regex(/^[a-z]{2,3}$/).default("en").describe("Wikipedia language code, for example en.") });
const weatherSchema = z.object({ city: z.string().min(2).max(100).describe("City name, for example Kolkata."), days: z.number().int().min(1).max(7).default(3).describe("Days of forecast, 1 to 7.") });
const convertSchema = z.object({ value: z.number().describe("The amount to convert."), from: z.string().min(1).max(20).describe("Unit to convert from, for example km."), to: z.string().min(1).max(20).describe("Unit to convert to, for example mi.") });
const statsSchema = z.object({ text: z.string().min(1).max(50_000).describe("The text to measure.") });

// unit -> [group, factor to the group's base unit]; temperature is handled apart.
const UNITS: Record<string, [string, number]> = {
  m: ["len", 1], km: ["len", 1000], cm: ["len", 0.01], mm: ["len", 0.001], mi: ["len", 1609.344], ft: ["len", 0.3048], in: ["len", 0.0254], yd: ["len", 0.9144],
  g: ["mass", 1], kg: ["mass", 1000], mg: ["mass", 0.001], lb: ["mass", 453.59237], oz: ["mass", 28.349523125],
  l: ["vol", 1], ml: ["vol", 0.001], gal: ["vol", 3.785411784], cup: ["vol", 0.2365882365],
};
export function convertUnits(value: number, from: string, to: string): number {
  const f = from.toLowerCase(), t = to.toLowerCase();
  const temp = ["c", "f", "k"];
  if (temp.includes(f) && temp.includes(t)) {
    const c = f === "c" ? value : f === "f" ? (value - 32) * 5 / 9 : value - 273.15;
    return t === "c" ? c : t === "f" ? c * 9 / 5 + 32 : c + 273.15;
  }
  const a = UNITS[f], b = UNITS[t];
  if (!a || !b) throw new Error(`Units known: ${[...Object.keys(UNITS), "c", "f", "k"].join(", ")}.`);
  if (a[0] !== b[0]) throw new Error(`${from} and ${to} measure different things.`);
  return value * a[1] / b[1];
}

export const LC_CATALOG: LcCatalogEntry[] = [
  {
    id: "lc-wikipedia", name: "Wikipedia (LangChain)", description: "Looks a topic up on Wikipedia and returns the opening summary.", fn: "search", fnDescription: "Summary of the best-matching Wikipedia article.",
    settings: [{ key: "maxChars", label: "Most characters returned", type: "number", default: "1500" }], schema: wikiSchema,
    make: (cfg, deps) => tool(async (input) => {
      const { query, lang } = input as z.infer<typeof wikiSchema>;
      const found = await get(`https://${lang}.wikipedia.org/w/api.php?action=opensearch&limit=1&format=json&search=${encodeURIComponent(query)}`, deps) as [string, string[]];
      const title = found?.[1]?.[0];
      if (!title) return `No Wikipedia article found for "${query}".`;
      const s = await get(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`, deps) as { extract?: string; content_urls?: { desktop?: { page?: string } } };
      const max = Math.min(8000, Math.max(200, Math.round(Number(cfg.maxChars)) || 1500));
      return `${title}: ${clip(s.extract ?? "", max)}${s.content_urls?.desktop?.page ? `\nSource: ${s.content_urls.desktop.page}` : ""}`;
    }, { name: "search", description: "Summary of the best-matching Wikipedia article.", schema: wikiSchema }),
  },
  {
    id: "lc-weather", name: "Weather (LangChain)", description: "Current weather and a short forecast for a city, from Open-Meteo (no key needed).", fn: "forecast", fnDescription: "Current weather and forecast for a city.",
    settings: [{ key: "units", label: "Temperature unit", type: "select", options: ["celsius", "fahrenheit"], default: "celsius" }], schema: weatherSchema,
    make: (cfg, deps) => tool(async (input) => {
      const { city, days } = input as z.infer<typeof weatherSchema>;
      const unit = cfg.units === "fahrenheit" ? "fahrenheit" : "celsius";
      const geo = await get(`https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(city)}`, deps) as { results?: { name: string; country?: string; latitude: number; longitude: number }[] };
      const p = geo.results?.[0];
      if (!p) return `No place found called "${city}".`;
      const w = await get(`https://api.open-meteo.com/v1/forecast?latitude=${p.latitude}&longitude=${p.longitude}&current=temperature_2m,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&forecast_days=${days}&temperature_unit=${unit}&timezone=auto`, deps) as
        { current?: { temperature_2m: number; wind_speed_10m: number }; daily?: { time: string[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_sum: number[] } };
      const deg = unit === "fahrenheit" ? "°F" : "°C";
      const lines = (w.daily?.time ?? []).map((d, i) => `${d}: ${w.daily!.temperature_2m_min[i]}–${w.daily!.temperature_2m_max[i]}${deg}, rain ${w.daily!.precipitation_sum[i]} mm`);
      return `${p.name}${p.country ? ", " + p.country : ""}: now ${w.current?.temperature_2m}${deg}, wind ${w.current?.wind_speed_10m} km/h.\n${lines.join("\n")}`;
    }, { name: "forecast", description: "Current weather and forecast for a city.", schema: weatherSchema }),
  },
  {
    id: "lc-unit-converter", name: "Unit converter (LangChain)", description: "Converts length, weight, volume and temperature exactly.", fn: "convert", fnDescription: "Convert a value from one unit to another.",
    settings: [{ key: "decimals", label: "Decimal places", type: "number", default: "4" }], schema: convertSchema,
    make: (cfg) => tool(async (input) => {
      const { value, from, to } = input as z.infer<typeof convertSchema>;
      const d = Math.min(10, Math.max(0, Math.round(Number(cfg.decimals ?? 4)) || 0));
      return `${value} ${from} = ${Number(convertUnits(value, from, to).toFixed(d))} ${to}`;
    }, { name: "convert", description: "Convert a value from one unit to another.", schema: convertSchema }),
  },
  {
    id: "lc-text-stats", name: "Text statistics (LangChain)", description: "Counts words, characters, sentences and reading time of a text.", fn: "measure", fnDescription: "Word, character and sentence counts plus reading time.",
    settings: [{ key: "wpm", label: "Reading speed (words per minute)", type: "number", default: "220" }], schema: statsSchema,
    make: (cfg) => tool(async (input) => {
      const { text } = input as z.infer<typeof statsSchema>;
      const words = text.trim().split(/\s+/).filter(Boolean).length;
      const sentences = (text.match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? []).length;
      const wpm = Math.max(50, Math.round(Number(cfg.wpm)) || 220);
      return `${words} words, ${text.length} characters, ${sentences} sentences, about ${Math.max(1, Math.round(words / wpm))} min to read.`;
    }, { name: "measure", description: "Word, character and sentence counts plus reading time.", schema: statsSchema }),
  },
];

/** The JSON schema for the model, made from the Zod schema. */
export const jsonSchemaOf = (s: z.ZodType): Record<string, unknown> => { const j = z.toJSONSchema(s) as Record<string, unknown>; delete j.$schema; return j; };

/** Runs one catalog tool the LangChain way: Zod checks the arguments, then the tool runs. Throws a plain message on bad input. */
export async function runLcTool(e: LcCatalogEntry, args: Record<string, unknown>, cfg: Record<string, string>, deps: ToolDeps): Promise<string> {
  const parsed = e.schema.safeParse(args);
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; "));
  return String(await e.make(cfg, deps).invoke(parsed.data));
}
