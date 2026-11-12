// Shared helpers for the parity e2e suite (see client-portals-parity.spec.ts).
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const REFERENCE_FILE = path.join(process.cwd(), ".data", "e2e", "reference-signature.json");
export function saveReferenceSignature(sig: Record<string, string[]>): void {
  mkdirSync(path.dirname(REFERENCE_FILE), { recursive: true });
  writeFileSync(REFERENCE_FILE, JSON.stringify(sig, null, 2), "utf8");
}
export function loadReferenceSignature(): Record<string, string[]> {
  try {
    return JSON.parse(readFileSync(REFERENCE_FILE, "utf8")) as Record<string, string[]>;
  } catch {
    throw new Error("The reference signature is missing — the 'reference' project must run first (it is a dependency of desktop).");
  }
}

export const OWNER_TABS = ["Overview", "Store", "Offer", "Customers", "Paid Ads", "Content Studio", "Review", "Invoice"];
export const STUDIO_PANELS = ["Storefront", "Products", "Sell / Inquiry", "Appearance", "Marketing", "Checkout", "Payments", "Insights", "Domain", "AI Tools"];

export const BAD_TEXT = /Application error|This page couldn.t load|Something went wrong|Unhandled Runtime Error/i;
export const PLACEHOLDER_TEXT = /not set up|not configured|setup required/i;

// ─── helpers ────────────────────────────────────────────────────────────────

export async function reset(request: APIRequestContext): Promise<void> {
  const r = await request.post("/api/e2e/reset");
  expect(r.ok(), "e2e reset (only works against the isolated e2e store)").toBe(true);
}

export async function calm(page: Page): Promise<void> {
  await page.addInitScript(() => document.documentElement.setAttribute("data-test-mode", "1"));
  await page.addStyleTag({ content: "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}" }).catch(() => undefined);
}

export async function assertHealthy(page: Page, what: string): Promise<void> {
  const text = await page.locator("body").innerText();
  expect(text, `${what}: error boundary`).not.toMatch(BAD_TEXT);
  expect(text, `${what}: placeholder text`).not.toMatch(PLACEHOLDER_TEXT);
}

export const dynamicMasks = (page: Page) => [page.locator("a[href*='/shop/'], a[href*='/p/'], code, time, [data-dynamic]")];

export async function shot(page: Page, name: string, opts: { full?: boolean } = {}): Promise<void> {
  await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: opts.full ?? false, mask: dynamicMasks(page) });
}

export interface Meta {
  categories: { id: string; label: string; promise: { header: string; footer: string; button: string }; steps: string[] }[];
  billing: { lockTerm: string; lockThreshold: number };
  pricing: { credits: number };
}
export async function meta(request: APIRequestContext): Promise<Meta> {
  return (await (await request.get("/api/client-portals/categories")).json()) as Meta;
}

/** An accordion header: its accessible name is the title plus a chevron glyph, so match on the prefix. */
export function panelButton(page: Page, title: string) {
  const escaped = title.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  return page.getByRole("button", { name: new RegExp("^\\s*" + escaped + "(\\s|$)") }).first();
}

/**
 * The section titles each Studio panel must show (plan F-08…F-16). Many panels use mixed-case
 * headings ("Categories", "Offer popup"), so UPPERCASE labels alone can't describe them — this
 * list is the contract, checked against the reference portal AND every new portal.
 */
export const EXPECTED_TITLES: Record<string, string[]> = {
  Storefront: ["Profile", "Brand Setup", "Hero Messaging"],
  Products: ["Categories"],
  "Sell / Inquiry": ["Store mode", "Inquiry form text", "Form fields"],
  Appearance: ["Colour"],
  Marketing: ["Sliding offer bar", "Offer popup"],
  Checkout: ["Checkout & delivery", "Checkout questions", "Taxes & extra charges", "Payment", "Invoices & payment options", "Location & directions"],
  Payments: ["PAYMENT METHODS", "PAYMENT GATEWAY"],
  Insights: ["GOOGLE REVIEWS", "SEO"],
  Domain: ["Free address (always live)", "YOUR CUSTOM DOMAIN"],
  "AI Tools": ["PUBLIC STOREFRONT"],
};

