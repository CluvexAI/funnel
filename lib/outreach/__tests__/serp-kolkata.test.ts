// Google results as Google shows them for "site:linkedin.com/in/ (intitle:Founder ...) "Kolkata" "+91"" and the head-of-marketing search.
// Each one must come out with a place the LinkedIn database search for Kolkata finds, so the Prospects search does not show 0 people.
import { describe, expect, it } from "vitest";
import { needFrom, parseSerpResult, placeIn, withPlace } from "../serp";
import { buildPerson, matchRecord } from "../linkedin-db";
import { cleanFilters, parseQuery } from "../search";

const FOUNDERS = [
  ["Piyush Khaitan - Founder & Director at +91 Project", "Piyush Khaitan. Founder & Director at +91 Project | Building & Scaling Kolkata's Premier Cloud Kitchen & Gourmet Culinary Services. +91 Project - Corporate ..."],
  ["Sujay Saha - Founder and CEO | 20+ years of providing ...", "India · Founder and CEO · DGTALISTS Let's connect! Mobile/WhatsApp: +91 98304 02932 / +91 89104 35874 ... Sep 2012 - Jun 2016 3 years 10 months. Greater Kolkata Area. Director And ..."],
  ["Nimesh Shah (ex-BNI, Eden Founder Member, Kolkata)", "Self Employed at J. K. Advertising · M +91 98300 25496 E kolkata@jkad.in E nimesh.shah@amplasia.com · Experience: Adhunnik Mercantile Pvt. Ltd."],
  ["Prateep Sen - Founder at Tribeca Care & Curafoot", "CEO & Co-Founder. CuraFoot. Mar 2018 - Present 8 years 9 months. Greater Kolkata Area. Co-Founded Curafoot."],
  ["Basudev Das - founder of goldenlotus kolkata", "India · jewelry cad designer · goldenlotus Basudev Das · founder of goldenlotus kolkata"],
  ["Pratham Das - --Founder of Pritam Ad. We provide all kind ...", "Kolkata, West Bengal, India · Founder · Self-employed ... 91 9330505703 or my Gmail - daspratham35@gmail.com."],
];
const HEADS = [
  ["Pradip Chakraborty - Regional Manager| Marketing Head", "Kolkata, West Bengal, India · Senior Marketing and Admission Manager · KINGSTON EDUCATIONAL INSTITUTE ... 91 9088186922 | 8910353923 · Experience: KINGSTON EDUCATIONAL INSTITUTE · Location: Kolkata ..."],
  ["Jishnu Mukherjee - Operations & Marketing Head", "Head of Operations. Mint More Marketing. Jul 2024 - Mar 2025 9 months. Kolkata, West Bengal, India ... Worked at a PR agency ..."],
  ["Soumyajit Lahiri - Head Marketing at S&IB Services Private ...", "... Kolkata Area · 153 connections on LinkedIn. View Soumyajit Lahiri's profile ... Kolkata. Education. Malda Zilla School."],
  ["Karishma Sharma - Marketing Head | Global Brand & GTM ...", "India · Marketing head · Independent Consultant Xaviers College,Kolkata. Bachelor of Business Administration"],
  ["PRASSUN MAJUMDAR - Head Of Marketing", "PRASSUN MAJUMDAR. Head Of Marketing - Strategic Planning & Communication. BULLS EYE PRODUCTIONS. Kolkata, West Bengal, India."],
];

const need = needFrom({ location: "Kolkata" });
const saved = ([title, snippet]: string[], i: number) => {
  const p = parseSerpResult({ kind: "serp", title, snippet, url: `https://in.linkedin.com/in/p-${i}`, dial: "+91" })!;
  return buildPerson({ ...p, location: withPlace(p.location, need.location, `${title} ${snippet}`) } as unknown as Record<string, unknown>, 1)!;
};

