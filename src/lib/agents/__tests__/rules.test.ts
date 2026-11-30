// The rules agents (ad image, niche rules, Sales / ROAS employee, Sales Agent) run on what the admin published, and on today's
// defaults until then. Each setting is checked on save, and a bad stored value falls back to the default instead of breaking the page.

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agents-rules-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json"); // the admin audit log: never the real one

const store = await import("../store");
const { validateParams, resolveParams, PARAM_SCHEMAS } = await import("../params");
const { liveAdRules } = await import("../rules-live");
const { liveSalesRules } = await import("../sales-live");
const rules = await import("@/components/ai-ads/agent-rules");
const { offerFor, nicheAdDraft } = await import("@/components/ai-ads/niches");
const { renderAdSvg, wrapLines } = await import("@/components/ai-ads/ad-image");
const { DEFAULT_SALES_RULES, cleanSalesRules } = await import("@/components/pipeline/center-rules");

const admin = { id: "a1", email: "admin@example.com" };
const publish = (slug: string, params: Record<string, string>) => {
  store.updateAgentSettings(slug, { owner: "Owner" }, admin);
  const saved = store.saveDraft(slug, { params }, admin);
  expect(saved.ok).toBe(true);
  expect(store.publishDraft(slug, admin).ok).toBe(true);
};

describe("parameter kinds are checked on save", () => {
  it("colours, times and texts", () => {
    expect(validateParams("ai-ads-image", { theme_bold_from: "red" }).ok).toBe(false);
    expect(validateParams("ai-ads-image", { theme_bold_from: "#abc" }).ok).toBe(false);
    const ok = validateParams("ai-ads-image", { theme_bold_from: "#112233" });
    expect(ok.ok && ok.params.theme_bold_from).toBe("#112233");
    expect(validateParams("ai-sales-agent", { quiet_start: "9am" }).ok).toBe(false);
    expect(validateParams("ai-sales-agent", { quiet_start: "21:00", quiet_end: "09:00" }).ok).toBe(false); // starts after it ends
    expect(validateParams("ai-sales-agent", { platform_window_start: "20:00", platform_window_end: "08:00" }).ok).toBe(false);
    expect(validateParams("ads-niche-agent", { offer_cta: "" }).ok).toBe(true); // a blank field takes its default
    expect(validateParams("ads-niche-agent", { offer_cta: "x".repeat(40) }).ok).toBe(false);
    expect(validateParams("ads-niche-agent", { offer_discount_pct: "120" }).ok).toBe(false);
    expect(validateParams("ads-niche-agent", { default_daily_budget: "10" }).ok).toBe(false);
    expect(validateParams("ai-sales-agent", { max_touches: "0" }).ok).toBe(false);
  });

  it("every schema's defaults pass its own validation", () => {
    for (const slug of Object.keys(PARAM_SCHEMAS)) {
      const all = Object.fromEntries(PARAM_SCHEMAS[slug].map((d) => [d.key, String(d.default)]));
      expect(validateParams(slug, all).ok).toBe(true);
    }
  });

  it("a bad stored value falls back to the default", () => {
    const p = resolveParams("ai-ads-image", { theme_bold_from: "nonsense", headline_wrap_chars: "9999" });
    expect(p.theme_bold_from).toBe("#111827");
    expect(p.headline_wrap_chars).toBe(20);
  });
});

describe("defaults equal today's behaviour", () => {
  it("the niche rules give the original default offer and draft", () => {
    const o = offerFor("Dental Clinics");
    expect(o).toEqual({ title: "20% Off Your First Dental Clinics Visit", includes: "Free consultation\nUpfront pricing\nSatisfaction guarantee", cta: "Book Now", urgency: "This week only" });
    const d = nicheAdDraft("Dental Clinics");
    expect(d.dailyBudget).toBe(500);
    expect(d.descriptions).toEqual(["Free consultation", "Upfront pricing", "Book Now — This week only"]);
  });

  it("the ad image uses the original palette and wrapping", () => {
    const svg = renderAdSvg({ headline: "Free Tanning Consultation Today", subline: "s", badge: "b", theme: "sunrise", icon: "x" }, { name: "N", cta: "Call" });
    expect(svg).toContain('stop-color="#F97316"');
    expect(svg).toContain('stop-color="#DB2777"');
    expect(wrapLines("Free Tanning Consultation Today", 20, 3)).toEqual(["Free Tanning", "Consultation Today"]);
  });

  it("the Sales Agent's defaults equal the wizard's old constants", () => {
    expect(DEFAULT_SALES_RULES.defaults).toMatchObject({ quietStart: "09:00", quietEnd: "20:00", maxTouches: 8, dailyCaps: { sms: 3, call: 2, email: 3 }, maxDiscountPct: 10, monthlyBudget: 2000, handoffAboveAmount: 50000, approvalsRequiredUntil: 25 });
    expect(DEFAULT_SALES_RULES).toMatchObject({ paused: false, bannedTerms: [], sendTier: "automate", window: { start: "00:00", end: "23:59" } });
    expect(cleanSalesRules(undefined)).toEqual(DEFAULT_SALES_RULES);
  });
});

