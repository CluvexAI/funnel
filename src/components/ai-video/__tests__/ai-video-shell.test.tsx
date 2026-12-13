// Tool Library > AI Video Creation: the studio built into Cluvex.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AiVideoShell, type ShellPreview } from "../ai-video-shell";
import { QuickStudio } from "../quick-studio";

const html = (p: ShellPreview) => renderToStaticMarkup(<AiVideoShell preview={p} />);

describe("the studio is up", () => {
  it("shows it in a frame on Cluvex's own address, never the studio's own origin", () => {
    const h = html({ state: "up" });
    expect(h).toContain("<iframe");
    expect(h).toContain('src="/ai-video/studio/en"');
    expect(h).not.toContain("127.0.0.1");
    expect(h).not.toContain("3010");
    expect(h).not.toContain("npm run");
    expect(h).toContain("Full screen");
  });
  it("gives the Providers link to an admin only", () => {
    expect(html({ state: "up", admin: true })).toContain('href="/ai-video/studio/en/settings"');
    expect(html({ state: "up", admin: false })).not.toContain("/en/settings");
    expect(html({ state: "up", admin: false })).not.toContain("Providers");
  });
});

describe("while it starts", () => {
  it("says so, with no frame and no command to run", () => {
    for (const state of ["checking", "starting"] as const) {
      const h = html({ state });
      expect(h).toContain("Starting AI Video Studio");
      expect(h).not.toContain("<iframe");
      expect(h).not.toContain("npm run");
    }
  });
});

describe("Quick Studio (Kie AI) while the Pro studio is not ready", () => {
  it("is offered while the Pro studio starts, next to the status", () => {
    const h = html({ state: "starting" });
    expect(h).toContain("Starting AI Video Studio");
    expect(h).toContain("Loading Quick Studio");
    expect(h).not.toContain("<iframe");
  });
  it("is offered when the Pro studio failed, and still shows an admin why", () => {
    const h = html({ state: "failed", admin: true, reason: "The studio stopped while starting.", log: "" });
    expect(h).toContain("The studio stopped while starting.");
    expect(h).toContain("Loading Quick Studio");
  });
  it("is not shown on the first look, before we know the state", () => {
    expect(html({ state: "checking" })).not.toContain("Quick Studio");
  });
  it("is a tab next to the Pro studio once that is up, and Pro is the one shown", () => {
    const h = html({ state: "up" });
    expect(h).toContain("Quick Studio");
    expect(h).toContain("Pro Studio");
    expect(h).toContain("<iframe");
  });
  it("offers Long video as a third choice when the server allows it", () => {
    const config = { configured: true, admin: false, maxPrompt: 2000, credits: 100, prices: { image: 2, video: 10 }, imageModels: [], videoModels: [], defaults: { image: "", video: "" }, jobs: [], long: { maxSeconds: 600, minSeconds: 10, clipPrice: 10, concurrency: 3, projects: [] } };
    const h = html({ state: "starting", quick: { config } });
    expect(h).toContain("AI Image");
    expect(h).toContain("AI Video clip");
    expect(h).toContain("Long video");
    expect(html({ state: "starting", quick: { config: { ...config, long: undefined } } })).not.toContain("Long video");
  });
  it("tells an admin how to turn it on, and everyone else to ask", () => {
    const base = { configured: false, maxPrompt: 2000, credits: null, prices: { image: 2, video: 10 }, imageModels: [], videoModels: [], defaults: { image: "", video: "" }, jobs: [] };
    expect(html({ state: "starting", quick: { config: { ...base, admin: true } } })).toContain("KIE_API_KEY");
    const other = html({ state: "starting", quick: { config: { ...base, admin: false } } });
    expect(other).not.toContain("KIE_API_KEY");
    expect(other).toContain("Ask your admin");
  });
});

describe("when it could not start", () => {
  it("tells an admin why, with the log and Retry", () => {
    const h = html({ state: "failed", admin: true, reason: "The studio stopped while starting.", log: "Error: EADDRINUSE" });
    expect(h).toContain("could not start");
    expect(h).toContain("The studio stopped while starting.");
    expect(h).toContain("EADDRINUSE");
    expect(h).toContain("Retry");
  });
  it("tells anyone else only that it is not available, with no reason and no log", () => {
    const h = html({ state: "failed", admin: false, reason: "secret detail", log: "Error: secret log" });
    expect(h).toContain("not available right now");
    expect(h).not.toContain("secret");
    expect(h).toContain("Try again");
    expect(h).not.toContain("<iframe");
  });
});

describe("Quick Studio opened on Long video (the studio's \"Longer video\" link)", () => {
  const config = { configured: true, admin: false, maxPrompt: 2000, credits: 100, prices: { image: 2, video: 10 }, imageModels: [], videoModels: [], defaults: { image: "", video: "" }, jobs: [], long: { maxSeconds: 600, minSeconds: 10, clipPrice: 10, concurrency: 3, projects: [] } };
  it("shows the long video form first, not the single clip form", () => {
    const h = renderToStaticMarkup(<QuickStudio preview={{ config }} startOn="long" />);
    expect(h).toContain("Plan the scenes");
    expect(h).not.toContain("Make video");
  });
  it("opens on AI Image otherwise", () => {
    const h = renderToStaticMarkup(<QuickStudio preview={{ config }} />);
    expect(h).toContain("Make image");
    expect(h).not.toContain("Plan the scenes");
  });
});

describe("Quick Studio: Image to video", () => {
  const config = { configured: true, admin: false, maxPrompt: 2000, credits: 100, prices: { image: 2, video: 10 }, imageModels: [], videoModels: [], defaults: { image: "", video: "" }, jobs: [],
    long: { maxSeconds: 600, minSeconds: 10, clipPrice: 10, concurrency: 3, projects: [] },
    images: { models: [{ id: "bytedance/v1-pro-fast-image-to-video", label: "Seedance 1 Pro Fast", provider: "ByteDance", durations: [5, 10], resolutions: ["720p"] }], defaultModel: "bytedance/v1-pro-fast-image-to-video", maxImages: 20, maxBytes: 10485760, clipPrice: 10 } };
  it("is a fourth choice only when the server offers it", () => {
    expect(renderToStaticMarkup(<QuickStudio preview={{ config }} />)).toContain("Image to video");
    expect(renderToStaticMarkup(<QuickStudio preview={{ config: { ...config, images: undefined } }} />)).not.toContain("Image to video");
  });
});
