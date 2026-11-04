// Facebook dialog URL tests — the popup always opens Facebook's normal Login dialog
// ("Continue as …" / Facebook's own login form). Never auth_type=reauthenticate.
// With FB_CONFIG_ID (Facebook Login for Business) the business configuration supplies
// permissions, so config_id replaces the scope parameter.

import { afterEach, describe, expect, it, vi } from "vitest";
import { buildDialogUrl } from "../graph";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("buildDialogUrl", () => {
  it("opens the standard Login dialog with the spec parameters", () => {
    vi.stubEnv("FB_CONFIG_ID", "");
    const url = new URL(buildDialogUrl("st-1"));
    expect(url.toString()).toContain("facebook.com/v26.0/dialog/oauth");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("display")).toBe("popup");
    expect(url.searchParams.get("state")).toBe("st-1");
    expect(url.searchParams.get("redirect_uri")).toContain("/api/auth/facebook/callback");
  });

  it("never adds auth_type or auth_nonce", () => {
    const url = buildDialogUrl("st-1");
    expect(url).not.toContain("auth_type");
    expect(url).not.toContain("auth_nonce");
    expect(url).not.toContain("reauthenticate");
  });

  it("requests the full spec scope list when no business configuration is set", () => {
    vi.stubEnv("FB_CONFIG_ID", "");
    const url = new URL(buildDialogUrl("st"));
    expect(url.searchParams.get("scope")).toBe(
      "public_profile,email,ads_management,ads_read,business_management,pages_show_list",
    );
    expect(url.searchParams.has("config_id")).toBe(false);
  });

  it("sends config_id instead of scope for Facebook Login for Business", () => {
    vi.stubEnv("FB_CONFIG_ID", "1574537881177855");
    const url = new URL(buildDialogUrl("st"));
    expect(url.searchParams.get("config_id")).toBe("1574537881177855");
    expect(url.searchParams.has("scope")).toBe(false);
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("state")).toBe("st");
  });

  it("uses FB_API_VERSION for the dialog version", () => {
    vi.stubEnv("FB_API_VERSION", "v99.0");
    expect(buildDialogUrl("st")).toContain("facebook.com/v99.0/dialog/oauth");
  });
});
