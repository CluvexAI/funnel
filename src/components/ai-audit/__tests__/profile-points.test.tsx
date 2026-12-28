// The profile section as it is drawn: every group, the points with their status, links that open safely in a new tab, and the fix shown only where one is needed.

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildProfileReport } from "@/lib/ai-audit/profile-points";
import { ProfilePoints } from "../profile-points";

const report = buildProfileReport({ business: { name: "Nizam's Restaurant", city: "Kolkata", phone: "070447 23222", website: "", rating: 3.9, reviews: 11900, category: "Mughlai restaurant", placeId: "ChIJ6ae-1Ad3AjoR29woPL5IhF0" } });

describe("ProfilePoints", () => {
  it("draws nothing without a report", () => {
    expect(renderToStaticMarkup(<ProfilePoints profile={null} />)).toBe("");
    expect(renderToStaticMarkup(<ProfilePoints profile={undefined} />)).toBe("");
    expect(renderToStaticMarkup(<ProfilePoints profile={{ groups: [], sources: [] }} />)).toBe("");
  });
  it("draws every group with its points, counts and sources", () => {
    const html = renderToStaticMarkup(<ProfilePoints profile={report} />);
    for (const g of report.groups) { expect(html).toContain(g.title); expect(html).toContain(`${g.points.length} points`); }
    expect(html).toContain("Review request link");
    expect(html).toContain("Sources: Google Maps data");
    expect(html).toContain("to fix");
  });
  it("opens links in a new tab without handing over the page, and shows a fix only where one is needed", () => {
    const html = renderToStaticMarkup(<ProfilePoints profile={report} />);
    expect(html).toContain('href="https://search.google.com/local/writereview?placeid=ChIJ6ae-1Ad3AjoR29woPL5IhF0"');
    expect(html.match(/<a /g)!.length).toBe((html.match(/target="_blank" rel="noopener noreferrer"/g) ?? []).length);
    expect(html).toContain("<b>Fix:</b> Add a simple website");
    expect(html).not.toContain("<b>Fix:</b> Add the number customers"); // the phone is fine
  });
  it("escapes text from the outside", () => {
    const evil = buildProfileReport({ business: { name: '<img src=x onerror=alert(1)>', city: "K" } });
    const html = renderToStaticMarkup(<ProfilePoints profile={evil} tone="public" />);
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("pa-card");
  });
});
