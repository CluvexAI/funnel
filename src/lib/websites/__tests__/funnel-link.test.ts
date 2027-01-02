// What a visitor gets from a published funnel's address, and that its buttons and forms follow the flow.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { PageDoc } from "@/components/builder/model";
import { linkNextStep } from "../funnels/campaign";

const page = (tree: unknown[]) => ({ id: "p1", tree, popups: [] }) as unknown as PageDoc;
const node = (type: string, props: object) => ({ id: "n", type, props, styles: {} });
const linked = (type: string, props: object, next?: string) => (linkNextStep(page([node(type, props)]), "f", next).tree[0] as unknown as { props: Record<string, unknown> }).props;

describe("following the flow", () => {
  it("sends buttons that point nowhere to the next step, and leaves real links alone", () => {
    for (const dead of [{ linkType: "url", url: "#" }, { linkType: "page", pageId: "", url: "/" }, { linkType: "next" }])
      expect(linked("button", dead, "p2")).toMatchObject({ linkType: "page", pageId: "p2" });
    for (const real of [{ linkType: "url", url: "#pricing" }, { linkType: "url", url: "https://x.in" }, { linkType: "page", pageId: "p9" }, { linkType: "phone", url: "" }])
      expect(linked("button", real, "p2")).toEqual(real);
    expect(linked("button", { linkType: "url", url: "#" })).toEqual({ linkType: "url", url: "#" }); // the last step
  });

  it("moves a form on to the next step unless the owner chose otherwise", () => {
    expect(linked("form", {}, "p2")).toMatchObject({ afterSubmit: "page", pageId: "p2", funnelId: "f" });
    expect(linked("form", { afterSubmit: "redirect" }, "p2")).toMatchObject({ afterSubmit: "redirect" });
    expect(linked("form", { afterSubmit: "message" })).toMatchObject({ afterSubmit: "message" });
  });

  it("sends the website's empty home page to the funnel's link, once published", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fnl-link-"));
    for (const k of ["AUTH_STORE_PATH", "ADMIN_ACCESS_PATH", "SLUG_REGISTRY_PATH", "WEBSITES_STORE_PATH", "WEBSITE_FUNNELS_STORE_PATH"]) vi.stubEnv(k, join(dir, `${k}.json`));
    vi.resetModules();
    const funnels = await import("../funnels/store");
    const { funnelLinkFor } = await import("../funnels/serve");
    const { addPageNode, emptyGraph } = await import("../funnels/graph");
    const home = { id: "home", tree: [], popups: [] } as unknown as PageDoc;
    const step = { ...page([node("heading", {})]), id: "step" };
    const f = funnels.createFunnel("Launch", "site_1");
    expect(funnelLinkFor("site_1", home, [home, step])).toBeNull();
    funnels.saveCampaign(f.id, { slug: "launch-link", redirect: "", variants: {} });
    funnels.setPublished(f.id, { graph: addPageNode(emptyGraph(), { id: "page_a", pageId: "step", stepType: "landing" }), at: 1 });
    expect(funnelLinkFor("site_1", home, [home, step])).toBe("/go/launch-link");
    expect(funnelLinkFor("site_1", step, [home, step])).toBeNull(); // a home page with content is shown
    vi.unstubAllEnvs();
  });
});
