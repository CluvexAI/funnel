// The wizard's launch runs the SAME real build job as the magic flow, driven by the form's own fields.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { GenerateFn } from "../catalogue";
import { rememberAnalysis } from "../analysis-cache";
import type { BusinessProfile } from "../business-profile";
import { runMagicCreate, startMagicCreate, type MagicInput, type WizardForm } from "../magic";
import { getPortalsDb, resetPortalsStore } from "../store";

const NOW = new Date(2026, 10, 4, 12, 0, 0).getTime();
let dir: string;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "wizard-launch-"));
  for (const k of ["PORTALS_STORE_PATH", "CONTENT_STUDIO_STORE_PATH", "ANTHROPIC_API_KEY"]) saved[k] = process.env[k];
  process.env.PORTALS_STORE_PATH = path.join(dir, "portals.json");
  process.env.CONTENT_STUDIO_STORE_PATH = path.join(dir, "cs.json");
  delete process.env.ANTHROPIC_API_KEY;
  resetPortalsStore();
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

const form: WizardForm = {
  snapshotId: "",
  firstName: "Tanmoy",
  lastName: "Das",
  businessName: "Rajdhani Chinese",
  niche: "Restaurant",
  phone: "",
  website: "",
  timezone: "Asia/Kolkata",
  address: "",
  city: "Kolkata",
  state: "",
  country: "India",
  zip: "",
  includeSampleData: true,
  accountType: "business",
  dueOnly: true,
};
const input = (key: string, over: Partial<MagicInput> = {}): MagicInput => ({
  agencyId: "agency_demo",
  actorId: "u_admin",
  email: "client@example.com",
  now: NOW,
  prompt: "Restaurant · Rajdhani Chinese · Kolkata",
  category: "restaurant",
  idempotencyKey: key,
  form,
  ...over,
});
const gen: GenerateFn = async () => ({
  engine: "claude",
  catalog: {
    category: "restaurant",
    categories: ["Chinese"],
    products: ["Veg Hakka Noodles", "Chilli Chicken", "Manchow Soup", "Spring Rolls"].map((name) => ({
      name,
      description: `${name} — freshly made`,
      categoryName: "Chinese",
      type: "menu_item",
      price: 180,
      compareAtPrice: null,
      badges: [],
      confidence: 0.9,
    })) as never,
  },
});

const profile = (): BusinessProfile => ({
  gmbCategory: "Chinese restaurant",
  gmbTypes: ["chinese_restaurant"],
  website: "https://rajdhani.example",
  offerings: ["Hakka noodles", "Chilli chicken"],
  notOffered: ["pizza"],
  summary: "Chinese restaurant",
  sources: ["gmb"],
  confidence: 0.8,
  gmbCategoryId: "restaurant",
  details: { phone: "+91 98300 11111", address: "12 Park St", city: "Kolkata", state: "West Bengal", zip: "700016" },
});

describe("wizard launch (form-driven magic job)", () => {
  it("builds the portal from the form, filling empty company fields from the analysis", async () => {
    rememberAnalysis("k1", profile());
    const r = await runMagicCreate(input("k1"), { generate: gen });
    if (!r.ok) throw new Error(r.error);
    const db = getPortalsDb();
    const portal = db.portals.find((p) => p.id === r.portalId)!;
    expect(portal.businessName).toBe("Rajdhani Chinese");
    expect(portal.phone).toBe("+91 98300 11111");
    expect(portal.website).toBe("https://rajdhani.example");
    const names = db.products.filter((p) => p.portalId === r.portalId).map((p) => p.name);
    expect(names).toContain("Chilli Chicken");
    expect(r.job.stages.find((s) => s.id === "research")?.status).toBe("done");
  });

  it("keeps what the reseller typed over the analysis", async () => {
    rememberAnalysis("k2", profile());
    const r = await runMagicCreate(input("k2", { form: { ...form, phone: "+91 90000 00000" } }), { generate: gen });
    if (!r.ok) throw new Error(r.error);
    expect(getPortalsDb().portals.find((p) => p.id === r.portalId)!.phone).toBe("+91 90000 00000");
  });

  it("creates no sample catalogue when sample data is off", async () => {
    rememberAnalysis("k3", profile());
    const r = await runMagicCreate(input("k3", { form: { ...form, includeSampleData: false } }), { generate: gen });
    if (!r.ok) throw new Error(r.error);
    expect(getPortalsDb().products.filter((p) => p.portalId === r.portalId && p.source === "ai")).toHaveLength(0);
  });

  it("replaying the same key returns the same job", () => {
    const a = startMagicCreate(input("k4"));
    const b = startMagicCreate(input("k4"));
    if (!a.ok || !b.ok) throw new Error("start failed");
    expect(b.replay).toBe(true);
    expect(b.job.id).toBe(a.job.id);
  });
});