/** Section titles in the Studio panel text: the UPPERCASE labels plus the contract's mixed-case headings that are present. */
export const sectionTitles = (text: string, panel = ""): string[] => {
  const lines = text.split("\n").map((l) => l.trim());
  const upper = lines.filter((l) => /^[A-Z][A-Z0-9 &/()'.\-]{3,40}$/.test(l));
  const named = (EXPECTED_TITLES[panel] ?? []).filter((t) => lines.includes(t));
  return [...new Set([...upper, ...named])].sort();
};

/**
 * Click an accordion until it is OPEN and return its section titles. A panel that is open
 * by default (Storefront) collapses on the first click and shows no titles, so a second click
 * re-opens it — the chevron glyph is not a reliable open/closed signal in the accessibility text.
 */
export async function openAndRead(page: Page, btn: ReturnType<Page["getByRole"]>, panel = ""): Promise<string[]> {
  let titles: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    await btn.click();
    titles = sectionTitles(await settledText(page), panel);
    if (titles.length > 0) break;
  }
  return titles;
}

/** Heading-like lines inside the Studio panel (UPPERCASE section titles) — used to compare panel anatomy. */
export async function studioSignature(page: Page): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const title of STUDIO_PANELS) {
    const btn = panelButton(page, title);
    if (!(await btn.isVisible().catch(() => false))) continue;
    out[title] = await openAndRead(page, btn, title);
  }
  return out;
}

export async function ownerLogin(page: Page, portalId: string, slug: string): Promise<void> {
  const reveal = await page.context().request.post(`/api/client-portals/${portalId}/code`, { data: { action: "reveal" } });
  const { code } = (await reveal.json()) as { code: string };
  const auth = await page.context().request.post(`/api/p/${slug}/auth`, { data: { code, remember: false } });
  expect(auth.ok(), "owner login with the revealed access code").toBe(true);
}

export async function openStudio(page: Page): Promise<void> {
  await page.locator("aside").getByText("Store", { exact: true }).first().click();
  await page.getByText("Edit Store").first().click();
  await expect(page.getByText("Store Studio").first()).toBeVisible();
}

/** Walk the 8 owner tabs (+ screenshot each); return nothing — assertions inside. */
export async function walkOwnerTabs(page: Page, id: string): Promise<void> {
  for (const tab of OWNER_TABS) {
    await page.locator("aside").getByText(tab, { exact: true }).first().click();
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.waitForTimeout(300);
    await assertHealthy(page, `owner tab ${tab}`);
    await shot(page, `${id}-after-owner-${tab.toLowerCase().replace(/\s+/g, "-")}`);
  }
}

export async function walkStudioPanels(page: Page, id: string): Promise<Record<string, string[]>> {
  await openStudio(page);
  const sig = await studioSignature(page);
  for (const title of STUDIO_PANELS) {
    const btn = panelButton(page, title);
    if (!(await btn.isVisible().catch(() => false))) continue;
    await openAndRead(page, btn, title);
    await assertHealthy(page, `studio panel ${title}`);
    await shot(page, `${id}-after-studio-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`);
  }
  return sig;
}


/** Panel text once it has stopped changing and no "Loading" placeholder is left (panels fetch data on open). */
export async function settledText(page: Page): Promise<string> {
  const read = async () => (await page.locator(".studio-panel").first().innerText().catch(() => "")) || (await page.locator("body").innerText());
  let prev = await read();
  let stable = 0;
  for (let i = 0; i < 40 && stable < 3; i++) {
    await page.waitForTimeout(250);
    const now = await read();
    stable = now === prev && !/\bLoading\b|Loading…/.test(now) ? stable + 1 : 0;
    prev = now;
  }
  return prev;
}

