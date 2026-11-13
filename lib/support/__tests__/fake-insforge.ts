// In-memory stand-in for the InsForge SDK database client: just the calls the support store makes (select / eq / gt / order / limit, insert([rows]), update().eq().select()).
type Row = Record<string, any>;
export const FAKE = { tables: new Map<string, Row[]>(), missing: new Set<string>(), calls: 0 };
const pk: Record<string, string> = { support_threads: "reseller_id", support_messages: "id" };
export function createAdminClient() {
  return {
    database: {
      from(table: string) {
        const rows = () => FAKE.tables.get(table) ?? (FAKE.tables.set(table, []), FAKE.tables.get(table)!);
        const err = () => (FAKE.missing.has(table) ? { message: `relation "${table}" does not exist` } : null);
        const q: any = { filters: [] as ((r: Row) => boolean)[], ord: null as null | [string, boolean], lim: Infinity, patch: null as Row | null, ret: false, cols: "*" };
        const run = () => {
          FAKE.calls++;
          if (err()) return { data: null, error: err() };
          let out = rows().filter((r) => q.filters.every((f: any) => f(r)));
          if (q.patch) { out.forEach((r) => Object.assign(r, q.patch)); }
          if (q.ord) { const [c, asc] = q.ord; out = [...out].sort((a, b) => (asc ? 1 : -1) * (Number(a[c]) - Number(b[c]) || String(a[c]).localeCompare(String(b[c])))); }
          out = out.slice(0, q.lim);
          if (q.cols !== "*" && !q.patch || (q.patch && q.ret && q.cols !== "*")) out = out.map((r) => Object.fromEntries(q.cols.split(",").map((c: string) => [c.trim(), r[c.trim()]])));
          else out = out.map((r) => ({ ...r }));
          return { data: out, error: null };
        };
        const b: any = {
          select(cols = "*") { q.cols = cols; if (q.patch) q.ret = true; return b; },
          eq(c: string, v: any) { q.filters.push((r: Row) => r[c] === v); return b; },
          gt(c: string, v: any) { q.filters.push((r: Row) => Number(r[c]) > Number(v)); return b; },
          order(c: string, o?: { ascending?: boolean }) { q.ord = [c, o?.ascending !== false]; return b; },
          limit(n: number) { q.lim = n; return b; },
          update(p: Row) { q.patch = p; return b; },
          insert(list: Row[]) {
            if (!Array.isArray(list)) throw new Error("insert takes an array");
            FAKE.calls++;
            if (err()) return Promise.resolve({ data: null, error: err() });
            for (const r of list) {
              if (rows().some((x) => x[pk[table]] === r[pk[table]])) return Promise.resolve({ data: null, error: { message: "duplicate key value violates unique constraint" } });
              if (table === "support_messages" && !(FAKE.tables.get("support_threads") ?? []).some((t) => t.reseller_id === r.reseller_id)) return Promise.resolve({ data: null, error: { message: "foreign key violation" } });
            }
            rows().push(...list.map((r) => ({ ...r })));
            return Promise.resolve({ data: list, error: null });
          },
          then(res: any, rej: any) { return Promise.resolve(run()).then(res, rej); },
        };
        return b;
      },
    },
  };
}
