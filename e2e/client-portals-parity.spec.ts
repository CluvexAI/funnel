// Client Portal parity — Before / During / After for EVERY create-flow category
// (plan §6.1). Runs against a production build with isolated data (see
// playwright.config.ts). Two viewports: desktop 1366×768 and mobile 390×844.
//
//  BEFORE  list page (0 portals) + create screen + category picker: copy, wording
//  DURING  the real job stages (polled from the API): labels, visibility, due amount,
//          monotonic percentage, "Continue in background"
//  AFTER   success report, portal card, all 8 owner tabs, every Store Studio panel,
//          the shop on mobile, parity 26/26 (data + live)
//
// Note on DURING percentages: portal creation commits atomically, so the real,
// observable states are ~22 % (analysis done, catalogue running), ~89 % (committed,
// live checks running) and 100 %. Two stages are held open in test mode
// (E2E_STAGE_DELAY_MS) so those states can be screenshotted.

import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { OWNER_TABS, STUDIO_PANELS, assertHealthy, calm, loadReferenceSignature, meta, ownerLogin, reset, shot, walkOwnerTabs, walkStudioPanels } from "./helpers";

interface Case {
  id: string;
  label: string;
  prompt: string;
  /** Business name as the pipeline will derive it. */
  name: string;
}

const CASES: Case[] = [
  { id: "restaurant", label: "Restaurant & Food", prompt: "Iconic restaurant in Mumbai, north indian & chinese", name: "Iconic" },
  { id: "retail", label: "Online Store & Shop", prompt: "Bloom boutique in Jaipur selling sarees & kurtas", name: "Bloom" },
  { id: "salon", label: "Salon & Beauty", prompt: "Glow Beauty Salon in Pune", name: "Glow Beauty Salon" },
  { id: "fitness", label: "Fitness & Gym", prompt: "FitZone gym in Bangalore, owned by Aman", name: "FitZone" },
  { id: "agency", label: "Digital / SaaS Agency", prompt: "Zenith digital marketing agency in Kolkata", name: "Zenith digital marketing" },
  { id: "coaching", label: "Coach & Consultant", prompt: "Priya Sharma life coach in Delhi", name: "Priya Sharma life coach" },
  { id: "clinic", label: "Healthcare & Clinic", prompt: "Rahul Dental Clinic in Pune, phone 98765 43210", name: "Rahul Dental Clinic" },
  { id: "education", label: "Course & Education", prompt: "BrightPath tuition academy in Jaipur", name: "BrightPath tuition" },
  { id: "property", label: "Real Estate & Property", prompt: "Sharma Realty property broker in Noida", name: "Sharma Realty property broker" },
  { id: "pest", label: "Pest Control", prompt: "SafeHome termite and pest control in Lucknow", name: "SafeHome termite and pest control" },
  { id: "home", label: "Home & Local Services", prompt: "QuickFix plumber and electrician services in Chennai", name: "QuickFix plumber and electrician services" },
];

// ─── per-category Before / During / After ───────────────────────────────────

