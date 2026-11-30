import { describe, expect, it } from "vitest";
import { COUNTRY_DIAL, cleanPhone, defaultDialFor, joinPhone } from "../phone";

describe("mobile numbers with a country code", () => {
  it("builds +<code><number>, ignoring spaces, dashes, brackets and a leading 0", () => {
    expect(joinPhone("91", "98765 43210")).toBe("+919876543210");
    expect(joinPhone("91", "098765-43210")).toBe("+919876543210");
    expect(joinPhone("1", "(415) 555-2671")).toBe("+14155552671");
  });
  it("refuses anything too short, too long, not digits, or without the +", () => {
    expect(joinPhone("91", "123")).toBe("");
    expect(joinPhone("91", "abc")).toBe("");
    expect(joinPhone("91", "9".repeat(20))).toBe("");
    expect(cleanPhone("919876543210")).toBe("");
    expect(cleanPhone("+0123456789")).toBe("");
    expect(cleanPhone(undefined)).toBe("");
    expect(cleanPhone("+919876543210")).toBe("+919876543210");
  });
  it("preselects a calling code from the currency, and lists the codes", () => {
    expect(defaultDialFor("INR")).toBe("91");
    expect(defaultDialFor("GBP")).toBe("44");
    expect(COUNTRY_DIAL.length).toBeGreaterThan(30);
  });
});
