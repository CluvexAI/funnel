// Pipelines > Publish: the rules, the per-workspace store with its unique public addresses, and the path of a visitor's lead into the workspace's CRM inbox. No network.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "pf-"));
const set = (k: string, f: string) => { process.env[k] = path.join(dir, f); };
set("PIPELINE_FORMS_STORE_PATH", "pf-agency.json");
set("PIPELINE_FORMS_STORE_PATH_RS_41", "pf-41.json");
set("PIPELINE_FORMS_STORE_PATH_RS_42", "pf-42.json");
set("SLUG_REGISTRY_PATH", "slugs.json");
set("CRM_STORE_PATH", "crm.json");
set("CRM_INBOX_PATH", "inbox.json");
set("CRM_INBOX_PATH_RS_41", "inbox-41.json");
set("RECENT_SIGNUPS_PATH", "recent.json");

const shared = await import("../shared");
const store = await import("../store");
const crm = await import("@/lib/crm/store");
const { runInWorkspace } = await import("@/lib/workspace-context");

describe("the rules", () => {
  it("make an address from a name, and refuse a form nobody can be reached through", () => {
    expect(shared.slugify("  Café Leads & Offers!  ")).toBe("cafe-leads-offers");
    expect(shared.validSlug("ab")).toBe(false);
    expect(shared.validSlug("good-one")).toBe(true);
    expect(shared.cleanFormInput({ fields: { email: "off", phone: "off" } }, "Sales")).toMatchObject({ ok: false });
    const c = shared.cleanFormInput({ title: "  Join  ", slug: "My Page", fields: { email: "bogus", message: "optional" } }, "Sales");
    expect(c).toMatchObject({ ok: true, value: { title: "Join", slug: "my-page", fields: { email: "required", phone: "optional", message: "optional" }, published: true } });
  });

  it("check a visitor's answers against what the form asks for, and drop what it does not ask", () => {
    const form = { fields: { email: "required", phone: "off", message: "optional" }, consentText: "" } as const;
    expect(shared.checkSubmission(form, { name: "", email: "a@b.co" })).toMatchObject({ ok: false });
    expect(shared.checkSubmission(form, { name: "Asha", email: "" })).toMatchObject({ ok: false });
    expect(shared.checkSubmission(form, { name: "Asha", email: "not-an-email" })).toMatchObject({ ok: false });
    const ok = shared.checkSubmission(form, { name: "  Asha  ", email: "asha@example.com", phone: "99999 99999", message: "Hi" });
    expect(ok).toEqual({ ok: true, value: { name: "Asha", email: "asha@example.com", phone: "", message: "Hi", consent: false } });
    const withConsent = { ...form, consentText: "I agree." } as const;
    expect(shared.checkSubmission(withConsent, { name: "A", email: "a@b.co" })).toMatchObject({ ok: false, error: expect.stringContaining("tick") });
    expect(shared.checkSubmission(withConsent, { name: "A", email: "a@b.co", consent: true })).toMatchObject({ ok: true, value: { consent: true } });
  });
});

describe("the store", () => {
  it("publishes a page, shows visitors only what they may see, and unpublishes it", () => {
    runInWorkspace("rs-41", () => {
      const saved = store.saveForm("pl_1", "Sales", { title: "Talk to us", slug: "talk-to-us" });
      if (!saved.ok) throw new Error(saved.error);
      expect(saved.value).toMatchObject({ slug: "talk-to-us", published: true, submissions: 0 });
      const pub = store.publicFormBySlug("talk-to-us");
      expect(pub).toMatchObject({ title: "Talk to us" });
      expect(JSON.stringify(pub)).not.toContain("pl_1"); // the pipeline's id is never shown
      expect(store.saveForm("pl_1", "Sales", { title: "Talk to us", slug: "talk-to-us", published: false })).toMatchObject({ ok: true, value: { published: false } });
      expect(store.publicFormBySlug("talk-to-us")).toBeNull();
      expect(store.getFormByPipeline("pl_1")?.slug).toBe("talk-to-us");
    });
  });

  it("keeps an address unique across workspaces and pipelines, frees it when the page is deleted, and refuses reserved words", () => {
    runInWorkspace("rs-41", () => {
      expect(store.saveForm("pl_2", "Other", { slug: "talk-to-us" })).toMatchObject({ ok: false, status: 409 }); // same workspace, another pipeline
      expect(store.saveForm("pl_2", "Other", { slug: "login" })).toMatchObject({ ok: false, status: 409 });
      expect(store.saveForm("../x", "Other", {})).toMatchObject({ ok: false, status: 404 });
    });
    runInWorkspace("rs-42", () => {
      expect(store.saveForm("pl_9", "Sales", { slug: "talk-to-us" })).toMatchObject({ ok: false, status: 409 }); // another workspace owns it
      expect(store.saveForm("pl_9", "Sales", { slug: "talk-to-us-2" })).toMatchObject({ ok: true });
    });
    runInWorkspace("rs-41", () => {
      expect(store.removeForm("pl_1")).toMatchObject({ ok: true });
      expect(store.removeForm("pl_1")).toMatchObject({ ok: false, status: 404 });
    });
    runInWorkspace("rs-42", () => {
      expect(store.saveForm("pl_9", "Sales", { slug: "talk-to-us" })).toMatchObject({ ok: true }); // freed, so now it can move there
    });
  });

  it("suggests a free address and counts submissions", () => {
    runInWorkspace("rs-41", () => {
      store.saveForm("pl_3", "Demo List", { slug: "demo-list" });
      expect(store.suggestSlug("Demo List")).toBe("demo-list-2");
      store.recordSubmission("demo-list");
      store.recordSubmission("demo-list");
      expect(store.getFormByPipeline("pl_3")?.submissions).toBe(2);
    });
  });
});

describe("a lead from a published page", () => {
  it("goes to the CRM inbox of the workspace that owns the page, and nowhere else", () => {
    const now = Date.UTC(2026, 10, 22, 10);
    const r = crm.appendCaptureTo("rs-41", { pipelineId: "pl_3", name: "Asha K", email: "asha@example.com", phone: "", sourcePageId: "join/demo-list", sourceMeta: { pageTitle: "Demo", url: "/join/demo-list" }, dedupeWindowHours: 24 }, now);
    expect(r).toEqual({ ok: true });
    expect(crm.readInbox("rs-41").map((i) => i.input.name)).toEqual(["Asha K"]);
    expect(crm.readInbox("rs-42")).toEqual([]);
    expect(crm.readInbox(null)).toEqual([]);
    expect(crm.appendCaptureTo("rs-41", { pipelineId: "pl_3", name: "" }, now)).toMatchObject({ ok: false, status: 400 });
  });
});
