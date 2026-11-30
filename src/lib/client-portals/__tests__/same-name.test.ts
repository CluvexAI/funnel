import { describe, expect, it } from "vitest";
import { sameBusinessName } from "../slugs";

describe("sameBusinessName", () => {
  it("ignores case, spacing and invisible characters", () => {
    expect(sameBusinessName("New Look Beauty Parlor", "New Look Beauty Parlor")).toBe(true);
    expect(sameBusinessName("new look  beauty parlor ", "New Look Beauty Parlor")).toBe(true);
    expect(sameBusinessName("New Look Beauty​ Parlor", "New Look Beauty Parlor")).toBe(true);
    expect(sameBusinessName("New Look", "New Look Beauty Parlor")).toBe(false);
    expect(sameBusinessName("", "")).toBe(false);
  });
});
