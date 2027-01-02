// Website funnels: the graph rules shared by the canvas and the server, and the per-workspace store (revision-checked saves, isolation).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { addPageNode, autoLayout, cleanGraph, connect, connectProblem, emptyGraph, removeNode, type FunnelGraph } from "../funnels/graph";

const two = (): FunnelGraph => addPageNode(addPageNode(emptyGraph(), { id: "a", pageId: "p1", stepType: "landing" }), { id: "b", pageId: "p2", stepType: "thankyou" });

afterAll(() => vi.unstubAllEnvs());

describe("funnel graph", () => {
  it("chains new steps and refuses loops, self links and links back to the campaign", () => {
    const g = two();
    expect(g.edges.map((e) => [e.from, e.to])).toEqual([["campaign", "a"], ["a", "b"]]);
    expect(connectProblem(g, "b", "a")).toMatch(/loop/);
    expect(connectProblem(g, "a", "a")).toMatch(/itself/);
    expect(connectProblem(g, "a", "campaign")).toMatch(/campaign/);
  });

  it("gives a page one next step, and the campaign as many start pages as you like", () => {
    let g = addPageNode(two(), { id: "c", pageId: "p3", stepType: "page" });
    g = connect(g, "a", "c");
    expect(g.edges.filter((e) => e.from === "a").map((e) => e.to)).toEqual(["c"]);
    g = connect(g, "campaign", "b");
    expect(g.edges.filter((e) => e.from === "campaign")).toHaveLength(2);
  });

  it("removes a step with its arrows, but never the campaign", () => {
    expect(removeNode(two(), "a").edges).toEqual([]);
    expect(removeNode(two(), "campaign")).toEqual(two());
  });

  it("puts each step below the one that leads to it", () => {
    const [c, a, b] = autoLayout(two()).nodes;
    expect(c.y).toBeLessThan(a.y);
    expect(a.y).toBeLessThan(b.y);
  });

  it("rebuilds a saved graph from known fields and rejects a broken one", () => {
    const g = two();
    expect(cleanGraph(JSON.parse(JSON.stringify(g)))).toEqual(g);
    expect(cleanGraph({ ...g, nodes: g.nodes.map((n) => ({ ...n, extra: "<script>" })) })).toEqual(g);
    expect(cleanGraph({ ...g, nodes: g.nodes.slice(1) })).toBeNull(); // no campaign
    expect(cleanGraph({ ...g, edges: [...g.edges, { id: "x", from: "b", to: "a" }] })).toBeNull(); // loop
    expect(cleanGraph({ ...g, edges: [...g.edges, { id: "x", from: "b", to: "nope" }] })).toBeNull();
    expect(cleanGraph({ ...g, nodes: [...g.nodes, { id: "d", kind: "page", pageId: "p1", stepType: "page", x: 0, y: 0 }] })).toBeNull(); // page twice
  });
});

describe("funnel store", () => {
  it("keeps each workspace's funnels apart and refuses a stale save", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fnl-"));
    for (const [k, f] of [["AUTH_STORE_PATH", "auth"], ["ADMIN_ACCESS_PATH", "acc"], ["WEBSITE_FUNNELS_STORE_PATH", "f"], ["WEBSITE_FUNNELS_STORE_PATH_RS_1", "f1"], ["WEBSITE_FUNNELS_STORE_PATH_RS_2", "f2"]]) vi.stubEnv(k, join(dir, `${f}.json`));
    vi.resetModules();
    const st = await import("../funnels/store");
    const { runInWorkspace } = await import("@/lib/workspace-context");
    const f = runInWorkspace("rs-1", () => st.createFunnel("Launch", "site_1"));
    runInWorkspace("rs-2", () => {
      expect(st.getFunnel(f.id)).toBeNull();
      expect(st.saveGraph(f.id, two(), 1)).toEqual({ ok: false, reason: "missing" });
    });
    runInWorkspace("rs-1", () => {
      expect(st.saveGraph(f.id, two(), 1)).toEqual({ ok: true, rev: 2 });
      expect(st.saveGraph(f.id, emptyGraph(), 1)).toEqual({ ok: false, reason: "conflict" });
      expect(st.getFunnel(f.id)?.graph).toEqual(two());
      st.deleteFunnelsForSite("site_1");
      expect(st.listFunnels()).toEqual([]);
    });
  });
});