for (const c of CASES) {
  test(`${c.id}: before / during / after`, async ({ page, request }, info: TestInfo) => {
    const desktop = info.project.name === "desktop";
    const m = await meta(request);
    const cat = m.categories.find((x) => x.id === c.id)!;
    expect(cat, `category ${c.id} exists in /api/client-portals/categories`).toBeTruthy();
    await reset(request);
    await calm(page);

    // ═════ BEFORE ═════
    await test.step("BEFORE — list page with 0 portals", async () => {
      await page.goto("/client-portals");
      await page.waitForLoadState("networkidle").catch(() => undefined);
      await assertHealthy(page, "client portals list");
      await shot(page, `${c.id}-before-list`);
    });

    await test.step("BEFORE — create screen, category detection, copy", async () => {
      await page.goto("/e2e/magic");
      await expect(page.getByTestId("mt-before")).toBeVisible();
      await shot(page, `${c.id}-before-modal-empty`);
      await page.getByTestId("mt-prompt").fill(c.prompt);
      await expect(page.locator("[data-selected-category]")).toHaveCount(1); // D-5: exactly one selected state
      await expect(page.locator("[data-selected-category]")).toHaveAttribute("data-selected-category", c.id);
      // D-1 / D-8: header, footer and button copy come from the category's promise.
      await expect(page.getByTestId("mt-header")).toContainText(cat.promise.header);
      await expect(page.getByTestId("mt-footer")).toContainText(cat.promise.footer);
      await expect(page.getByTestId("mt-create")).toHaveText(cat.promise.button);
      // B-4 / D-7: one lock wording, from the API constant.
      const lock = await page.getByTestId("mt-lock").innerText();
      expect(lock).toContain(m.billing.lockTerm);
      expect(lock).not.toMatch(/pauses/i);
      await expect(page.getByTestId("mt-credit")).toContainText(String(m.pricing.credits).replace(/\B(?=(\d{3})+(?!\d))/g, ","));
      await shot(page, `${c.id}-before-modal-category`);
    });

    // ═════ DURING ═════
    const samples: number[] = [];
    let jobId = "";
    await test.step("DURING — real stages, polled from the job API", async () => {
      await page.getByTestId("mt-create").click();
      await expect(page.getByTestId("mt-during")).toBeVisible();
      let shot20 = false;
      let shot60 = false;
      for (let i = 0; i < 400; i++) {
        if (await page.getByTestId("mt-after").isVisible().catch(() => false)) break;
        const txt = await page.getByTestId("mt-progress").textContent({ timeout: 500 }).catch(() => null);
        if (txt !== null) {
          const pct = Number(txt);
          samples.push(pct);
          if (!shot20 && pct >= 15) {
            shot20 = true;
            await assertDuring(page, cat.steps, m.pricing.credits);
            await shot(page, `${c.id}-during-20`);
          } else if (!shot60 && pct >= 60) {
            shot60 = true;
            await assertDuring(page, cat.steps, m.pricing.credits);
            await shot(page, `${c.id}-during-60`);
          }
        }
        await page.waitForTimeout(120);
      }
      expect(shot20, "observed the catalogue stage running (~20 %)").toBe(true);
      expect(shot60, "observed the live-check stage running (~60 %+)").toBe(true);
      // the percentage never decreases
      for (let i = 1; i < samples.length; i++) expect(samples[i]).toBeGreaterThanOrEqual(samples[i - 1]);
    });

    // ═════ AFTER ═════
    let portalId = "";
    let slug = "";
    await test.step("AFTER — success report", async () => {
      const after = page.getByTestId("mt-after");
      await expect(after).toBeVisible({ timeout: 60_000 });
      await expect(after).toHaveAttribute("data-status", "done");
      jobId = (await after.getAttribute("data-job-id")) ?? "";
      await expect(page.getByTestId("mt-parity")).toHaveText("26 / 26 features ready"); // A-2
      await expect(page.getByTestId("mt-shop-link")).toContainText("/shop/");
      await expect(page.getByTestId("mt-owner-link")).toContainText("/p/");
      await expect(page.getByTestId("mt-code-notice")).toContainText("separate message");
      await shot(page, `${c.id}-after-success`, { full: true });
      const job = (await (await request.get(`/api/client-portals/create-jobs/${jobId}`)).json()) as { job: { portalId: string; stages: { id: string; status: string; detail?: string }[] }; portal: { slug: string } };
      portalId = job.job.portalId;
      slug = job.portal.slug;
      expect(job.job.stages.every((s) => s.status === "done")).toBe(true);
      // the catalogue stage says what really happened
      expect(job.job.stages.find((s) => s.id === "catalogue")?.detail).toMatch(/^(ai|template-fallback: .+)$/);
    });

    await test.step("AFTER — parity 26/26: data + live probes (the real routes)", async () => {
      const res = await request.get(`/api/client-portals/${portalId}/parity?live=1`);
      const body = (await res.json()) as { parity: { passed: number; total: number; failures: unknown[] }; live: { ready: boolean; failures: unknown[]; results: { ok: boolean; url: string; status: number }[] }; status: string };
      expect(body.parity.failures).toEqual([]);
      expect(body.parity.passed).toBe(26);
      expect(body.live.failures, JSON.stringify(body.live.results.filter((r) => !r.ok))).toEqual([]);
      expect(body.status).toBe("active");
    });

    await test.step("AFTER — portal card (A-3 … A-5)", async () => {
      await page.goto("/client-portals");
      await page.waitForLoadState("networkidle").catch(() => undefined);
      await assertHealthy(page, "client portals list after create");
      const card = page.locator(`text=${c.name}`).first();
      await expect(card).toBeVisible();
      const body = await page.locator("body").innerText();
      expect(body).toMatch(/Due/);
      expect(body).toMatch(/1,500/);
      await expect(page.locator(`a[href*="/shop/${slug}"]`).first()).toBeVisible();
      await expect(page.locator(`a[href*="/p/${slug}"]`).first()).toBeVisible();
      for (const action of [/Pause/, /Archive/, /Delete/]) await expect(page.getByRole("button", { name: action }).first()).toBeVisible();
      await shot(page, `${c.id}-after-card`, { full: true });
    });

    await test.step("AFTER — the shop", async () => {
      await page.goto(`/shop/${slug}`);
      await page.waitForLoadState("networkidle").catch(() => undefined);
      await assertHealthy(page, "shop");
      await expect(page.getByText("Install App").first()).toBeVisible();
      await shot(page, `${c.id}-after-shop`);
    });

    if (desktop) {
      await test.step("AFTER — owner dashboard: 8 tabs, every Studio panel, same anatomy as the reference", async () => {
        await ownerLogin(page, portalId, slug);
        await page.goto(`/p/${slug}`);
        await expect(page.locator("aside")).toBeVisible();
        await walkOwnerTabs(page, c.id);
        const sig = await walkStudioPanels(page, c.id);
        const reference = loadReferenceSignature();
        expect(Object.keys(sig), "same Studio panels as Kaltivater Groups").toEqual(Object.keys(reference));
        for (const [panel, ref] of Object.entries(reference)) expect(sig[panel], `section titles in "${panel}"`).toEqual(ref);
      });
    }
  });
}

