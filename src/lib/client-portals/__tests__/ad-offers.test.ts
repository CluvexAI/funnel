import { afterEach, describe, expect, it, vi } from "vitest";
import { builtinCopies, builtinOffers, cleanCopies, cleanOffers, COPY_COUNT, nicheProfile, OFFER_COUNT } from "../ad-offers";

describe("ad offer suggestions", () => {
  it("builtin offers fit the kind of business and never invent prices", () => {
    for (const niche of ["Yoga", "Hair Salon", "Pizzeria", "Digital Marketing Agency", "Plumbing", "Something Unusual"]) {
      const offers = builtinOffers({ niche, discount: false });
      expect(offers).toHaveLength(OFFER_COUNT);
      expect(offers.join(" ")).not.toMatch(/\d+\s?%|₹|\$/);
    }
    expect(builtinOffers({ niche: "Hair Salon", discount: false }).join(" ")).toMatch(/glow|treat|relax/i);
    expect(builtinOffers({ niche: "Digital Marketing Agency", discount: false }).join(" ")).toMatch(/online|customers|growth/i);
  });

  it("a discount swaps in a generic welcome offer (no numbers)", () => {
    const offers = builtinOffers({ niche: "Yoga", discount: true });
    expect(offers[1]).toMatch(/welcome offer/i);
  });

  it("cleans model output: markers, quotes, dupes, overlong lines and the cap", () => {
    const cleaned = cleanOffers(["1. \"Book Now! ✨\"", "- book now! ✨", "x".repeat(200), 42, "  Try Us Today! 🎉 ", "A! 1", "B! 2", "C! 3", "D! 4"]);
    expect(cleaned[0]).toBe("Book Now! ✨");
    expect(cleaned).toHaveLength(OFFER_COUNT);
    expect(cleaned.filter((o) => o.toLowerCase() === "book now! ✨")).toHaveLength(1);
    expect(cleaned.every((o) => o.length <= 70)).toBe(true);
  });

  it("returns nothing for non-array input", () => {
    expect(cleanOffers("nope")).toEqual([]);
  });
});

describe("generateAdOffers (network mocked)", () => {
  const input = { niche: "Yoga", businessName: "Zen", prompt: "top 5 offers", discount: false };
  const reply = (text: string) => ({ ok: true, json: async () => ({ content: [{ type: "text", text }] }) }) as unknown as Response;

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("uses the builtin offers when no API key is configured (and never calls the network)", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { generateAdOffers } = await import("../ad-offers");
    const out = await generateAdOffers(input);
    expect(out.source).toBe("builtin");
    expect(out.offers).toHaveLength(5);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns the model's offers, cleaned", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn(async () => reply('["1. Book Now! ✨","Try Us! 🎉","Join Today! 🚀"]')));
    const { generateAdOffers } = await import("../ad-offers");
    const out = await generateAdOffers(input);
    expect(out).toEqual({ offers: ["Book Now! ✨", "Try Us! 🎉", "Join Today! 🚀"], source: "ai" });
  });

  it("falls back to builtin on an upstream error, bad JSON, or too few offers", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    for (const f of [
      async () => ({ ok: false, json: async () => ({}) }) as unknown as Response,
      async () => reply("not json at all"),
      async () => reply('["Only one! ✨"]'),
    ]) {
      vi.stubGlobal("fetch", vi.fn(f));
      vi.resetModules();
      const { generateAdOffers } = await import("../ad-offers");
      expect((await generateAdOffers(input)).source).toBe("builtin");
    }
  });

  it("falls back to builtin when the network throws", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const { generateAdOffers } = await import("../ad-offers");
    expect((await generateAdOffers(input)).source).toBe("builtin");
  });
});