describe("published settings reach the code", () => {
  it("niche rules: the default offer, the draft and Create Ad's fallback", () => {
    publish("ads-niche-agent", { offer_discount_pct: "35", offer_cta: "Call Today", offer_urgency: "Ends Sunday", offer_includes: "Free parking\nSame-day slots", default_daily_budget: "900" });
    rules.applyAdAgentRules(liveAdRules());
    const o = offerFor("Dental Clinics");
    expect(o.title).toBe("35% Off Your First Dental Clinics Visit");
    expect(o.cta).toBe("Call Today");
    expect(o.urgency).toBe("Ends Sunday");
    const d = nicheAdDraft("Dental Clinics");
    expect(d.dailyBudget).toBe(900);
    expect(d.descriptions).toEqual(["Free parking", "Same-day slots", "Call Today — Ends Sunday"]);
  });

  it("ad image: colours and wrapping", () => {
    publish("ai-ads-image", { theme_sunrise_from: "#112233", headline_wrap_chars: "12", headline_max_lines: "2" });
    rules.applyAdAgentRules(liveAdRules());
    const svg = renderAdSvg({ headline: "Free Tanning Consultation Today", subline: "", badge: "", theme: "sunrise", icon: "x" }, { name: "N", cta: "Call" });
    expect(svg).toContain('stop-color="#112233"');
    expect((svg.match(/font-weight="800"/g) ?? []).length).toBeGreaterThan(0);
    expect(wrapLines("Free Tanning Consultation Today", rules.getImageRules().wrapChars, rules.getImageRules().maxLines).length).toBe(2);
  });

  it("a paused agent goes back to the defaults", () => {
    store.setAgentStatus("ads-niche-agent", "paused", admin);
    expect(liveAdRules().niche.cta).toBe("Book Now");
    store.setAgentStatus("ads-niche-agent", "active", admin);
    expect(liveAdRules().niche.cta).toBe("Call Today");
    rules.applyAdAgentRules(undefined);
    expect(offerFor("X").cta).toBe("Book Now");
  });

  it("Sales Agent: banned terms, tier, kill switch, window and new-pipeline defaults", () => {
    expect(liveSalesRules()).toMatchObject({ paused: false, bannedTerms: [], sendTier: "automate" });
    store.setGuardrails("ai-sales-agent", { brandVoice: "", bannedTerms: ["miracle cure"], neverDo: [], confirmBeforeDelete: false }, admin);
    store.setTiers("ai-sales-agent", { send_message: { tier: "human_approval", limit: "" } }, admin);
    publish("ai-sales-agent", { max_touches: "5", daily_cap_sms: "1", platform_window_start: "08:00", platform_window_end: "21:00" });
    const r = liveSalesRules();
    expect(r.bannedTerms).toEqual(["miracle cure"]);
    expect(r.sendTier).toBe("human_approval");
    expect(r.defaults.maxTouches).toBe(5);
    expect(r.defaults.dailyCaps.sms).toBe(1);
    expect(r.window).toEqual({ start: "08:00", end: "21:00" });
    store.setAgentStatus("ai-sales-agent", "paused", admin);
    expect(liveSalesRules().paused).toBe(true);
    store.setAgentStatus("ai-sales-agent", "active", admin);
    store.setMasterPause(true, admin);
    expect(liveSalesRules().paused).toBe(true);
    store.setMasterPause(false, admin);
  });

  it("an older store's Sales Agent send tier is moved to Automate once, so nothing suddenly needs approval", () => {
    // A fresh store seeds "send a message" as Automate, and the migration never touches an admin's later choice.
    expect(store.getTiers("ai-sales-agent").send_message.tier).toBe("human_approval"); // the admin set it above
    expect(store.getAgent("ai-sales-agent")!.actions.find((a) => a.key === "send_message")!.defaultTier).toBe("automate");
  });
});
