// Opt-in: runs a real demo through the OpenMausBot demo browser. DEMO_OMB_LIVE_TEST=1 plus OPENMAUSBOT_DEMO_KEY, with the OpenMausBot server running.
import { describe, expect, it } from "vitest";
import { createOpenMausBotRunner, ombStatus } from "../demo-runner-omb";

const live = process.env.DEMO_OMB_LIVE_TEST === "1" ? describe : describe.skip;

live("OpenMausBot demo browser (real)", () => {
  it("opens a public page, clicks, shows pictures and closes", async () => {
    expect((await ombStatus()).reachable).toBe(true);
    const r = createOpenMausBotRunner();
    const id = `live-${Date.now()}`;
    try {
      expect(await r.open(id, "https://example.com/")).toEqual({ ok: true });
      expect(r.latest(id)?.bytes.length ?? 0).toBeGreaterThan(1000);
      expect((await r.inspect(id))?.url).toContain("example.com");
      expect((await r.step(id, { id: "1", action: "click", target: "Learn more" })).ok).toBe(true);
      expect((await r.step(id, { id: "2", action: "click", target: "No such button anywhere" })).ok).toBe(false);
      expect((await r.step(id, { id: "3", action: "goto", value: "https://localhost/" })).ok).toBe(false);
    } finally { await r.close(id); }
    expect(r.has(id)).toBe(false);
  }, 240_000);
});