describe("copying a funnel", () => {
  it("copies the steps onto a duplicate website, without the link or the published map, and leaves the original alone", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fnl-copy-"));
    for (const [k, f] of [["AUTH_STORE_PATH", "auth"], ["ADMIN_ACCESS_PATH", "acc"], ["SLUG_REGISTRY_PATH", "slugs"], ["WEBSITES_STORE_PATH", "sites"], ["WEBSITE_FUNNELS_STORE_PATH", "funnels"]]) vi.stubEnv(k, join(dir, `${f}.json`));
    vi.resetModules();
    const sites = await import("../store");
    const funnels = await import("../funnels/store");
    const { copyFunnel } = await import("../funnels/copy");
    const { blankDoc } = await import("../plan-to-doc");
    const site = sites.createSite({ name: "Shop", doc: blankDoc("Shop", "pending"), source: "blank" });
    const src = funnels.createFunnel("Launch", site.id);
    funnels.saveGraph(src.id, two(), 1);
    funnels.setPublished(src.id, { graph: two(), at: 5 });

    const copy = copyFunnel(src.id, "Launch 2")!;
    expect(copy.name).toBe("Launch 2");
    expect(copy.id).not.toBe(src.id);
    expect(copy.siteId).not.toBe(site.id);
    expect(copy.graph).toEqual(two());
    expect(copy.published ?? null).toBeNull();
    expect(copy.campaign).toBeUndefined();
    expect(sites.getSite(copy.siteId)?.name).toBe("Launch 2");
    expect(sites.getSite(copy.siteId)!.doc.pages.map((p) => p.id)).toEqual(site.doc.pages.map((p) => p.id));
    // Changing the copy's steps does not change the original's
    funnels.saveGraph(copy.id, emptyGraph(), copy.rev);
    expect(funnels.getFunnel(src.id)?.graph).toEqual(two());
    expect(sites.listSites()).toHaveLength(2);
    expect(copyFunnel("fnl_missing", "Nope")).toBeNull();
  });
});

describe("funnel steps", () => {
  it("creates, connects, duplicates and deletes pages along with their steps", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fnl-steps-"));
    for (const [k, f] of [["AUTH_STORE_PATH", "auth"], ["ADMIN_ACCESS_PATH", "acc"], ["SLUG_REGISTRY_PATH", "slugs"], ["WEBSITES_STORE_PATH", "sites"], ["WEBSITE_FUNNELS_STORE_PATH", "funnels"]]) vi.stubEnv(k, join(dir, `${f}.json`));
    vi.resetModules();
    const sites = await import("../store");
    const funnels = await import("../funnels/store");
    const { runStep } = await import("../funnels/steps");
    const { blankDoc } = await import("../plan-to-doc");
    const { migrateDoc } = await import("@/components/builder/model");
    const site = sites.createSite({ name: "Shop", doc: blankDoc("Shop", "pending"), source: "blank" });
    const home = site.doc.startPageId;
    const f = funnels.createFunnel("Launch", site.id);
    const run = (input: Record<string, unknown>) => runStep(f.id, { baseRev: funnels.getFunnel(f.id)!.rev, ...input } as Parameters<typeof runStep>[1]);
    const pages = () => sites.getSite(site.id)!.doc.pages;
    const nodeOf = (pageId: string) => funnels.getFunnel(f.id)!.graph.nodes.find((n) => n.kind === "page" && n.pageId === pageId)!.id;

    // Every starter is a document the builder accepts.
    for (const stepType of ["landing", "optin", "sales", "upsell", "downsell", "webinar", "thankyou", "page"]) expect(run({ action: "create", stepType }), stepType).toMatchObject({ ok: true });
    expect(pages()).toHaveLength(9);
    expect(new Set(pages().map((p) => p.slug)).size).toBe(9);
    expect(migrateDoc(JSON.parse(JSON.stringify(sites.getSite(site.id)!.doc)))?.pages).toHaveLength(9);

    expect(run({ action: "connect", stepType: "page", pageId: home })).toMatchObject({ ok: true });
    expect(run({ action: "connect", stepType: "page", pageId: home })).toMatchObject({ ok: false, status: 400 });
    expect(run({ action: "connect", stepType: "page", pageId: "nope" })).toMatchObject({ ok: false, status: 404 });
    expect(run({ action: "create", stepType: "bogus" })).toMatchObject({ ok: false, status: 400 });
    expect(runStep(f.id, { action: "create", stepType: "page", baseRev: 1 })).toMatchObject({ ok: false, status: 409 });
    expect(pages()).toHaveLength(9); // nothing was written by the refused calls

    expect(run({ action: "duplicate", nodeId: nodeOf(home) })).toMatchObject({ ok: true });
    expect(pages()).toHaveLength(10);
    // The start page is protected; removing only the step still works.
    expect(run({ action: "delete", nodeId: nodeOf(home), deletePage: true })).toMatchObject({ ok: false, code: "protected" });
    expect(run({ action: "delete", nodeId: nodeOf(home) })).toMatchObject({ ok: true });
    expect(pages().some((p) => p.id === home)).toBe(true);
    const landing = pages().find((p) => p.slug === "landing")!.id;
    expect(run({ action: "delete", nodeId: nodeOf(landing), deletePage: true })).toMatchObject({ ok: true });
    expect(pages().some((p) => p.id === landing)).toBe(false);
  });
});