async function assertDuring(page: Page, steps: string[], credits: number): Promise<void> {
  const labels = await page.getByTestId("mt-step-label").allInnerTexts();
  // D-9: stage labels 3–6 are the category's own labels
  expect(labels.slice(3, 7)).toEqual(steps);
  expect(labels[0]).toBe("Analyzing your business");
  expect(labels.at(-1)).toBe("Finalizing & publishing");
  // every step visible without scrolling
  const vh = page.viewportSize()!.height;
  for (const li of await page.locator('[data-testid="mt-steps"] li').all()) {
    const box = await li.boundingBox();
    expect(box && box.y >= 0 && box.y + box.height <= vh, "every step is on screen without scrolling").toBe(true);
  }
  // D-11: the due amount is the fixed pricing value
  await expect(page.getByTestId("mt-due-amount")).toHaveText(String(credits).replace(/\B(?=(\d{3})+(?!\d))/g, ","));
  // D-12
  await expect(page.getByTestId("mt-background")).toBeVisible();
}

// ─── D-4: category can't be told → picker, one selected state ──────────────

test("needs_category: the picker appears, nothing is built, and there is only one selected pill", async ({ page, request }) => {
  await reset(request);
  await calm(page);
  await page.goto("/e2e/magic");
  await page.getByTestId("mt-prompt").fill("Zzz Qqq Holdings");
  await expect(page.locator("[data-selected-category]")).toHaveCount(0);
  await page.getByTestId("mt-create").click();
  await expect(page.getByTestId("mt-picker")).toBeVisible();
  const list = (await (await request.get("/api/client-portals")).json()) as { portals: unknown[] };
  expect(list.portals, "nothing is built or charged before a category is chosen").toHaveLength(0);
  await page.locator('[data-testid="mt-picker"] [data-category="agency"]').click();
  await expect(page.locator("[data-selected-category]")).toHaveCount(1);
  await expect(page.getByTestId("mt-picker")).toHaveCount(0); // the grid collapses to the single pill
  await expect(page.getByTestId("mt-create")).toHaveText("Create Services Page & Magic Link");
});
