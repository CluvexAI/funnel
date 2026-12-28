// Google dialog URL tests — the popup always opens Google's own sign-in on
// accounts.google.com with prompt=select_account (the "Choose an account" screen)
// and access_type=offline (refresh token). Never a rendered Google screen.

import { afterEach, describe, expect, it, vi } from "vitest";
import { buildAuthUrl } from "../oauth";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("buildAuthUrl", () => {
  it("opens Google's own sign-in with the spec parameters", () => {
    vi.stubEnv("GOOGLE_REDIRECT_URI", "https://mydomain.com/api/auth/google/callback");
    const url = new URL(buildAuthUrl("st-1"));
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("state")).toBe("st-1");
    expect(url.searchParams.get("redirect_uri")).toBe("https://mydomain.com/api/auth/google/callback");
  });

  it("always shows the account chooser and requests offline access", () => {
    const url = new URL(buildAuthUrl("st-1"));
    expect(url.searchParams.get("prompt")).toBe("select_account");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("include_granted_scopes")).toBe("true");
  });

  it("requests the identity scopes and every product scope on the consent screen", () => {
    const url = new URL(buildAuthUrl("st"));
    expect(url.searchParams.get("scope")).toBe(
      "openid email profile https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/contacts.readonly https://www.googleapis.com/auth/analytics.readonly https://www.googleapis.com/auth/analytics https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/adwords https://www.googleapis.com/auth/businesscommunications https://www.googleapis.com/auth/business.manage https://www.googleapis.com/auth/webmasters.readonly",
    );
  });

  it("never leaks the client secret", () => {
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "super-secret");
    expect(buildAuthUrl("st")).not.toContain("super-secret");
    expect(buildAuthUrl("st")).not.toContain("client_secret");
  });

  it("uses GOOGLE_REDIRECT_URI exactly as configured", () => {
    vi.stubEnv("GOOGLE_REDIRECT_URI", "http://localhost:3000/api/auth/google/callback");
    const url = new URL(buildAuthUrl("st"));
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:3000/api/auth/google/callback");
  });
});
