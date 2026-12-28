// The "Google profile details & links" report: every point present, described, linked from real ids, and never invented.

import { describe, expect, it } from "vitest";
import { buildProfileReport, cidFromDataId, type PointGroup, type ProfileInput } from "../profile-points";
import { detailsFrom, gbpFrom } from "../signals";

const PLACE = "ChIJ6ae-1Ad3AjoR29woPL5IhF0";
const row = {
  title: "Nizam's Restaurant", category: "Mughlai restaurant", categories: "Mughlai restaurant | Kebab shop", address: "23 & 24, Hogg St, near Axis Bank Atm, Kolkata, West Bengal 700087",
  complete_address: '{"borough":"Taltala","street":"23 & 24, Hogg St","city":"Kolkata","postal_code":"700087","state":"West Bengal","country":"IN"}',
  phone: "070447 23222", website: "", review_count: "11900", review_rating: "3.9", latitude: "22.5616018", longitude: "88.35357259999999", cid: "6738590924343401691",
  place_id: PLACE, data_id: "0x3a0277d41aa7e9a6:0x5d84a2be0f2c5ddb", plus_code: "7MJCH9C4+Q5",
  open_hours: '{"Monday":["11 am–11 pm"],"Tuesday":["11 am–11 pm"],"Sunday":["11 am–11 pm"]}',
  about: '[{"id":"accessibility","name":"Accessibility","options":[{"name":"Wheelchair-accessible car park","enabled":true},{"name":"Wheelchair-accessible toilet","enabled":false},{"name":"Wheelchair-accessible entrance","enabled":true}]}]',
  owner: "",
};
const base = (over: Partial<ProfileInput> = {}): ProfileInput => ({ business: { name: "Nizam's Restaurant", city: "Kolkata", phone: "070447 23222", website: "", rating: 3.9, reviews: 11900, category: "Mughlai restaurant", placeId: PLACE }, gbp: gbpFrom(row), social: [], ...over });
const find = (groups: PointGroup[], key: string, id: string) => groups.find((g) => g.key === key)!.points.find((p) => p.id === id)!;

describe("reading the scraper's row", () => {
  it("keeps the place details: pin, ids, hours in week order, attributes that are on, and the address parts", () => {
    const d = detailsFrom(row);
    expect(d).toMatchObject({ city: "Kolkata", state: "West Bengal", pinCode: "700087", country: "IN", lat: 22.5616018, lon: 88.35357259999999, placeId: PLACE, cid: "6738590924343401691", plusCode: "7MJCH9C4+Q5" });
    expect(d.hours.map((h) => h.day)).toEqual(["Monday", "Tuesday", "Sunday"]);
    expect(d.attributes).toEqual([{ group: "Accessibility", enabled: ["Wheelchair-accessible car park", "Wheelchair-accessible entrance"] }]);
  });
  it("splits the categories the engine writes with | and drops an id that is not a Google place id", () => {
    expect(gbpFrom(row).categories).toEqual(["Mughlai restaurant", "Kebab shop"]);
    expect(detailsFrom({ ...row, place_id: "0x3a02:0xbca1" }).placeId).toBe("");
    expect(detailsFrom({ ...row, latitude: "999", cid: "abc" })).toMatchObject({ lat: null, cid: "" });
    expect(detailsFrom({}).hours).toEqual([]);
  });
  it("works out the CID from the data id exactly as the engine does", () => {
    expect(cidFromDataId("0x3a02771caf3327e5:0xbca196db9a62023")).toBe("849519438769561635"); // a real row: data_id and cid
    expect(cidFromDataId("nonsense")).toBe("");
    expect(cidFromDataId(undefined)).toBe("");
  });
});

