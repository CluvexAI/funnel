// Leads from published websites: the site is linked to a pipeline from the funnel, and each lead lands in the inbox of the site's owner.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => undefined }));
// Lead routing is what's under test; nothing is sent to an ad platform.
vi.mock("@/lib/tracking/dispatch", async (original) => ({ ...(await original<typeof import("@/lib/tracking/dispatch")>()), dispatchEvent: async () => undefined }));

const dir = mkdtempSync(join(tmpdir(), "site-leads-"));
const STORES = ["AUTH_STORE_PATH", "ADMIN_ACCESS_PATH", "SLUG_REGISTRY_PATH", "WEBSITES_STORE_PATH", "WEBSITES_STORE_PATH_RS_1", "WEBSITE_FUNNELS_STORE_PATH",
  "WEBSITE_FUNNELS_STORE_PATH_RS_1", "CRM_STORE_PATH", "CRM_STORE_PATH_RS_1", "CRM_INBOX_PATH", "CRM_INBOX_PATH_RS_1", "LINK_IN_BIO_HOSTS_PATH", "TRACKING_STORE_PATH", "RECENT_SIGNUPS_PATH"];

beforeAll(() => {
  for (const k of STORES) vi.stubEnv(k, join(dir, `${k}.json`));
  vi.resetModules();
});
afterAll(() => vi.unstubAllEnvs());

const crm = (id: string) => ({ pipelines: [{ id, name: "Sales" }], lanes: [], leads: [] });

describe("website leads", () => {
  it("links a website to a pipeline from its funnel, draft and live, and refuses one that doesn't exist", async () => {
    const sites = await import("../store");
    const funnels = await import("../funnels/store");
    const { saveAndPublish } = await import("../funnels/publish");
    const { writeCrm } = await import("@/lib/crm/store");
    const { blankDoc } = await import("../plan-to-doc");
    writeCrm(crm("pl_agency"), 0, []);
    const site = sites.createSite({ name: "Shop", doc: blankDoc("Shop", "pending"), source: "blank" });
    const funnel = funnels.createFunnel("Launch", site.id);
    sites.publishSite(site.id);

    expect(saveAndPublish(funnel.id, { pipelineId: "pl_gone" })).toMatchObject({ ok: false, status: 400 });
    expect(sites.getSite(site.id)!.doc.pipelineId).toBeNull();

    const rev = sites.getSite(site.id)!.rev;
    expect(saveAndPublish(funnel.id, { pipelineId: "pl_agency" })).toMatchObject({ ok: true });
    expect(sites.getSite(site.id)!.doc.pipelineId).toBe("pl_agency");
    expect(sites.getSite(site.id)!.published!.doc.pipelineId).toBe("pl_agency");
    expect(sites.getSite(site.id)!.rev).toBe(rev + 1); // an editor still open on the old copy can't overwrite the link

    // Saving other settings leaves it alone; "" unlinks.
    saveAndPublish(funnel.id, {});
    expect(sites.getSite(site.id)!.published!.doc.pipelineId).toBe("pl_agency");
    saveAndPublish(funnel.id, { pipelineId: "" });
    expect(sites.getSite(site.id)!.published!.doc.pipelineId).toBeNull();
  });

  it("files a reseller's website lead in the reseller's inbox, with its funnel", async () => {
    const sites = await import("../store");
    const { readInbox, writeCrm } = await import("@/lib/crm/store");
    const { runInWorkspace } = await import("@/lib/workspace-context");
    const workspace = await import("@/lib/workspace");
    vi.spyOn(workspace, "resellerWorkspaces").mockReturnValue(["rs-1"]);
    const { blankDoc } = await import("../plan-to-doc");
    const { POST } = await import("@/app/api/t/lead/route");
    writeCrm(crm("pl_reseller"), 0, [], Date.now(), "rs-1");
    const slug = runInWorkspace("rs-1", () => {
      const s = sites.createSite({ name: "Reseller Cafe", doc: blankDoc("Reseller Cafe", "pending"), source: "blank" });
      sites.publishSite(s.id);
      return s.slug;
    });

    const send = (eventId: string, url: string) => POST(new NextRequest("http://localhost/api/t/lead", {
      method: "POST",
      body: JSON.stringify({ eventId, pipelineId: "pl_reseller", name: "Asha", sourceMeta: { url, funnelId: "fnl_0123456789abcdef" } }),
    }));

    expect((await send("evt_reseller_lead_0001", `http://localhost:3000/site/${slug}/thank-you`)).status).toBe(200);
    expect(readInbox("rs-1")).toHaveLength(1);
    expect(readInbox("rs-1")[0].input.sourceMeta).toMatchObject({ funnelId: "fnl_0123456789abcdef" });
    expect(readInbox(null)).toHaveLength(0);

    // An address that is no website keeps the old rule: the agency's CRM, which doesn't have this pipeline.
    expect((await send("evt_reseller_lead_0002", "http://localhost:3000/site/nobody")).status).toBe(404);
  });
});
