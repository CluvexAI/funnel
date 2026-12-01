// @vitest-environment jsdom
// Settings → Billing: the four things a reseller pays the platform. Fetch is stubbed; no network.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
afterEach(() => { if (root) act(() => root?.unmount()); root = null; document.body.innerHTML = ""; vi.unstubAllGlobals(); vi.resetModules(); });

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const credits = (n: number) => ({ ok: true, credits: n, canBuy: true, online: true, packs: [1000], min: 100, max: 100000, rupeesPerCredit: 1, payee: { upiId: "", name: "", bank: "" }, requests: [] });
const portal = (over: Record<string, unknown> = {}) => ({ id: "p1", businessName: "Iron Gym", storeOnly: false, displayState: "due", billing: { state: "due", creditsAmount: 1500, termStart: 1, termEnd: Date.UTC(2026, 11, 20), graceEndsAt: null, autoRenew: false, daysLeft: -3 }, ...over });

async function show(user: Record<string, unknown> | null, opts: { balance?: number; wl?: boolean } = {}) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const u = String(url);
    if (u.startsWith("/api/auth/me")) return json({ ok: true, user });
    if (u.startsWith("/api/credits")) return json(credits(opts.balance ?? 2000));
    if (u.startsWith("/api/client-portals")) return json({ ok: true, portals: [portal(), portal({ id: "p2", businessName: "Only store", storeOnly: true })] });
    if (u.startsWith("/api/white-label/overview")) return json({ ok: true, enabled: opts.wl !== false, overview: { credits: opts.balance ?? 2000, yearCredits: 1500 } });
    if (u.startsWith("/api/white-label/clients")) return json({ ok: true, clients: [{ id: "c1", businessName: "Asha Salon", clientName: "Asha", status: "trial", daysLeft: 12, termEnd: null, trialEndsAt: Date.UTC(2026, 11, 20) }] });
    return json({ ok: true });
  }));
  const { BillingHub } = await import("../billing-hub");
  const el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () => { root!.render(<BillingHub />); await new Promise((r) => setTimeout(r, 30)); });
  return el;
}
const reseller = { id: "u1", kind: "reseller", email: "r@x.in", name: "Ravi", resellerId: "rs-1", accountState: "paid", paidUntil: Date.now() + 6 * 86_400_000, clientOf: null };

describe("Settings → Billing", () => {
  it("shows the four payment cards to a reseller", async () => {
    const el = await show(reseller);
    for (const label of ["Reseller membership", "Client Portals payments", "White Label payments", "Top up credits"]) expect(el.querySelector(`[aria-label="${label}"]`), label).not.toBeNull();
    expect(el.textContent).toContain("Renew membership");
  });

  it("lists a portal that is due with a credits payment and a card / UPI payment, and leaves out store-only portals", async () => {
    const el = await show(reseller);
    const text = el.querySelector('[aria-label="Client Portals payments"]')!.textContent!;
    expect(text).toContain("Iron Gym");
    expect(text).toContain("Payment due");
    expect(text).toContain("Pay 1,500 credits");
    expect(text).toContain("Pay by card / UPI");
    expect(text).not.toContain("Only store");
  });

  it("offers each white-label client's yearly fee, and a top-up when the credits are short", async () => {
    const ok = await show(reseller, { balance: 2000 });
    const wl = ok.querySelector('[aria-label="White Label payments"]')!.textContent!;
    expect(wl).toContain("Asha Salon");
    expect(wl).toContain("Pay 1,500 credits · 1 year");
    expect(wl).not.toContain("not enough for one client year");
    act(() => root?.unmount()); root = null; document.body.innerHTML = "";
    const short = await show(reseller, { balance: 400 });
    const wl2 = short.querySelector('[aria-label="White Label payments"]')!.textContent!;
    expect(wl2).toContain("not enough for one client year");
    expect(wl2).toContain("Top Up");
  });

  it("says White Label is off when the admin hasn't switched it on", async () => {
    const el = await show(reseller, { wl: false });
    expect(el.querySelector('[aria-label="White Label payments"]')!.textContent).toContain("isn't switched on");
  });

  it("gives LinkedIn Outreach, AI Voice Agent and AI Video Creation a top-up each, with Outreach's shortfall", async () => {
    const el = await show(reseller, { balance: 4000 });
    const top = el.querySelector('[aria-label="Top up credits"]')!.textContent!;
    for (const t of ["LinkedIn Outreach", "AI Voice Agent", "AI Video Creation"]) { expect(top).toContain(t); expect(top).toContain(`Top up for ${t}`); }
    expect(top).toContain("6,000"); // 10,000 needed, 4,000 held
    expect(top).toContain("don't spend credits yet".replace("don't", "doesn't"));
  });

  it("shows nothing to an admin or a white-label client", async () => {
    expect((await show({ ...reseller, kind: "admin" })).innerHTML).toBe("");
    act(() => root?.unmount()); root = null; document.body.innerHTML = "";
    expect((await show({ ...reseller, clientOf: "rs-9" })).innerHTML).toBe("");
  });
});
