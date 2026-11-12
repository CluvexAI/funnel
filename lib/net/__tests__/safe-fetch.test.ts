import { describe, expect, it } from "vitest";
import { isPrivateAddress, normalizePublicUrl, safeFetchText, UnsafeUrlError } from "../safe-fetch";

describe("isPrivateAddress", () => {
  it("blocks loopback, private, link-local, metadata and mapped addresses", () => {
    for (const ip of ["127.0.0.1", "10.0.0.5", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "::1", "::", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:10.1.2.3"]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
  });
  it("allows ordinary public addresses", () => {
    for (const ip of ["8.8.8.8", "1.1.1.1", "172.15.0.1", "172.32.0.1", "142.250.80.46", "2606:4700:4700::1111"]) expect(isPrivateAddress(ip), ip).toBe(false);
  });
});

describe("normalizePublicUrl", () => {
  it("adds https and accepts normal sites", () => {
    expect(normalizePublicUrl("example.com").toString()).toBe("https://example.com/");
    expect(normalizePublicUrl("http://shop.example.in/path?x=1").hostname).toBe("shop.example.in");
  });
  it("rejects schemes, credentials, odd ports and internal names", () => {
    for (const bad of ["file:///etc/passwd", "ftp://example.com", "javascript:alert(1)", "https://user:pw@example.com", "http://example.com:8080", "http://localhost", "http://intranet", "http://foo.local", "http://a.internal", "", "   "]) {
      expect(() => normalizePublicUrl(bad), bad).toThrow(UnsafeUrlError);
    }
  });
});

describe("safeFetchText", () => {
  it("refuses literal private IPs without making a request", async () => {
    await expect(safeFetchText("http://169.254.169.254/latest/meta-data")).rejects.toThrow(UnsafeUrlError);
    await expect(safeFetchText("http://127.0.0.1")).rejects.toThrow(UnsafeUrlError);
    await expect(safeFetchText("http://[::1]/")).rejects.toThrow(UnsafeUrlError);
  });
});
