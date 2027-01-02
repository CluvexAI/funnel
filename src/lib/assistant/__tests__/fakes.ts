// Test helpers: fake tool dependencies that count what was done, and a fake Claude that replays a script.
import { vi } from "vitest";
import type { AuditView, ToolDeps } from "../tools";

export const T0 = Date.UTC(2026, 11, 28, 6, 0, 0); // 28 Dec 2026, 11:30 India time

export function fakeDeps(over: { audits?: AuditView[]; crm?: unknown; credits?: boolean; search?: ToolDeps["search"] } = {}) {
  const counts = { search: 0, audit: 0, charged: [] as string[], funnels: [] as string[] };
  const deps: ToolDeps = {
    now: T0,
    prices: () => ({ find: 1, quick: 5, deep: 15 }),
    business: (raw) => (typeof raw.name === "string" && raw.name.trim() ? { name: String(raw.name).trim(), website: String(raw.website ?? ""), city: String(raw.city ?? "") } : { error: "Enter the business name." }),
    search: over.search ?? (async () => { counts.search++; return { configured: true, businesses: [{ name: "Smile Dental", category: "Dentist", phone: "+91 98765 43210", website: "", rating: 4.1, reviews: 12, mapsUrl: "https://maps.example/1", score: 80, opportunities: ["No website"] }] }; }),
    startAudit: (biz) => { counts.audit++; return { id: "au_1", createdAt: T0, name: String(biz.name), status: "analysing", percent: 8, score: null, slug: "" }; },
    audits: () => over.audits ?? [],
    crm: () => over.crm ?? null,
    actionsRanToday: () => 0,
    buildFunnel: (spec) => { counts.funnels.push(spec.name); return { ok: true, id: "fnl_1", name: spec.name, siteId: "site_1", steps: spec.steps.map((s) => s.type) }; },
    charge: async (tool, _units, run) => {
      if (over.credits === false) return { ok: false, error: "You do not have enough credits." };
      counts.charged.push(tool);
      return { ok: true, value: await run() };
    },
  };
  return { deps, counts };
}

export const textReply = (t: string) => ({ content: [{ type: "text", text: t }], stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 5 } });
export const toolReply = (...uses: { name: string; input: unknown }[]) => ({ content: uses.map((u, i) => ({ type: "tool_use", id: `tu_${i}`, name: u.name, input: u.input })), stop_reason: "tool_use", usage: { input_tokens: 10, output_tokens: 5 } });

/** A fake Claude: each call returns the next scripted reply (then a plain "ok"), and every request body is kept for inspection. */
export function fakeClaude(...script: object[]) {
  const bodies: Record<string, unknown>[] = [];
  const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify(script.shift() ?? textReply("ok")), { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { fetchImpl, bodies };
}
