// The payment QR code and note an Online Store owner sets under Store Studio → Payment: only plain, safe values reach the shop.
import { describe, expect, it } from "vitest";
import { cleanPayNote, safeQrUrl } from "@/lib/client-portals/payment-qr";

describe("the payment QR code address", () => {
  it("keeps our own uploads and https pictures", () => {
    expect(safeQrUrl("/api/uploads/1794-qr.png")).toBe("/api/uploads/1794-qr.png");
    expect(safeQrUrl("https://example.com/qr.png")).toBe("https://example.com/qr.png");
    expect(safeQrUrl("  /api/uploads/qr.png  ")).toBe("/api/uploads/qr.png");
  });
  it("drops anything else", () => {
    for (const bad of ["javascript:alert(1)", "http://example.com/qr.png", "data:image/png;base64,AAAA", "/etc/passwd", "/api/uploads/../x", "//evil.com/x.png", "https://x.com/a b", "", undefined, 42]) {
      expect(safeQrUrl(bad), String(bad)).toBe("");
    }
  });
});

describe("the payment note", () => {
  it("is trimmed plain text, at most 200 characters", () => {
    expect(cleanPayNote("  Scan to pay  ")).toBe("Scan to pay");
    expect(cleanPayNote("x".repeat(300))).toHaveLength(200);
    expect(cleanPayNote(undefined)).toBe("");
  });
});