describe("the profile report", () => {
  const r = buildProfileReport(base());
  it("has the five groups and every point described", () => {
    expect(r.groups.map((g) => g.key)).toEqual(["details", "maps", "directories", "social", "tools"]);
    for (const g of r.groups) for (const p of g.points) { expect(p.label, p.id).toBeTruthy(); expect(p.about.length, p.id).toBeGreaterThan(20); expect(p.value, p.id).toBeTruthy(); }
    expect(new Set(r.groups.flatMap((g) => g.points.map((p) => p.id))).size).toBe(r.groups.flatMap((g) => g.points).length);
  });
  it("points out what is missing and says what to do", () => {
    expect(find(r.groups, "details", "website")).toMatchObject({ status: "missing", value: "Website not provided", fix: expect.stringContaining("Add a simple website") });
    expect(find(r.groups, "details", "rating")).toMatchObject({ value: "3.9", status: "warn", fix: expect.any(String) });
    expect(find(r.groups, "details", "reviews")).toMatchObject({ value: "11,900", status: "good" });
    expect(find(r.groups, "details", "categories")).toMatchObject({ status: "good", lines: ["Mughlai restaurant", "Kebab shop"] });
    expect(find(r.groups, "details", "hours").lines).toEqual(["Monday: 11 am–11 pm", "Tuesday: 11 am–11 pm", "Sunday: 11 am–11 pm"]);
    expect(find(r.groups, "details", "attributes")).toMatchObject({ status: "good", value: "2 set" });
    // a profile whose attributes we did not read is not accused of having none
    expect(find(buildProfileReport(base({ gbp: gbpFrom({ ...row, about: "" }) })).groups, "details", "attributes")).toMatchObject({ status: "info", value: "None found" });
  });
  it("never invents a fact it does not have: claimed, knowledge panel id and services are 'not checked'", () => {
    expect(find(r.groups, "details", "status")).toMatchObject({ status: "info", value: "Not checked" });
    expect(find(r.groups, "details", "kg-id").value).toBe("Not checked");
    expect(find(r.groups, "details", "services")).toMatchObject({ status: "info", value: "Not checked" });
    expect(find(r.groups, "maps", "posts")).toMatchObject({ value: "Needs the Knowledge Panel ID" });
    expect(find(r.groups, "maps", "posts").link).toBeUndefined();
  });
  it("builds the Google Maps links from the real ids", () => {
    expect(find(r.groups, "maps", "review-request").link).toBe(`https://search.google.com/local/writereview?placeid=${PLACE}`);
    expect(find(r.groups, "maps", "review-list").link).toBe(`https://search.google.com/local/reviews?placeid=${PLACE}`);
    expect(find(r.groups, "maps", "maps-place").link).toBe(`https://www.google.com/maps/place/?q=place_id:${PLACE}`);
    expect(find(r.groups, "maps", "maps-cid").link).toBe("https://www.google.com/maps/place/?cid=6738590924343401691");
    expect(find(r.groups, "maps", "same-address").link).toContain(encodeURIComponent("23 & 24, Hogg St"));
    expect(find(r.groups, "maps", "same-site").value).toBe("This business has no website to analyse");
  });
  it("lists the other maps and directories with the name and the pin", () => {
    expect(find(r.groups, "directories", "apple").link).toBe("https://maps.apple.com/?q=Nizam's%20Restaurant&near=22.5616018,88.35357259999999");
    expect(find(r.groups, "directories", "bing").link).toContain("cp=22.5616018~88.35357259999999");
    expect(find(r.groups, "directories", "here").link).toBe("https://wego.here.com/?map=22.5616018,88.35357259999999,17,normal");
    expect(find(r.groups, "directories", "yelp").link).toContain("find_desc=Nizam's%20Restaurant&find_loc=Kolkata");
    expect(find(r.groups, "directories", "fb-places").link).toBe("https://www.facebook.com/search/places/?q=Nizam's%20Restaurant");
  });
  it("covers social media: a missing Facebook or Instagram is a flaw with a search link, the rest are optional, ads link to the Meta Ad Library", () => {
    for (const n of ["facebook", "instagram"]) expect(find(r.groups, "social", `social-${n}`)).toMatchObject({ status: "warn", value: "Not linked from the Google profile or the website", fix: expect.stringContaining("create one") });
    expect(find(r.groups, "social", "social-instagram").link).toContain("site%3Ainstagram.com");
    expect(find(r.groups, "social", "social-linkedin").status).toBe("info");
    expect(find(r.groups, "social", "meta-ads").link).toBe("https://www.facebook.com/ads/library/?active_status=all&ad_type=all&country=IN&q=Nizam's%20Restaurant&search_type=keyword_unordered&media_type=all");
    expect(find(r.groups, "social", "google-ads").value).toBe("Needs a website to look up");
    expect(find(r.groups, "social", "trends").link).toBe("https://trends.google.com/trends/explore?geo=IN&q=Mughlai%20restaurant%2CKebab%20shop");
  });
  it("says there is nothing to check on a business with no website", () => {
    const t = r.groups.find((g) => g.key === "tools")!.points;
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ id: "no-site", status: "missing" });
  });
});

