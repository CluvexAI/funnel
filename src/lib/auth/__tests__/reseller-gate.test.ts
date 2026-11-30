// What a reseller may call under the agency API: browse templates, list/create their own portals; nothing admin-only.
import { describe, expect, it } from "vitest";
import { resellerMayCall } from "../../../proxy";

describe("reseller access to the agency API", () => {
  it("can browse template snapshots (read-only) and list or create portals", () => {
    expect(resellerMayCall("GET", "/api/snapshots", "rs_1")).toBe(true);
    expect(resellerMayCall("GET", "/api/snapshots/snap_abc", "rs_1")).toBe(true);
    expect(resellerMayCall("GET", "/api/client-portals", "rs_1")).toBe(true);
    expect(resellerMayCall("POST", "/api/client-portals", "rs_1")).toBe(true);
    expect(resellerMayCall("GET", "/api/client-portals/categories", "rs_1")).toBe(true);
  });

  it("can run the create wizard: Google lookup, 360° analysis and launch (each route scopes it to the account)", () => {
    expect(resellerMayCall("GET", "/api/client-portals/lookup", "rs_1")).toBe(true);
    expect(resellerMayCall("POST", "/api/client-portals/analyze", "rs_1")).toBe(true);
    expect(resellerMayCall("GET", "/api/client-portals/analyze/job_1", "rs_1")).toBe(true);
    expect(resellerMayCall("POST", "/api/client-portals/launch", "rs_1")).toBe(true);
    expect(resellerMayCall("GET", "/api/client-portals/create-jobs/job_1", "rs_1")).toBe(true);
    // only the right method and depth
    expect(resellerMayCall("GET", "/api/client-portals/launch", "rs_1")).toBe(false);
    expect(resellerMayCall("POST", "/api/client-portals/analyze/job_1", "rs_1")).toBe(false);
    expect(resellerMayCall("POST", "/api/client-portals/lookup", "rs_1")).toBe(false);
    expect(resellerMayCall("POST", "/api/client-portals/launch", null)).toBe(false);
  });

  it("cannot import, export, edit snapshots, use AI magic create or backfill", () => {
    expect(resellerMayCall("POST", "/api/snapshots/import", "rs_1")).toBe(false);
    expect(resellerMayCall("POST", "/api/snapshots/from-portal/p1", "rs_1")).toBe(false);
    expect(resellerMayCall("POST", "/api/snapshots", "rs_1")).toBe(false);
    expect(resellerMayCall("POST", "/api/client-portals/magic", "rs_1")).toBe(false);
    expect(resellerMayCall("POST", "/api/client-portals/parity/backfill", "rs_1")).toBe(false);
  });

  it("cannot reach a portal it does not own, or anything without a reseller record", () => {
    expect(resellerMayCall("GET", "/api/client-portals/not-a-real-portal", "rs_1")).toBe(false);
    expect(resellerMayCall("GET", "/api/client-portals", null)).toBe(false);
  });
});
