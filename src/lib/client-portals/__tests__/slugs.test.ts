// Client Portals — slug rules (CP-2).
import { describe, expect, it } from "vitest";
import {
  isValidSlug,
  pruneSlugs,
  REDIRECT_DAYS,
  retireSlug,
  slugify,
  uniqueSlug,
  validateSlug,
} from "@/lib/client-portals/slugs";

describe("validateSlug", () => {
  it("accepts lowercase words with dashes", () => {
    expect(validateSlug("anushrees-fine-dine").ok).toBe(true);
    expect(validateSlug("shop24").ok).toBe(true);
  });

  it("rejects reserved route words", () => {
    for (const reserved of ["admin", "api", "shop", "p", "www", "settings"]) {
      const result = validateSlug(reserved);
      expect(result.ok).toBe(false);
    }
  });

  it("rejects bad length, case and characters", () => {
    expect(validateSlug("ab").ok).toBe(false);
    expect(validateSlug("a".repeat(41)).ok).toBe(false);
    expect(validateSlug("My-Shop").ok).toBe(false);
    expect(validateSlug("my shop").ok).toBe(false);
    expect(validateSlug("-leading").ok).toBe(false);
    expect(validateSlug("double--dash").ok).toBe(false);
  });
});

describe("slugify", () => {
  it("slugifies business names", () => {
    expect(slugify("Anushree's Fine Dine")).toBe("anushree-s-fine-dine");
    expect(slugify("Chandni Salon & Spa")).toBe("chandni-salon-and-spa");
  });

  it("survives non-English names (fallback)", () => {
    expect(slugify("रेस्तरां")).toMatch(/^[a-z0-9-]{3,40}$/);
    expect(slugify("")).toMatch(/^[a-z0-9-]{3,40}$/);
    expect(slugify("日本語店舗")).toMatch(/^[a-z0-9-]{3,40}$/);
  });

  it("never produces a reserved slug", () => {
    expect(isValidSlug(slugify("admin"))).toBe(true); // falls through to admin-1 style
  });
});

describe("uniqueSlug", () => {
  it("adds numeric suffixes on collision", () => {
    const taken = new Set(["my-shop", "my-shop-2"]);
    expect(uniqueSlug("my-shop", taken)).toBe("my-shop-3");
  });

  it("respects the 40-char limit while suffixing", () => {
    const long = "a".repeat(40);
    const result = uniqueSlug(long, new Set([long]));
    expect(result.length).toBeLessThanOrEqual(40);
    expect(result).toBe(`${"a".repeat(38)}-2`);
  });

  it("keeps old slugs out of new allocations", () => {
    const taken = new Set(["taken"]);
    expect(uniqueSlug("taken", taken)).toBe("taken-2");
  });
});

describe("retireSlug redirects (90 days)", () => {
  const now = 1_000_000_000_000;

  it("keeps the old slug redirecting for 90 days", () => {
    const previous = retireSlug([], "old-name", now);
    expect(previous).toEqual([{ slug: "old-name", until: now + REDIRECT_DAYS * 86_400_000 }]);
    expect(pruneSlugs(previous, now + 89 * 86_400_000).length).toBe(1);
    expect(pruneSlugs(previous, now + 91 * 86_400_000).length).toBe(0);
  });

  it("deduplicates repeated renames", () => {
    let previous = retireSlug([], "a", now);
    previous = retireSlug(previous, "b", now);
    previous = retireSlug(previous, "a", now);
    expect(previous.filter((p) => p.slug === "a").length).toBe(1);
  });
});
