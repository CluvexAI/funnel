import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { clearDemoVideo, getDemoVideo, isUploadUrl, setDemoVideo } from "../store";

beforeEach(() => { process.env.PLATFORM_DEMO_STORE_PATH = path.join(mkdtempSync(path.join(os.tmpdir(), "demo-")), "demo.json"); });

describe("Platform Demo video", () => {
  it("is empty until the admin uploads one", () => expect(getDemoVideo()).toBeNull());

  it("keeps an uploaded video and shows it to the dashboards", () => {
    const v = setDemoVideo({ url: "/api/uploads/abc123.mp4", name: "tour.mp4", sizeBytes: 5_000_000 }, "admin@x.com", 1000);
    expect(v).toMatchObject({ url: "/api/uploads/abc123.mp4", name: "tour.mp4", sizeBytes: 5_000_000, updatedAt: 1000, updatedBy: "admin@x.com" });
    expect(getDemoVideo()?.url).toBe("/api/uploads/abc123.mp4");
  });

  it("replaces the previous video and can be removed", () => {
    setDemoVideo({ url: "/api/uploads/one.mp4" }, "a");
    setDemoVideo({ url: "/api/uploads/two.webm" }, "a");
    expect(getDemoVideo()?.url).toBe("/api/uploads/two.webm");
    clearDemoVideo();
    expect(getDemoVideo()).toBeNull();
  });

  it("only accepts a video this app stored, never an outside link or another kind of file", () => {
    for (const bad of ["https://evil.example/x.mp4", "//evil.example/x.mp4", "/api/uploads/../secret.mp4", "/api/uploads/a.pdf", "/api/uploads/a.html", "", null, 5]) {
      expect(isUploadUrl(bad), String(bad)).toBe(false);
      expect(setDemoVideo({ url: bad }, "a")).toBeNull();
    }
    expect(getDemoVideo()).toBeNull();
  });
});