describe("ad copy", () => {
  const input = { niche: "Digital Marketing Agency", businessName: "Cluvex", offer: "Free SEO audit! 🔍", discount: false };

  it("builtin copies promote only the chosen offer and keep the platform variables", () => {
    const copies = builtinCopies(input);
    expect(copies).toHaveLength(COPY_COUNT);
    for (const c of copies) {
      expect(c).toContain("Free SEO audit! 🔍");
      expect(c).not.toMatch(/\d+\s?%|₹|\$/);
    }
    expect(copies.join("\n")).toContain("{{Target Area Name}}");
  });

  it("speaks to the business's customers, never to the category itself", () => {
    for (const niche of ["Digital Marketing Agency", "Hair Salon", "Gyms", "Something Unusual"]) {
      for (const c of builtinCopies({ ...input, niche })) {
        expect(c).not.toMatch(/attention .* customers/i);
        expect(c).toContain("Cluvex");
      }
    }
  });

  it("has a hook, benefits and a call to action in each ad: ✅ lines in the first two, a 'Why' sentence in the third", () => {
    const copies = builtinCopies(input);
    for (const c of copies) expect(c.split("\n\n").length).toBeGreaterThanOrEqual(3);
    expect(copies[0]).toMatch(/✅/);
    expect(copies[1]).toMatch(/✅/);
    expect(copies[2]).toMatch(/Why .+\?/);
  });

  it("the three angles are different", () => {
    const [a, b, c] = builtinCopies(input);
    expect(new Set([a, b, c]).size).toBe(3);
    expect(a.split("\n")[0]).not.toBe(b.split("\n")[0]);
  });

  it("a blank business name falls back to the {{Business Name}} variable", () => {
    expect(builtinCopies({ ...input, businessName: " " })[0]).toContain("{{Business Name}}");
  });

  it("cleans model output: trims, de-dupes, drops empty/overlong/non-strings, caps the count", () => {
    const cleaned = cleanCopies(["  Hello there  ", "hello there", "", 7, "x".repeat(2000), "Two", "Three", "Four"]);
    expect(cleaned).toEqual(["Hello there", "Two", "Three"]);
  });

  it("returns nothing for non-array input", () => {
    expect(cleanCopies({ a: 1 })).toEqual([]);
  });
});

describe("generateAdCopies is grounded on the business analysis", () => {
  const input = { niche: "Digital Marketing Agency", businessName: "Cluvex", offer: "Free SEO audit! 🔍", discount: false };
  const grounded = {
    gmbCategory: "Internet marketing service", gmbTypes: [], website: "", offerings: ["SEO"], notOffered: ["print design"], summary: "",
    sources: ["prompt"] as ("prompt" | "gmb" | "website" | "web")[], confidence: 0.8, gmbCategoryId: null,
    details: { phone: "", address: "", city: "", state: "", zip: "" },
  };

  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

  it("sends the verified research to the model and drops drafts that mention what the business doesn't offer", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ content: [{ type: "text", text: JSON.stringify(["Great SEO for you! 🚀", "Cheap print design deals! 🖨️", "Grow with us! 📈", "More leads! ✨"]) }] }) }) as unknown as Response);
    vi.stubGlobal("fetch", fetchMock);
    const { generateAdCopies } = await import("../ad-offers");
    const out = await generateAdCopies(input, grounded);
    const sent = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body).messages[0].content as string;
    expect(sent).toContain("The business really offers: SEO");
    expect(sent).toContain("does NOT offer");
    // the print-design draft is dropped, leaving 3 clean ones
    expect(out.source).toBe("ai");
    expect(out.copies.some((c) => /print design/i.test(c))).toBe(false);
    expect(out.copies).toHaveLength(3);
  });
});

describe("nicheProfile", () => {
  it("recognises the Business Profile niches", () => {
    const cases: [string, string][] = [
      ["Hair Salon", "beauty"], ["Med Spa", "beauty"], ["Gyms", "fitness"], ["Physical Therapy", "fitness"], ["Pizzeria", "food"],
      ["Auto Dealers", "auto"], ["Plumbing", "home"], ["Real Estate Agents", "realestate"], ["Mental Health", "medical"],
      ["Lawyers", "professional"], ["Digital Marketing Agency", "agency"], ["Wedding Photography", "events"], ["Music Lessons", "education"],
    ];
    for (const [niche, key] of cases) expect(nicheProfile(niche).key, niche).toBe(key);
  });

  it("falls back to a neutral profile that still names the niche", () => {
    const p = nicheProfile("Underwater Basket Weaving");
    expect(p.key).toBe("general");
    expect(p.hooks[0]).toContain("underwater basket weaving");
  });
});
