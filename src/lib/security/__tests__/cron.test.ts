import { describe, expect, it } from "vitest";
import { checkCronAuth } from "../cron";

describe("cron auth", () => {
  it("refuses everything when no secret is configured", () => {
    expect(checkCronAuth("Bearer anything", undefined)).toMatchObject({ ok: false, status: 503 });
    expect(checkCronAuth(null, "")).toMatchObject({ ok: false, status: 503 });
  });
  it("accepts only the exact bearer secret", () => {
    expect(checkCronAuth("Bearer s3cret-value", "s3cret-value")).toEqual({ ok: true });
    expect(checkCronAuth("bearer s3cret-value", "s3cret-value")).toEqual({ ok: true });
    for (const bad of [null, "", "s3cret-value", "Bearer ", "Bearer s3cret-valuf", "Bearer s3cret-value-x", "Basic s3cret-value"]) {
      expect(checkCronAuth(bad, "s3cret-value"), String(bad)).toMatchObject({ ok: false, status: 401 });
    }
  });
});
