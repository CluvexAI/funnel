import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scoreSpec } from "../score";
import type { ThumbnailVariant } from "../types";
import { brief, spec } from "./fixtures";

const dir = mkdtempSync(join(tmpdir(), "thumbs-"));
process.env.THUMBNAILS_STORE_PATH = join(dir, "t.json");
process.env.THUMBNAILS_STORE_PATH_RS_1 = join(dir, "t-rs1.json");
process.env.THUMBNAILS_STORE_PATH_RS_2 = join(dir, "t-rs2.json");

const variant = (id: string, at: number, favourite = false): ThumbnailVariant => ({ id, spec: spec(), angle: "warning", origin: "rules", note: "", reason: "", score: scoreSpec(spec()), favourite, createdAt: at });

describe("My thumbnails store", () => {
  it("keeps workspaces apart", async () => {
    const { runInWorkspace } = await import("@/lib/workspace-context");
    const st = await import("../store");
    const a = runInWorkspace("rs-1", () => st.createProject({ name: "A", brief: brief() }));
    expect(runInWorkspace("rs-1", () => st.listProjects())).toHaveLength(1);
    expect(runInWorkspace("rs-2", () => st.listProjects())).toHaveLength(0);
    expect(runInWorkspace("rs-2", () => st.getProject(a.id))).toBeNull();
    expect(runInWorkspace("rs-2", () => st.deleteProject(a.id))).toBe(false);
    expect(runInWorkspace("rs-1", () => st.deleteProject(a.id))).toBe(true);
  });

  it("checks the revision when a variant is edited, and says when the project or the variant is missing", async () => {
    const { runInWorkspace } = await import("@/lib/workspace-context");
    const st = await import("../store");
    runInWorkspace("rs-1", () => {
      const p = st.createProject({ name: "B", brief: brief() });
      const added = st.addVariants(p.id, [variant("v1", 1)]);
      expect(added.ok && added.project.rev).toBe(2);
      const s = spec({ hook: ["NEW", "WORDS"] });
      const ok = st.saveVariantSpec(p.id, "v1", s, scoreSpec(s), 2);
      expect(ok.ok && ok.project.rev).toBe(3);
      expect(ok.ok && ok.project.variants[0].spec.hook).toEqual(["NEW", "WORDS"]);
      const stale = st.saveVariantSpec(p.id, "v1", s, scoreSpec(s), 2);
      expect(!stale.ok && stale.reason).toBe("conflict");
      const none = st.saveVariantSpec(p.id, "nope", s, scoreSpec(s), 3);
      expect(!none.ok && none.reason).toBe("variant");
      const gone = st.saveVariantSpec("thm_missing", "v1", s, scoreSpec(s), 1);
      expect(!gone.ok && gone.reason).toBe("missing");
    });
  });

  it("keeps at most 24 variants and drops the oldest ones that are not favourites", async () => {
    const st = await import("../store");
    const list = Array.from({ length: 30 }, (_, i) => variant(`v${i}`, i, i === 0 || i === 1));
    const kept = st.prune(list);
    expect(kept).toHaveLength(24);
    expect(kept.some((v) => v.id === "v0")).toBe(true);
    expect(kept.some((v) => v.id === "v1")).toBe(true);
    expect(kept.some((v) => v.id === "v2")).toBe(false);
    expect(kept.some((v) => v.id === "v29")).toBe(true);
    expect(st.prune(list.slice(0, 5))).toHaveLength(5);
  });

  it("favourites, duplicates, removes and replaces variants, and clears a stale export when one is edited", async () => {
    const { runInWorkspace } = await import("@/lib/workspace-context");
    const st = await import("../store");
    runInWorkspace("rs-2", () => {
      const p = st.createProject({ name: "C", brief: brief() });
      st.addVariants(p.id, [variant("a", 1), variant("b", 2)]);
      st.setExportUrl(p.id, "a", "/api/uploads/x.jpg");
      expect(st.getProject(p.id)?.variants[0].exportUrl).toBe("/api/uploads/x.jpg");
      st.setFavourite(p.id, "a", true);
      expect(st.getProject(p.id)?.variants[0].favourite).toBe(true);
      const dup = st.duplicateVariant(p.id, "a");
      expect(dup.ok && dup.project.variants).toHaveLength(3);
      expect(dup.ok && dup.project.variants[2].favourite).toBe(false);
      const s = spec({ hook: ["X"] });
      st.saveVariantSpec(p.id, "a", s, scoreSpec(s), st.getProject(p.id)!.rev);
      expect(st.getProject(p.id)?.variants[0].exportUrl).toBeUndefined();
      st.replaceVariant(p.id, "a", variant("zzz", 9));
      expect(st.getProject(p.id)?.variants[0]).toMatchObject({ id: "a", favourite: true });
      st.removeVariant(p.id, "b");
      expect(st.getProject(p.id)?.variants.map((v) => v.id)).not.toContain("b");
      const missing = st.removeVariant(p.id, "b");
      expect(!missing.ok && missing.reason).toBe("variant");
      st.markPublished(p.id, "a", "abc123XYZ_-");
      expect(st.getProject(p.id)?.published).toMatchObject({ videoId: "abc123XYZ_-", variantId: "a" });
    });
  });
});
