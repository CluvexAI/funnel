// Tool Library: client accounts, tool grants, billing and isolation between resellers.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const WS = "rs-1";
const OTHER = "rs-2";
const base = { clientName: "Asha Rao", businessName: "Iron Gym", loginEmail: "Asha@Gym.in", phone: "+91 98310 12129", city: "Kolkata", category: "Gym & Fitness", pricePerYear: 19999, tools: ["online-store", "pipeline-crm", "link-in-bio"] };

async function fresh() {
  const dir = mkdtempSync(join(tmpdir(), "wl-"));
  for (const [k, f] of [["AUTH_STORE_PATH", "auth"], ["WHITE_LABEL_STORE_PATH", "wl"], ["ADMIN_ACCESS_PATH", "acc"], ["CREDITS_STORE_PATH", "cr"], ["ADMIN_AUDIT_PATH", "aud"]]) process.env[k] = join(dir, `${f}.json`);
  vi.resetModules();
  const access = await import("@/lib/admin/access");
  const credits = await import("@/lib/credits/store");
  const auth = await import("@/lib/auth/store");
  const svc = await import("../service");
  access.updateRecord(WS, { tools: { "tool-library": true } }, "paid");
  credits.balanceOf(WS, 2000);
  return { access, auth, svc };
}

describe("Tool Library", () => {
  let t: Awaited<ReturnType<typeof fresh>>;
  beforeEach(async () => { t = await fresh(); });

  it("is on for resellers, and an admin can switch it off for one", () => {
    expect(t.svc.toolLibraryEnabled(WS)).toBe(true);
    expect(t.svc.toolLibraryEnabled(OTHER)).toBe(true);
    t.access.updateRecord(OTHER, { tools: { "tool-library": false } }, "paid");
    expect(t.svc.toolLibraryEnabled(OTHER)).toBe(false);
  });

  it("creates a client with its own sign-in and workspace, and only the granted tools on", async () => {
    const a = await t.svc.createClient(WS, "Iconik", "r@x.in", base, null);
    expect(a.ok).toBe(true);
    const user = t.auth.getAuthDb().users.find((u) => u.email === "asha@gym.in")!;
    expect(user).toMatchObject({ kind: "reseller", clientOf: WS, accountState: "trial" });
    expect(user.resellerId).not.toBe(WS);
    const tools = t.access.resolveAccess(user.resellerId!).tools;
    expect(tools["online-store"]).toBe(true);
    expect(tools["courses"]).toBe(false);
    expect(tools["client-portals"]).toBe(false);
    expect(tools["tool-library"]).toBe(false);
  });

  it("refuses Client Portals, Outreach, coming-soon tools, duplicate emails, bad phones and tools the reseller doesn't have", async () => {
    await t.svc.createClient(WS, "Iconik", "r@x.in", base, null);
    const code = async (over: object) => { const r = await t.svc.createClient(WS, "Iconik", "r@x.in", { ...base, loginEmail: `x${Math.random()}@gym.in`, ...over }, null); return r.ok ? "ok" : r.code; };
    expect(await code({ tools: ["client-portals"] })).toBe("tool_not_sellable");
    expect(await code({ tools: ["outreach"] })).toBe("tool_not_sellable");
    expect(await code({ tools: ["reviews"] })).toBe("tool_unavailable");
    expect(await code({ phone: "12" })).toBe("phone");
    expect(await code({ loginEmail: "asha@gym.in" })).toBe("email_in_use");
    t.access.updateRecord(WS, { tools: { courses: false } }, "paid");
    expect(await code({ tools: ["courses"] })).toBe("tool_not_entitled");
  });

  it("pay now takes 1,500 credits once per term and refuses without credits", async () => {
    const a = await t.svc.createClient(WS, "Iconik", "r@x.in", base, null);
    if (!a.ok) throw new Error("create failed");
    const paid = t.svc.payNow(WS, "r@x.in", a.client.id);
    expect(paid.ok && paid.client.status).toBe("paid");
    expect(paid.ok && paid.balanceAfter).toBe(500);
    const again = t.svc.payNow(WS, "r@x.in", a.client.id);
    expect(!again.ok && again.code).toBe("insufficient_credits");
  });

  it("pause stops sign-in, resume restores it; an email change keeps the workspace", async () => {
    const a = await t.svc.createClient(WS, "Iconik", "r@x.in", base, null);
    if (!a.ok) throw new Error("create failed");
    const id = a.client.id;
    const user = () => t.auth.getAuthDb().users.find((u) => u.clientOf === WS)!;
    const ws = user().resellerId;
    await t.svc.actOnClient(WS, "r@x.in", "Iconik", id, "pause", null);
    expect(user().accountState).toBe("suspended");
    await t.svc.actOnClient(WS, "r@x.in", "Iconik", id, "resume", null);
    expect(user().accountState).toBe("trial");
    const ch = await t.svc.changeEmail(WS, "r@x.in", id, "new@gym.in", null, "Iconik");
    expect(ch.ok).toBe(true);
    expect(user()).toMatchObject({ email: "new@gym.in", resellerId: ws });
  });

  it("removing a tool switches it off for the client without touching the workspace", async () => {
    const a = await t.svc.createClient(WS, "Iconik", "r@x.in", base, null);
    if (!a.ok) throw new Error("create failed");
    const user = t.auth.getAuthDb().users.find((u) => u.clientOf === WS)!;
    t.svc.updateClient(WS, "r@x.in", a.client.id, { tools: ["online-store"] });
    expect(t.access.resolveAccess(user.resellerId!).tools["pipeline"]).toBe(false);
    expect(t.svc.clientBootstrap(user.id)?.hrefs).toContain("/online-store");
  });

  it("one reseller can't see or change another's clients", async () => {
    const a = await t.svc.createClient(WS, "Iconik", "r@x.in", base, null);
    if (!a.ok) throw new Error("create failed");
    expect(t.svc.getClient(OTHER, a.client.id)).toBeNull();
    expect(t.svc.listClients(OTHER)).toHaveLength(0);
    const r = await t.svc.actOnClient(OTHER, "x", "X", a.client.id, "delete", null);
    expect(r.ok).toBe(false);
  });

  it("trial runs 30 days plus 7 grace days, then the account is frozen", async () => {
    const a = await t.svc.createClient(WS, "Iconik", "r@x.in", base, null);
    if (!a.ok) throw new Error("create failed");
    const at = (days: number) => t.svc.listClients(WS, {}, Date.now() + days * 86_400_000)[0].status;
    expect(at(10)).toBe("trial");
    expect(at(33)).toBe("trial");
    expect(at(40)).toBe("frozen");
  });

  it("the login page shows the brand and nothing about clients; slugs are unique", async () => {
    await t.svc.createClient(WS, "Iconik", "r@x.in", base, null);
    expect(t.svc.saveBrand(WS, "Iconik", { slug: "iconik-2", name: "Iconik" }).ok).toBe(true);
    const clash = t.svc.saveBrand(OTHER, "Other", { slug: "iconik-2" });
    expect(!clash.ok && clash.code).toBe("slug_taken");
    const meta = t.svc.loginMeta("iconik-2");
    expect(meta?.name).toBe("Iconik");
    expect(JSON.stringify(meta)).not.toContain("gym.in");
    expect(t.svc.loginMeta("nope")).toBeNull();
    const made = await t.svc.createClient(WS, "Iconik", "r@x.in", base, null);
    if (!made.ok) throw new Error("create failed");
    const own = t.svc.loginMeta("iconik-2", made.client.publicId);
    expect(own?.client?.businessName).toBe("Iron Gym");
    expect(t.svc.loginMeta("iconik-2", "wrong")?.client).toBeNull();
    expect(JSON.stringify(own)).not.toContain("gym.in");
  });
  it("each client has an editable setup link name, unique among that reseller's clients", async () => {
    const a = await t.svc.createClient(WS, "Iconik", "r@x.in", { ...base, linkName: "iron-gym" }, null);
    expect(a.ok && a.client.publicId).toBe("iron-gym");
    const dup = await t.svc.createClient(WS, "Iconik", "r@x.in", { ...base, loginEmail: "b@gym.in", linkName: "iron-gym" }, null);
    expect(!dup.ok && dup.code).toBe("link_taken");
    const bad = await t.svc.createClient(WS, "Iconik", "r@x.in", { ...base, loginEmail: "c@gym.in", linkName: "A B!" }, null);
    expect(!bad.ok && bad.code).toBe("link");
    const auto = await t.svc.createClient(WS, "Iconik", "r@x.in", { ...base, loginEmail: "d@gym.in" }, null);
    expect(auto.ok && auto.client.publicId).toMatch(/^iron-gym-[a-z0-9]{1,4}$/);
    if (!a.ok) throw new Error("create failed");
    const up = t.svc.updateClient(WS, "r@x.in", a.client.id, { linkName: "iron-gym-kolkata" });
    expect(up.ok && up.client.publicId).toBe("iron-gym-kolkata");
    expect(t.svc.loginLink("iconik-2", "https://x.in", "iron-gym-kolkata")).toBe("https://x.in/login/iconik-2/iron-gym-kolkata");
  });
});
