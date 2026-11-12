// The REFERENCE portal (Kaltivater Groups): its owner tabs and Studio panels are the shape every
// new portal must match. Runs once, in the "reference" project (a dependency of "desktop"), and
// saves its panel signature for the category tests to compare against.

import { expect, test } from "@playwright/test";
import { EXPECTED_TITLES, OWNER_TABS, STUDIO_PANELS, calm, ownerLogin, reset, saveReferenceSignature, walkOwnerTabs, walkStudioPanels } from "./helpers";

test("reference portal (Kaltivater Groups): owner tabs and Studio panels", async ({ page, request }) => {
  await reset(request);
  await calm(page);
  const created = await request.post("/api/client-portals", {
    data: {
      snapshotId: "snap_tpl_015", firstName: "Anushree", lastName: "Sharma", email: "ref@example.com", businessName: "Kaltivater Groups", niche: "Restaurant & Food",
      phone: "+91 98765 43210", website: "", timezone: "Asia/Kolkata", address: "21 MG Road", city: "Kolkata", state: "WB", country: "India", zip: "700001",
      includeSampleData: true, accountType: "business", slug: "kaltivater-groups", idempotencyKey: "e2e-reference",
    },
  });
  expect(created.ok()).toBe(true);
  const { portal } = (await created.json()) as { portal: { id: string; slug: string } };
  await ownerLogin(page, portal.id, portal.slug);
  await page.goto(`/p/${portal.slug}`);
  await expect(page.locator("aside")).toBeVisible();
  await walkOwnerTabs(page, "reference");
  const signature = await walkStudioPanels(page, "reference");
  expect(Object.keys(signature), "the reference exposes every Studio panel").toEqual(STUDIO_PANELS);
  for (const [panel, lines] of Object.entries(signature)) {
    expect(lines.length, `section titles found in "${panel}"`).toBeGreaterThan(0);
    for (const want of EXPECTED_TITLES[panel] ?? []) expect(lines, `the reference's "${panel}" panel shows "${want}"`).toContain(want);
  }
  expect(OWNER_TABS).toHaveLength(8);
  saveReferenceSignature(signature);
});