describe("split-test variants and re-linking", () => {
  it("copies a page as a variant with its own address, joins it to the campaign and the next step, and keeps the master when a variant is deleted", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fnl-var-"));
    for (const [k, f] of [["AUTH_STORE_PATH", "auth"], ["ADMIN_ACCESS_PATH", "acc"], ["SLUG_REGISTRY_PATH", "slugs"], ["WEBSITES_STORE_PATH", "sites"], ["WEBSITE_FUNNELS_STORE_PATH", "funnels"]]) vi.stubEnv(k, join(dir, `${f}.json`));
    vi.resetModules();
    const sites = await import("../store");
    const funnels = await import("../funnels/store");
    const { runStep } = await import("../funnels/steps");
    const { blankDoc } = await import("../plan-to-doc");
    const site = sites.createSite({ name: "Shop", doc: blankDoc("Shop", "pending"), source: "blank" });
    const f = funnels.createFunnel("Launch", site.id);
    const run = (input: Record<string, unknown>) => runStep(f.id, { baseRev: funnels.getFunnel(f.id)!.rev, ...input } as Parameters<typeof runStep>[1]);
    const graph = () => funnels.getFunnel(f.id)!.graph;
    const pages = () => sites.getSite(site.id)!.doc.pages;

    expect(run({ action: "create", stepType: "landing" })).toMatchObject({ ok: true });
    expect(run({ action: "create", stepType: "thankyou" })).toMatchObject({ ok: true });
    const [landing, thanks] = graph().nodes.filter((n) => n.kind === "page");
    expect(graph().edges.map((e) => [e.from, e.to])).toEqual([["campaign", landing.id], [landing.id, thanks.id]]);
    const master = landing.kind === "page" ? landing : null;

    // Split: a copy at its own address, a variant of the master, on the same way in and out
    expect(run({ action: "variant", nodeId: landing.id, slug: "/Landing-B.html" })).toMatchObject({ ok: true });
    const variant = graph().nodes.find((n) => n.kind === "page" && n.variantOf === landing.id)!;
    expect(variant.kind === "page" && variant.pageId).not.toBe(master!.pageId);
    const copy = pages().find((p) => p.id === (variant.kind === "page" ? variant.pageId : ""))!;
    expect(copy.slug).toBe("landing-b");
    expect(copy.name).toMatch(/\(B\)$/);
    expect(graph().edges.some((e) => e.from === "campaign" && e.to === variant.id)).toBe(true);
    expect(graph().edges.some((e) => e.from === variant.id && e.to === thanks.id)).toBe(true);

    // A second variant gets the next letter and a free address, even when the same one is asked for; five is the most
    expect(run({ action: "variant", nodeId: variant.id, slug: "landing-b" })).toMatchObject({ ok: true });
    expect(graph().nodes.filter((n) => n.kind === "page" && n.variantOf === landing.id)).toHaveLength(2);
    expect(new Set(pages().map((p) => p.slug)).size).toBe(pages().length);
    expect(pages().some((p) => /\(C\)$/.test(p.name))).toBe(true);
    for (let i = 0; i < 3; i++) expect(run({ action: "variant", nodeId: landing.id })).toMatchObject({ ok: true });
    expect(run({ action: "variant", nodeId: landing.id })).toMatchObject({ ok: false, status: 400 });

    // Deleting the master leaves its variants as ordinary steps once the graph is cleaned
    const { cleanGraph } = await import("../funnels/graph");
    const without = cleanGraph({ nodes: graph().nodes.filter((n) => n.id !== landing.id), edges: graph().edges.filter((e) => e.from !== landing.id && e.to !== landing.id) })!;
    expect(without.nodes.some((n) => n.kind === "page" && n.variantOf)).toBe(false);

    // Link a different page: only a page of the website that is not a step yet
    expect(run({ action: "create", stepType: "optin" })).toMatchObject({ ok: true });
    const optin = graph().nodes.find((n) => n.kind === "page" && n.stepType === "optin")!;
    const loose = sites.getSite(site.id)!.doc.pages.find((p) => !graph().nodes.some((n) => n.kind === "page" && n.pageId === p.id));
    expect(loose).toBeDefined();
    expect(run({ action: "relink", nodeId: optin.id, pageId: master!.pageId })).toMatchObject({ ok: false, status: 400 });
    expect(run({ action: "relink", nodeId: optin.id, pageId: "nope" })).toMatchObject({ ok: false, status: 404 });
    expect(run({ action: "relink", nodeId: optin.id, pageId: loose!.id })).toMatchObject({ ok: true });
    expect(graph().nodes.find((n) => n.id === optin.id)).toMatchObject({ pageId: loose!.id, stepType: "optin" });

    // A duplicate of a variant is an ordinary step
    expect(run({ action: "duplicate", nodeId: variant.id })).toMatchObject({ ok: true });
    expect(graph().nodes.filter((n) => n.kind === "page" && n.variantOf).length).toBe(graph().nodes.filter((n) => n.kind === "page" && n.variantOf === landing.id).length);
  });
});

