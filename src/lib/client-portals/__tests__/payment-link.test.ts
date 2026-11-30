// Store Studio → Payment: checkout payment links. With a gateway the owner gets
// a hosted link; without one a real upi://pay deep link is generated from the
// store's UPI ID; with neither, the shop URL is the last resort.

import { describe, expect, it } from "vitest";
import { buildUpiPayLink, createStorePaymentLink } from "@/lib/client-portals/payment-link";
import type { PortalSettings } from "@/lib/client-portals/types";

function settings(payments: Partial<PortalSettings["payments"]>): PortalSettings {
  return {
    portalId: "prt_1",
    hours: {},
    delivery: { enabled: true, fee: 40, radiusKm: 8, freeAbove: null },
    payments: { cod: true, upi: true, upiId: "", links: true, ...payments },
    notifications: { email: true, whatsapp: true, newOrderAlerts: true },
    branding: { primary: "#EC4899", logoUrl: null, tagline: "" },
    exclusiveOwnerControl: false,
  };
}

describe("buildUpiPayLink", () => {
  it("builds a real upi://pay deep link from the UPI ID and total", () => {
    const link = buildUpiPayLink({
      upiId: "tadka@upi",
      payeeName: "Tadka Family",
      amount: 149,
      note: "Tadka Family order",
    });
    const url = new URL(link);
    expect(url.protocol).toBe("upi:");
    expect(url.searchParams.get("pa")).toBe("tadka@upi");
    expect(url.searchParams.get("pn")).toBe("Tadka Family");
    expect(url.searchParams.get("am")).toBe("149.00");
    expect(url.searchParams.get("cu")).toBe("INR");
    expect(url.searchParams.get("tn")).toBe("Tadka Family order");
  });
});

describe("createStorePaymentLink", () => {
  it("returns a UPI link when the store has a UPI ID and no gateway", async () => {
    const link = await createStorePaymentLink(
      settings({ upiId: "asha@upi" }),
      "Asha's Kitchen",
      { amount: 250, shopUrl: "https://example.test/shop/asha" },
    );
    expect(link.method).toBe("upi");
    expect(link.url.startsWith("upi://pay?")).toBe(true);
    expect(link.url).toContain("pa=asha%40upi");
    expect(link.url).toContain("am=250.00");
  });

  it("falls back to the shop URL when UPI is off and no gateway is configured", async () => {
    const link = await createStorePaymentLink(
      settings({ upi: false, upiId: "" }),
      "Asha's Kitchen",
      { amount: 250, shopUrl: "https://example.test/shop/asha" },
    );
    expect(link).toEqual({ url: "https://example.test/shop/asha", method: "shop" });
  });

  it("falls back to UPI when a gateway is selected but has no keys yet", async () => {
    const link = await createStorePaymentLink(
      settings({ gateway: "razorpay", upiId: "asha@upi" }),
      "Asha's Kitchen",
      { amount: 99, shopUrl: "https://example.test/shop/asha" },
    );
    expect(link.method).toBe("upi");
    expect(link.url).toContain("am=99.00");
  });

  it("never sends a shop fallback as a pay link when nothing is configured", async () => {
    const link = await createStorePaymentLink(null, "Asha's Kitchen", {
      amount: 10,
      shopUrl: "https://example.test/shop/asha",
    });
    expect(link.method).toBe("shop");
  });
});
