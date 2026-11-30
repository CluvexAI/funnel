// LIVE check of the LinkedIn database against the real InsForge table, in a throwaway workspace that is removed at the end.
// Skipped unless LI_LIVE=1 (it writes to the real project). Run: LI_LIVE=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run lib/outreach/__tests__/linkedin-live.test.ts
import { afterAll, expect, it } from "vitest";
import { buildCompany, buildPerson, dbRepo } from "../linkedin-db";
import { emptyFilters } from "../search";

const live = process.env.LI_LIVE === "1" && !!process.env.INSFORGE_URL && !!process.env.INSFORGE_API_KEY;
const run = live ? it : it.skip;
const ws = `smoke-${Date.now()}`;
const r = dbRepo(ws);
const other = dbRepo(`${ws}-other`);
const now = Date.now();
const f = (p: Record<string, unknown>) => ({ ...emptyFilters(), ...p });
// Whatever happens, leave nothing behind in the real table.
afterAll(async () => {
  if (!live) return;
  const rows = [...(await r.search("person", f({}), 0, 500)).rows, ...(await r.search("company", f({}), 0, 500)).rows];
  if (rows.length) await r.remove(rows.map((x) => x.id));
});
const ok = (name: string, cond: boolean, extra = "") => expect(cond, `${name} ${extra}`).toBe(true);

run("works end to end against the real InsForge table", async () => {
  const ann = buildPerson({ kind: "person", name: "Ann Lee", headline: "Founder & CEO at Smile Dental", location: "Pune, India", url: "https://www.linkedin.com/in/ann-lee" }, now)!;
  const bob = buildPerson({ kind: "person", name: "Bob Ray", headline: "Head of Marketing at Acme", location: "Austin, Texas, USA", skills: "SEO, Content", url: "https://www.linkedin.com/in/bob-ray" }, now + 1)!;
  const smile = buildCompany({ kind: "company", name: "Smile Dental", url: "https://www.linkedin.com/company/smile-dental", website: "smile.test", industry: "Hospitals and Health Care", size: "11-50 employees", location: "Pune", founded: 2012, specialities: "Orthodontics, Implants" }, now + 2)!;
  const first = await r.upsert([ann, bob, smile]);
  ok("insert three", first.added === 3 && first.updated === 0, JSON.stringify(first));
  const again = await r.upsert([{ ...ann, id: "li_other_id", headline: "Founder & CEO at Smile Dental", location: "Pune, Maharashtra" }]);
  ok("same profile updates instead of duplicating", again.added === 0 && again.updated === 1, JSON.stringify(again));
  ok("counts", JSON.stringify(await r.counts()) === JSON.stringify({ people: 2, companies: 1 }), JSON.stringify(await r.counts()));
  const q = async (kind: "person" | "company", p: Record<string, unknown>) => (await r.search(kind, f(p), 0, 50)).rows.map((x) => x.firstName || x.company);
  ok("job title", JSON.stringify(await q("person", { jobTitles: ["marketing"] })) === '["Bob"]', JSON.stringify(await q("person", { jobTitles: ["marketing"] })));
  // A space in a term used to make the database refuse the whole filter ("failed to parse filter").
  ok("job title with a space", JSON.stringify(await q("person", { jobTitles: ["Head of Marketing"] })) === '["Bob"]', JSON.stringify(await q("person", { jobTitles: ["Head of Marketing"] })));
  ok("place with a space", JSON.stringify(await q("person", { locations: ["Austin, Texas"] })) === '["Bob"]');
  ok("level", JSON.stringify(await q("person", { levels: ["Owner / Founder"] })) === '["Ann"]');
  ok("department", JSON.stringify(await q("person", { departments: ["Marketing"] })) === '["Bob"]');
  ok("location alias", JSON.stringify(await q("person", { locations: ["United States"] })) === '["Bob"]');
  ok("'us' means the United States", JSON.stringify(await q("person", { locations: ["us"] })) === '["Bob"]');
  ok("a place too short to search matches nothing", (await q("person", { locations: ["zz"] })).length === 0);
  ok("skills", JSON.stringify(await q("person", { skills: ["seo"] })) === '["Bob"]');
  ok("first name", JSON.stringify(await q("person", { firstName: "ann" })) === '["Ann"]');
  ok("company name", (await q("person", { company: "smile" })).length === 1);
  ok("company: industry + size + founded + specialities", JSON.stringify(await q("company", { industries: ["Healthcare"], sizes: ["11-50"], foundedFrom: 2010, foundedTo: 2015, specialities: ["implant"] })) === '["Smile Dental"]');
  ok("company: founded range excludes", (await q("company", { foundedFrom: 2020 })).length === 0);
  ok("tricky characters are harmless", (await q("person", { jobTitles: ["a,b),(c*"] })).length === 0);
  ok("another workspace sees nothing", (await other.search("person", f({}), 0, 50)).total === 0 && (await other.counts()).people === 0);
  const page = await r.search("person", f({}), 0, 1);
  ok("paging with a total", page.total === 2 && page.rows.length === 1);
  const co = await r.companyFor("smile dental", "");
  ok("company lookup is case-insensitive", co?.company === "Smile Dental");
  ok("people at a company", (await r.peopleAt("Smile Dental", "")).length === 1);
  // contact columns and erase by profile link / by email
  const eve = { ...buildPerson({ kind: "person", name: "Eve Ng", headline: "COO | Smile Dental", url: "https://www.linkedin.com/in/eve-ng" }, now + 3)!, email: "eve@smile.test", emailStatus: "valid", phone: "+15550109999", phoneSource: "provider" };
  const dan = buildPerson({ kind: "person", name: "Dan Fox", headline: "CTO at Acme", url: "https://www.linkedin.com/in/dan-fox" }, now + 4)!;
  await r.upsert([eve, dan]);
  const back = (await r.search("person", f({ firstName: "eve" }), 0, 5)).rows[0];
  ok("email, status, phone and source round-trip", back.email === "eve@smile.test" && back.emailStatus === "valid" && back.phone === "+15550109999" && back.source === "extension" && back.title === "COO" && back.company === "Smile Dental", JSON.stringify(back));
  ok("erase by email (any case)", (await r.removeWhere({ email: "EVE@smile.test" })) === 1);
  ok("erase by profile link", (await r.removeWhere({ url: "https://www.linkedin.com/in/dan-fox" })) === 1);
  ok("erase touches only this workspace", (await other.removeWhere({ url: "https://www.linkedin.com/in/ann-lee" })) === 0 && (await r.counts()).people === 2);
  const gone = await r.remove((await r.search("person", f({}), 0, 50)).rows.map((x) => x.id).concat(co ? [co.id] : []));
  ok("remove", gone === 3 && (await r.counts()).people === 0, String(gone));
}, 120_000);
