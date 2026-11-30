// API version tests — every Google Ads URL is built from adsApiBase()
// (GOOGLE_ADS_API_VERSION, default v26) so Google Ads deprecations are a
// one-line fix. Sunset versions are disabled at the endpoint and answer 404.

import { afterEach, describe, expect, it, vi } from "vitest";
import { adsApiBase } from "../oauth";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("adsApiBase", () => {
  it("defaults to v26", () => {
    vi.stubEnv("GOOGLE_ADS_API_VERSION", "");
    expect(adsApiBase()).toBe("https://googleads.googleapis.com/v26");
  });

  it("honours the GOOGLE_ADS_API_VERSION override", () => {
    vi.stubEnv("GOOGLE_ADS_API_VERSION", "v25");
    expect(adsApiBase()).toBe("https://googleads.googleapis.com/v25");
  });
});