describe("GMB Everywhere: Find more", () => {
  const url = "https://app.gmbeverywhere.com/release7/category-tool/category-finder.html?cat=%5B%22Dentist%22%5D";
  const group = (r: ReturnType<typeof buildProfileReport>) => r.groups.find((g) => g.key === "findmore");
  it("is not there when Find more was not read", () => {
    expect(group(buildProfileReport(base()))).toBeUndefined();
    expect(buildProfileReport(base()).groups.map((g) => g.key)).not.toContain("findmore");
  });
  it("shows what it found, right after the profile details, and lists it as a source", () => {
    const r = buildProfileReport(base({ findMore: { status: "ok", url, categories: ["Dentist"], lines: ["Related categories", "Dental clinic", "Orthodontist"] } }));
    expect(r.groups.map((g) => g.key).slice(0, 3)).toEqual(["details", "findmore", "maps"]);
    expect(find(r.groups, "findmore", "fm-opened")).toMatchObject({ value: "Dentist", link: url });
    expect(find(r.groups, "findmore", "fm-findings")).toMatchObject({ value: "3 lines", lines: ["Related categories", "Dental clinic", "Orthodontist"] });
    expect(r.sources).toContain("GMB Everywhere (Find more)");
  });
  it("says to sign in when the browser was not signed in, and does not pretend there was nothing", () => {
    const p = find(buildProfileReport(base({ findMore: { status: "login", url, categories: ["Dentist"], lines: [] } })).groups, "findmore", "fm-login");
    expect(p.value).toBe("Sign in to GMB Everywhere to see them");
    expect(p.about).toContain("Connect GMB Everywhere");
    expect(p.status).toBe("info");
    expect(find(buildProfileReport(base({ findMore: { status: "unavailable", url, categories: [], lines: [] } })).groups, "findmore", "fm-none").value).toBe("Could not be read this time");
  });
});

describe("with more known", () => {
  it("shows a found Facebook page with its numbers and a website's quick checks", () => {
    const r = buildProfileReport(base({ business: { name: "Nizam's Restaurant", city: "Kolkata", website: "https://www.nizams.example/menu", phone: "1" }, social: [{ network: "facebook", url: "https://facebook.com/nizams", foundOn: ["google", "website"], followers: 12500, posts: 40 }] }));
    expect(find(r.groups, "social", "social-facebook")).toMatchObject({ status: "good", value: "Found · 12,500 followers · 40 posts", link: "https://facebook.com/nizams" });
    expect(find(r.groups, "details", "website").status).toBe("good");
    const t = (id: string) => find(r.groups, "tools", id).link;
    expect(t("pagespeed")).toBe("https://pagespeed.web.dev/analysis?url=https%3A%2F%2Fwww.nizams.example%2Fmenu");
    expect(t("robots")).toBe("https://www.nizams.example/robots.txt");
    expect(t("indexed")).toBe("https://www.google.com/search?q=site:nizams.example");
    expect(t("indexed-week")).toContain("tbs=qdr:w");
    expect(find(r.groups, "social", "google-ads").link).toBe("https://adstransparency.google.com/?region=anywhere&domain=nizams.example");
  });
  it("uses what GMB Everywhere states: claimed and verified, the knowledge panel id, services", () => {
    const r = buildProfileReport(base({ gmbe: { claimed: true, verified: true, kgId: "/g/1tf0p0nl", services: ["Dine-in", "Takeaway"], profileId: "5998485156821760923" } }));
    expect(r.sources).toEqual(["Google Maps data", "GMB Everywhere"]);
    expect(find(r.groups, "details", "status")).toMatchObject({ status: "good", value: "Claimed and verified" });
    expect(find(r.groups, "details", "kg-id").value).toBe("/g/1tf0p0nl");
    expect(find(r.groups, "details", "profile-id").value).toBe("5998485156821760923");
    expect(find(r.groups, "details", "services")).toMatchObject({ status: "good", lines: ["Dine-in", "Takeaway"] });
    expect(find(r.groups, "maps", "posts").link).toBe("https://www.google.com/search?kgmid=/g/1tf0p0nl&uact=5#lpstate=pid:-1");
    expect(find(r.groups, "maps", "qa").link).toBe("https://www.google.com/search?kgmid=/g/1tf0p0nl&uact=5#lpqa=d,2");
    const unclaimed = buildProfileReport(base({ gmbe: { claimed: false, services: [] } }));
    expect(find(unclaimed.groups, "details", "status")).toMatchObject({ status: "missing", value: "Not claimed" });
    expect(find(unclaimed.groups, "details", "services")).toMatchObject({ status: "missing", value: "Services not found" });
  });
  it("still builds a useful report when almost nothing is known", () => {
    const r = buildProfileReport({ business: { name: "A Shop" } });
    expect(r.groups).toHaveLength(5);
    expect(find(r.groups, "maps", "review-request").value).toBe("Needs the Google Place ID");
    expect(find(r.groups, "directories", "apple").link).toBe("https://maps.apple.com/?q=A%20Shop");
    expect(find(r.groups, "details", "hours").status).toBe("info");
  });
});