describe("campaign link and split test", () => {
  const graph = () => {
    let g = addPageNode(emptyGraph(), { id: "page_a", pageId: "p-a", stepType: "landing" });
    g = addPageNode(g, { id: "page_t", pageId: "p-thanks", stepType: "thankyou" });
    g = addPageNode(g, { id: "page_b", pageId: "p-b", stepType: "landing" });
    return { nodes: g.nodes, edges: [{ id: "1", from: "campaign", to: "page_a" }, { id: "2", from: "campaign", to: "page_b" }, { id: "3", from: "page_a", to: "page_t" }] };
  };

  it("splits by weight, skips pages that are off, and keeps a returning visitor's page", async () => {
    const { startPages, pickStart } = await import("../funnels/campaign");
    const list = startPages(graph(), { slug: "x", redirect: "", variants: { page_a: { weight: 3, enabled: true } } });
    expect(list.map((s) => [s.nodeId, s.weight])).toEqual([["page_a", 3], ["page_b", 1]]);
    expect(pickStart(list, undefined, 0.5)?.nodeId).toBe("page_a");
    expect(pickStart(list, undefined, 0.9)?.nodeId).toBe("page_b");
    expect(pickStart(list, "page_b", 0)?.nodeId).toBe("page_b");
    const off = list.map((s) => (s.nodeId === "page_b" ? { ...s, enabled: false } : s));
    expect(pickStart(off, "page_b", 0.99)?.nodeId).toBe("page_a");
    expect(pickStart(off.map((s) => ({ ...s, weight: 0 })), undefined, 0.5)).toBeNull();
  });

  it("points next-step buttons and forms at the following page", async () => {
    const { linkNextStep, nextPageOf, isSafeRedirect } = await import("../funnels/campaign");
    const { starterPage } = await import("../funnels/starters");
    expect(nextPageOf(graph(), "p-a")).toEqual({ nextPageId: "p-thanks" });
    expect(nextPageOf(graph(), "p-b")).toEqual({ nextPageId: undefined });
    expect(nextPageOf(graph(), "other")).toBeNull();
    const text = (v: unknown) => JSON.stringify(v);
    expect(text(linkNextStep(starterPage("landing", "L"), "fnl_1", "p-thanks"))).toContain('"linkType":"page"');
    const form = text(linkNextStep(starterPage("optin", "O"), "fnl_1", "p-thanks"));
    expect(form).toContain('"afterSubmit":"page"');
    expect(form).toContain('"funnelId":"fnl_1"');
    expect(text(linkNextStep(starterPage("optin", "O"), "fnl_1", undefined))).toContain('"afterSubmit":"message"');
    expect(["https://a.com/x", "/thanks"].map(isSafeRedirect)).toEqual([true, true]);
    expect(["javascript:alert(1)", "//evil.com", "/\\evil.com", "thanks"].map(isSafeRedirect)).toEqual([false, false, false, false]);
  });

  it("publishes the website with the funnel, refuses bad or taken link names, and frees a name on delete", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fnl-pub-"));
    for (const [k, f] of [["AUTH_STORE_PATH", "auth"], ["ADMIN_ACCESS_PATH", "acc"], ["SLUG_REGISTRY_PATH", "slugs"], ["WEBSITES_STORE_PATH", "sites"], ["WEBSITE_FUNNELS_STORE_PATH", "funnels"]]) vi.stubEnv(k, join(dir, `${f}.json`));
    vi.resetModules();
    const sites = await import("../store");
    const funnels = await import("../funnels/store");
    const { runStep } = await import("../funnels/steps");
    const { saveAndPublish } = await import("../funnels/publish");
    const { asFunnelStep } = await import("../funnels/serve");
    const { blankDoc } = await import("../plan-to-doc");
    const site = sites.createSite({ name: "Shop", doc: blankDoc("Shop", "pending"), source: "blank" });
    const f = funnels.createFunnel("Spring offer", site.id);
    const two = funnels.createFunnel("Spring offer", site.id);

    expect(saveAndPublish(f.id, { publish: true })).toMatchObject({ ok: false, code: "no_start" });
    expect(sites.getSite(site.id)!.published).toBeNull(); // a refused publish publishes nothing
    for (const stepType of ["landing", "thankyou"]) runStep(f.id, { action: "create", stepType, baseRev: funnels.getFunnel(f.id)!.rev });
    expect(saveAndPublish(f.id, { publish: true })).toMatchObject({ ok: true, funnel: { campaign: { slug: "spring-offer" } } });
    const live = sites.getSite(site.id)!.published!.doc;
    const landing = live.pages.find((p) => p.slug === "landing")!;
    const thanks = live.pages.find((p) => p.slug === "thankyou")!;
    const shown = asFunnelStep(site.id, landing, new Set(live.pages.map((p) => p.id)), () => false);
    expect(JSON.stringify(shown)).toContain(`"pageId":"${thanks.id}"`);

    expect(saveAndPublish(two.id, { slug: "spring-offer" })).toMatchObject({ ok: false, code: "taken" });
    expect(saveAndPublish(two.id, { slug: "a b" })).toMatchObject({ ok: false, code: "invalid" });
    expect(saveAndPublish(two.id, { redirect: "javascript:alert(1)" })).toMatchObject({ ok: false, code: "invalid" });
    funnels.deleteFunnel(f.id);
    expect(saveAndPublish(two.id, { slug: "spring-offer" })).toMatchObject({ ok: true });
  });
});
