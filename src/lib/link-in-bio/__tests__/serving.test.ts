import { describe, expect, it } from "vitest";
import { decideCustomHost } from "../serving";
import type { HostEntry } from "../hosts";

const live: HostEntry = { ws: "rs-1", pageId: "bio_1", slug: "asha", published: true, status: "verified", ssl: "active" };
const NOW = 1_000_000_000;
const DAY = 86_400_000;

describe("what a custom domain may serve", () => {
  it("shows its own page at the root", () => expect(decideCustomHost("/", live, null, NOW)).toEqual({ kind: "rewrite", path: "/bio/asha" }));

  it("sends its own /bio/<slug> to the root, and refuses another page's address", () => {
    expect(decideCustomHost("/bio/asha", live, null, NOW)).toEqual({ kind: "redirect", path: "/" });
    expect(decideCustomHost("/bio/someone-else", live, null, NOW)).toEqual({ kind: "notfound" });
    expect(decideCustomHost("/bio", live, null, NOW)).toEqual({ kind: "notfound" });
    expect(decideCustomHost("/bio/asha/extra", live, null, NOW)).toEqual({ kind: "notfound" });
  });

  it("allows only this page's beacon and redirects, uploads and static files", () => {
    expect(decideCustomHost("/api/bio/asha/view", live, null, NOW)).toEqual({ kind: "pass" });
    expect(decideCustomHost("/api/bio/asha/go/blk_1", live, null, NOW)).toEqual({ kind: "pass" });
    expect(decideCustomHost("/api/uploads/tour.mp4", live, null, NOW)).toEqual({ kind: "pass" });
    expect(decideCustomHost("/_next/static/chunk.js", live, null, NOW)).toEqual({ kind: "pass" });
    for (const bad of ["/api/bio/other/view", "/api/crm", "/api/link-in-bio", "/api/control/domains", "/api/uploads", "/api/auth/session", "/settings", "/login", "/control", "/admin/login"]) {
      expect(decideCustomHost(bad, live, null, NOW), bad).toEqual({ kind: "notfound" });
    }
  });

  it("a blocked reseller's page is unavailable (503); a paused one is not blocked", () => {
    expect(decideCustomHost("/", live, "blocked", NOW)).toEqual({ kind: "unavailable" });
    expect(decideCustomHost("/", live, "paused", NOW)).toEqual({ kind: "rewrite", path: "/bio/asha" });
  });

  it("is not served while HTTPS is pending or failed, the domain is paused, the page is a draft, or DNS lapsed past the grace period", () => {
    const cases: HostEntry[] = [
      { ...live, ssl: "issuing" }, { ...live, ssl: "failed" }, { ...live, suspended: true }, { ...live, published: false },
      { ...live, status: "lapsed", lapsedAt: NOW - 8 * DAY },
    ];
    for (const e of cases) expect(decideCustomHost("/", e, null, NOW), JSON.stringify(e)).toEqual({ kind: "notfound" });
  });

  it("is still served inside the 7-day grace after DNS lapsed, and for older records with no ssl field", () => {
    expect(decideCustomHost("/", { ...live, status: "lapsed", lapsedAt: NOW - DAY }, null, NOW).kind).toBe("rewrite");
    expect(decideCustomHost("/", { ...live, ssl: undefined }, null, NOW).kind).toBe("rewrite");
  });
});
