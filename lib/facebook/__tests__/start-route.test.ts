// Start route tests — configured: redirect to Facebook's own Login dialog with the spec
// parameters and no auth_type. Unconfigured: honest notice, never a fake Facebook page.

import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "../../../app/api/auth/facebook/start/route";

const start = () => GET(new NextRequest("http://localhost:3000/api/auth/facebook/start"));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("/api/auth/facebook/start", () => {
  it("redirects to the Facebook dialog with the spec parameters when configured", async () => {
    vi.stubEnv("FB_APP_ID", "app-123");
    vi.stubEnv("FB_APP_SECRET", "secret-xyz");
    vi.stubEnv("FB_REDIRECT_URI", "https://mydomain.com/api/auth/facebook/callback");
    vi.stubEnv("FB_CONFIG_ID", "");

    const res = await start();
    expect([302, 307]).toContain(res.status); // NextResponse.redirect default is 307
    const url = new URL(res.headers.get("location") ?? "");
    expect(url.origin + url.pathname).toBe("https://www.facebook.com/v26.0/dialog/oauth");
    expect(url.searchParams.get("client_id")).toBe("app-123");
    expect(url.searchParams.get("redirect_uri")).toBe("https://mydomain.com/api/auth/facebook/callback");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("display")).toBe("popup");
    expect(url.searchParams.get("state")).toBeTruthy();
    expect(url.searchParams.get("scope")).toBe(
      "public_profile,email,ads_management,ads_read,business_management,pages_show_list",
    );
    expect(url.toString()).not.toContain("auth_type");
    // The CSRF state travels in an httpOnly signed session cookie.
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("cluvex_fb_session=");
    expect(setCookie.toLowerCase()).toContain("httponly");
  });

  it("passes the business configuration through to the dialog (Facebook Login for Business)", async () => {
    vi.stubEnv("FB_APP_ID", "app-123");
    vi.stubEnv("FB_APP_SECRET", "secret-xyz");
    vi.stubEnv("FB_REDIRECT_URI", "http://localhost:3000/api/auth/facebook/callback");
    vi.stubEnv("FB_CONFIG_ID", "1574537881177855");

    const res = await start();
    const url = new URL(res.headers.get("location") ?? "");
    expect(url.searchParams.get("config_id")).toBe("1574537881177855");
    expect(url.searchParams.has("scope")).toBe(false);
  });

  it("serves an honest configuration notice (never a mock) when unconfigured", async () => {
    vi.stubEnv("FB_APP_ID", "");
    vi.stubEnv("FB_APP_SECRET", "");

    const res = await start();
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("not_configured");
    expect(html).not.toContain("facebook.com/dialog");
  });
});
