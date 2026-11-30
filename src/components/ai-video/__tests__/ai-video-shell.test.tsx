// Tool Library > AI Video Creation: the studio built into Cluvex.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AiVideoShell, type ShellPreview } from "../ai-video-shell";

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
