// Start route tests — configured: redirect to Google's own sign-in (account chooser)
// with the spec parameters. Unconfigured: honest notice, never a fake Google page.

import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "../../../app/api/auth/google/start/route";

const start = () => GET(new NextRequest("http://localhost:3000/api/auth/google/start"));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("/api/auth/google/start", () => {
  it("redirects to Google's sign-in with the spec parameters when configured", async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "client-123");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret-xyz");
    vi.stubEnv("GOOGLE_REDIRECT_URI", "https://mydomain.com/api/auth/google/callback");

    const res = await start();
    expect([302, 307]).toContain(res.status); // NextResponse.redirect default is 307
    const url = new URL(res.headers.get("location") ?? "");
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("client_id")).toBe("client-123");
    expect(url.searchParams.get("redirect_uri")).toBe("https://mydomain.com/api/auth/google/callback");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("prompt")).toBe("select_account");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("state")).toBeTruthy();
    expect(url.searchParams.get("scope")).toBe(
      "openid email profile https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/contacts.readonly https://www.googleapis.com/auth/analytics.readonly https://www.googleapis.com/auth/analytics https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/adwords https://www.googleapis.com/auth/businesscommunications https://www.googleapis.com/auth/business.manage https://www.googleapis.com/auth/webmasters.readonly",
    );
    expect(url.toString()).not.toContain("secret-xyz");
    // The CSRF state travels in an httpOnly signed session cookie.
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("cluvex_google_session=");
    expect(setCookie.toLowerCase()).toContain("httponly");
  });

  it("serves an honest configuration notice (never a mock) when unconfigured", async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "");

    const res = await start();
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("not_configured");
    expect(html).not.toContain("accounts.google.com/o/oauth2");
  });
});
