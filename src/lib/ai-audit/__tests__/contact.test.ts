import { describe, expect, it } from "vitest";
import { cleanContact, contactFromBrandText, contactReady, telHref, whatsappHref } from "../contact";
import { profileFor } from "../profiles";
import { typeGuidance } from "../agent";

describe("audit contact", () => {
  const c = { company: "Cluvex Digital Solutions", person: "Kalki", whatsapp: "98310 12129", phone: "+91 98310 12129" };

  it("trims fields and drops a number that is not plausible", () => {
    expect(cleanContact({ company: "  Acme   Ltd ", person: " Ravi ", whatsapp: "abc", phone: "12" })).toEqual({ company: "Acme Ltd", person: "Ravi", whatsapp: "", phone: "", website: "" });
    expect(cleanContact(null)).toEqual({ company: "", person: "", whatsapp: "", phone: "", website: "" });
    expect(cleanContact({ whatsapp: "98310 12129; DROP TABLE" }).whatsapp).toBe("98310 12129");
  });

  it("reads the saved branding, falling back to the signed-in user for the contact person", () => {
    const text = JSON.stringify({ name: "Cluvex Digital Solutions", slug: "cluvex", whatsapp: "9831012129", phone: "", contactPerson: "" });
    expect(contactFromBrandText(text, "Kalki")).toMatchObject({ company: "Cluvex Digital Solutions", person: "Kalki", whatsapp: "9831012129", phone: "" });
    expect(contactFromBrandText(null, "")).toEqual({ company: "", person: "", whatsapp: "", phone: "", website: "" });
    expect(contactFromBrandText("not json", "Kalki").person).toBe("Kalki");
  });

  it("is ready only with a company and a way to reach it", () => {
    expect(contactReady(c)).toBe(true);
    expect(contactReady({ ...c, whatsapp: "", phone: "" })).toBe(false);
    expect(contactReady({ ...c, company: "" })).toBe(false);
    expect(contactReady(undefined)).toBe(false);
  });

  it("builds a WhatsApp link with +91 added to a 10-digit number, and a tel link", () => {
    const href = whatsappHref(c, "Anushree's Fine Dine");
    expect(href.startsWith("https://wa.me/919831012129?text=")).toBe(true);
    expect(decodeURIComponent(href)).toContain("Hi Kalki");
    expect(decodeURIComponent(href)).toContain("Anushree's Fine Dine");
    expect(telHref(c)).toBe("tel:+919831012129");
    expect(whatsappHref({ ...c, whatsapp: "" }, "X")).toBe("");
    expect(telHref({ ...c, phone: "" })).toBe("");
  });
});

describe("trade profiles", () => {
  it("picks the profile for a Maps category and falls back to generic", () => {
    expect(profileFor("Family restaurant").id).toBe("food");
    expect(profileFor("Dental clinic").id).toBe("health");
    expect(profileFor("Gym").id).toBe("fitness");
    expect(profileFor("Beauty salon").id).toBe("beauty");
    expect(profileFor("Real estate agency").id).toBe("realty");
    expect(profileFor("Coaching institute").id).toBe("education");
    expect(profileFor("Space rental").id).toBe("generic"); // "spa" inside "space" is not a spa
    expect(profileFor("Transport service").id).toBe("generic");
    expect(profileFor("Student hostel").id).toBe("generic");
    expect(profileFor("Day spa").id).toBe("beauty");
    expect(profileFor(undefined).id).toBe("generic");
  });
  it("keeps the writer guidance the audit already used", () => {
    expect(typeGuidance("Restaurant")).toMatch(/menu/i);
    expect(typeGuidance("Dental clinic")).toMatch(/appointment/i);
  });
});
