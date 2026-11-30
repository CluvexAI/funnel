// API version tests — every Graph/Marketing URL is built from graphBase()
// (FB_API_VERSION, default v26.0) so Meta deprecations are a one-line fix
// (error #2635: "You are calling a deprecated version of the Ads API").

import { afterEach, describe, expect, it, vi } from "vitest";
import { graphBase } from "../graph";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("graphBase", () => {
  it("defaults to v26.0", () => {
    vi.stubEnv("FB_API_VERSION", "");
    expect(graphBase()).toBe("https://graph.facebook.com/v26.0");
  });

  it("honours the FB_API_VERSION override", () => {
    vi.stubEnv("FB_API_VERSION", "v99.0");
    expect(graphBase()).toBe("https://graph.facebook.com/v99.0");
  });
});
