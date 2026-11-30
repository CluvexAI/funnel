import { describe, expect, it } from "vitest";
import { insertVars, MAX_CUSTOM_INSERTS, ownerFacts, sanitizeInserts } from "../ad-inserts";
import { fillAdVariables } from "../ad-launch";
import { builtinCopies } from "../ad-text";

describe("sanitizeInserts", () => {
  it("trims, caps lengths and removes control characters", () => {
    const i = sanitizeInserts({ businessName: "  Cluvex \n Digital  ", phone: "x".repeat(99), address: "a\u0000b" });
    expect(i.businessName).toBe("Cluvex Digital");
    expect(i.phone).toHaveLength(30);
    expect(i.address).toBe("a b");
  });

  it("ignores anything that isn't text and survives junk input", () => {
    expect(sanitizeInserts(null).custom).toEqual([]);
    expect(sanitizeInserts("nope").businessName).toBe("");
    expect(sanitizeInserts({ businessName: 42, custom: "x" })).toMatchObject({ businessName: "", custom: [] });
  });

  it("keeps custom inserts tidy: clean names, no empties, no duplicates, capped", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ key: `Item ${i}`, value: `v${i}` }));
    const i = sanitizeInserts({ custom: [{ key: " Opening {Hours}! ", value: "Mon–Sat" }, { key: "opening hours", value: "dup" }, { key: "", value: "x" }, { key: "k", value: "" }, ...many] });
    expect(i.custom[0]).toEqual({ key: "Opening Hours", value: "Mon–Sat" });
    expect(i.custom.filter((c) => c.key.toLowerCase() === "opening hours")).toHaveLength(1);
    expect(i.custom.length).toBeLessThanOrEqual(MAX_CUSTOM_INSERTS);
  });
});

describe("using the inserts in an ad", () => {
  const ins = sanitizeInserts({ businessName: "Cluvex", phone: "+91 98301 15813", area: "Kolkata", custom: [{ key: "Opening Hours", value: "Mon–Sat 10–8" }] });

  it("builds variables keyed lower-case, leaving empty values out", () => {
    expect(insertVars(ins)).toEqual({ "business name": "Cluvex", "business phone": "+91 98301 15813", "target area name": "Kolkata", "opening hours": "Mon–Sat 10–8" });
  });

  it("fills them in the copy, however the variable is spaced or cased", () => {
    const out = fillAdVariables("Call {{Business Phone}} — {{ opening   hours }} in {{Target Area Name}}", { business: "Cluvex", area: "Kolkata", extra: insertVars(ins) });
    expect(out).toBe("Call +91 98301 15813 — Mon–Sat 10–8 in Kolkata");
  });

  it("never posts a variable nobody defined", () => {
    const out = fillAdVariables("Hello {{Unknown Thing}}. Visit {{Business Website}} today!", { business: "Cluvex", area: "", extra: insertVars(ins) });
    expect(out).not.toMatch(/\{\{/);
    expect(out).toBe("Hello. Visit today!");
  });

  it("a value that looks like a regex or $-pattern is inserted literally", () => {
    const out = fillAdVariables("Deal: {{Promo}}", { business: "X", area: "", extra: { promo: "$& (20+) \\d" } });
    expect(out).toBe("Deal: $& (20+) \\d");
  });

  it("gives the AI only what the owner wrote, and nothing when empty", () => {
    const facts = ownerFacts(ins);
    expect(facts).toContain("Phone: +91 98301 15813");
    expect(facts).toContain("Opening Hours: Mon–Sat 10–8");
    expect(facts).not.toContain("Website:");
    expect(ownerFacts(sanitizeInserts({}))).toBe("");
  });

  it("the built-in copy calls the owner's number when there is one", () => {
    const withPhone = builtinCopies({ niche: "Yoga", businessName: "Zen", offer: "Try a class! 🧘", discount: false, phone: "+91 98301 15813" });
    expect(withPhone.join("\n")).toContain("Call +91 98301 15813 today");
    const without = builtinCopies({ niche: "Yoga", businessName: "Zen", offer: "Try a class! 🧘", discount: false });
    expect(without.join("\n")).not.toContain("Call ");
  });
});