describe("Google results for Kolkata reach the database search", () => {
  it("finds every founder with the founders-in-Kolkata search", () => {
    const f = cleanFilters(parseQuery("Founders in Kolkata +91").filters);
    expect(f.levels).toEqual(["Owner / Founder"]);
    expect(f.locations).toEqual(["Kolkata"]);
    for (const [i, r] of FOUNDERS.entries()) expect(matchRecord(saved(r, i), f, "person"), r[0]).toBe(true);
  });

  it("reads 'head of marketing in Kolkata' as a level, a department and a place, not the marketing industry", () => {
    const { filters } = parseQuery("head of marketing in Kolkata +91");
    expect(filters).toMatchObject({ levels: ["Head"], departments: ["Marketing"], locations: ["Kolkata"], industries: [], phoneCode: "+91" });
    for (const [i, r] of HEADS.entries()) expect(matchRecord(saved(r, i), cleanFilters(filters), "person"), r[0]).toBe(true);
  });

  it("matches jobTitle 'head of marketing' with variants like 'Head Marketing'", () => {
    const flt = cleanFilters({ jobTitles: ["head of marketing"], locations: ["Kolkata"] });
    expect(matchRecord(saved(HEADS[4], 4), flt, "person")).toBe(true); // Head Of Marketing
    expect(matchRecord(saved(HEADS[2], 2), flt, "person")).toBe(true); // Head Marketing at S&IB Services
  });

  it("unwraps google.com/goto redirect links to the real profile link", async () => {
    const { unwrapGoogleRedirectUrls } = await import("../brightdata");
    const items = [
      { title: "Pradip", snippet: "s", url: "https://www.google.com/goto?url=CAES123&gsessionid=xyz" },
      { title: "Direct", snippet: "s", url: "https://in.linkedin.com/in/direct" },
    ];
    const mockFetch = (async (u: string) => {
      expect(u).toBe("https://www.google.com/goto?url=CAES123");
      return new Response(null, { status: 302, headers: { location: "https://in.linkedin.com/in/pradip-chakraborty" } });
    }) as unknown as typeof fetch;
    await unwrapGoogleRedirectUrls(items, mockFetch);
    expect(items[0].url).toBe("https://in.linkedin.com/in/pradip-chakraborty");
    expect(items[1].url).toBe("https://in.linkedin.com/in/direct");
  });

  it("finds the place anywhere in the description", () => {
    expect(placeIn("Head of Operations. Mint More Marketing. Jul 2024 - Mar 2025 9 months. Kolkata, West Bengal, India ...")).toBe("Kolkata, West Bengal, India");
    expect(placeIn("... 3 years 10 months. Greater Kolkata Area. Director And ...")).toBe("Greater Kolkata Area");
    expect(placeIn("BULLS EYE PRODUCTIONS. Kolkata, West Bengal, India.")).toBe("Kolkata, West Bengal, India");
    expect(placeIn("View Experience, Education, Contact")).toBe("");
  });

  it("puts the place asked for in front of a bare country", () => {
    expect(withPlace("India", ["kolkata"], "goldenlotus kolkata")).toBe("Kolkata, India");
    expect(withPlace("Greater Kolkata Area", ["kolkata"])).toBe("Greater Kolkata Area");
    expect(withPlace("", [])).toBe("");
  });

  it("reads a phone number whose plus sign Google dropped, only with the dial code searched", () => {
    const r = { kind: "serp", title: "Pratham Das - Founder", snippet: "Kolkata · ... 91 9330505703 or my Gmail", url: "https://in.linkedin.com/in/pd" };
    expect(parseSerpResult({ ...r, dial: "+91" })!.phone).toBe("+919330505703");
    expect(parseSerpResult(r)!.phone).toBe("");
  });

  it("keeps a bracketed headline when the title has no dash", () => {
    const p = parseSerpResult({ title: "Nimesh Shah (ex-BNI, Eden Founder Member, Kolkata)", snippet: "", url: "https://in.linkedin.com/in/ns" })!;
    expect(p.name).toBe("Nimesh Shah");
    expect(p.headline).toBe("ex-BNI, Eden Founder Member, Kolkata");
  });
});
