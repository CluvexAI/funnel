import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { offerInput } from "./fixture";

vi.mock("@/lib/ai-audit/store", async () => {
  const { fakeAudit } = await import("./fixture");
  return { getAudit: (id: string) => (id === "aud_1" ? fakeAudit() : undefined), getAuditBySlug: () => undefined, listAudits: () => [], markSent: () => undefined };
});

async function load() {
  vi.resetModules();
  const dir = mkdtempSync(join(tmpdir(), "vsl-auto-"));
  process.env.VSL_OFFERS_STORE_PATH = join(dir, "offers.json");
  process.env.VSL_PROJECTS_STORE_PATH = join(dir, "projects.json");
  process.env.VSL_SETTINGS_STORE_PATH = join(dir, "settings.json");
  process.env.AGENT_CONFIG_STORE_PATH = join(dir, "agent-config.json");
  process.env.AGENT_RUNS_STORE_PATH = join(dir, "agent-runs.json");
  process.env.ADMIN_AUDIT_PATH = join(dir, "audit.json");
  return { auto: await import("../auto"), offers: await import("../offers"), store: await import("../store") };
}
const none = async () => null;

describe("writing the script when an audit finishes", () => {
  it("does nothing while the setting is off", async () => {
    const m = await load();
    m.offers.saveOffer(offerInput());
    expect(m.auto.getSettings()).toEqual({ autoScript: false });
    expect(await m.auto.onAuditReady("aud_1", none)).toBeNull();
    expect(m.store.listProjects()).toEqual([]);
  });

  it("writes the script once when it is on and there is a service to offer", async () => {
    const m = await load();
    m.offers.saveOffer(offerInput());
    expect(m.auto.saveSettings({ autoScript: true })).toEqual({ autoScript: true });
    const id = await m.auto.onAuditReady("aud_1", none);
    expect(id).toMatch(/^vsl_/);
    expect(m.store.getProject(id!)).toMatchObject({ status: "scripted", auditId: "aud_1" });
    expect(await m.auto.onAuditReady("aud_1", none)).toBeNull(); // not a second time for the same audit
    expect(m.store.listProjects()).toHaveLength(1);
  });

  it("does nothing without a service, for an unknown audit, or when the setting is anything but true", async () => {
    const m = await load();
    m.auto.saveSettings({ autoScript: true });
    expect(await m.auto.onAuditReady("aud_1", none)).toBeNull(); // no service yet
    m.offers.saveOffer(offerInput());
    expect(await m.auto.onAuditReady("aud_unknown", none)).toBeNull();
    expect(m.auto.saveSettings({ autoScript: "yes" })).toEqual({ autoScript: false });
    expect(m.store.listProjects()).toEqual([]);
  });
});
