// AI Coding Agent projects: per workspace, validated names, a limit, and run history that adds up.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "ai-coding-"));
process.env.AI_CODING_STORE_PATH = path.join(dir, "ai-coding.json");
// A reseller workspace has its own file, named by an env var like <base>_<WORKSPACE> (lib/workspace-doc.ts)
for (const ws of ["RS_A", "RS_B", "RS_FULL"]) process.env[`AI_CODING_STORE_PATH_${ws}`] = path.join(dir, `ai-coding-${ws}.json`);

import { runInWorkspace } from "@/lib/workspace-context";
import { createProject, deleteProject, getProject, listProjects, MAX_PROJECTS, PROJECT_ID, recordRun, renameProject, runsOf, setSession } from "../store";

const make = (name: string) => {
  const c = createProject({ name });
  if (!c.ok) throw new Error(c.error);
  return c.project;
};

describe("project kinds", () => {
  it("keeps the kind a project started as, and refuses one that is not on the list", () => {
    const c = createProject({ name: "Phone app", kind: "mobile" });
    expect(c.ok && c.project.kind).toBe("mobile");
    expect(createProject({ name: "Bad", kind: "../../x" })).toMatchObject({ ok: false, code: "invalid" });
    const plain = createProject({ name: "Plain" });
    expect(plain.ok && plain.project.kind).toBeUndefined();
  });
});

describe("projects", () => {
  it("creates a project with an id the runner accepts and a cleaned name", () => {
    const p = make("  Dental   <b>clinic</b> \n site ");
    expect(p.id).toMatch(PROJECT_ID);
    expect(p.name).toBe("Dental b clinic /b site");
    expect(listProjects().map((x) => x.id)).toContain(p.id);
  });

  it("refuses an empty name and a project beyond the limit", () => {
    for (const bad of ["", "   ", undefined, 5, null]) {
      const c = createProject({ name: bad });
      expect(c.ok).toBe(false);
      if (!c.ok) expect(c.code).toBe("invalid");
    }
    runInWorkspace("rs_full", () => {
      for (let i = 0; i < MAX_PROJECTS; i++) make(`p${i}`);
      const c = createProject({ name: "one more" });
      expect(c.ok).toBe(false);
      if (!c.ok) expect(c.code).toBe("limit");
    });
  });

  it("keeps each workspace's projects apart", () => {
    const a = runInWorkspace("rs_a", () => make("A site"));
    const b = runInWorkspace("rs_b", () => make("B site"));
    expect(runInWorkspace("rs_a", () => listProjects().map((p) => p.id))).toContain(a.id);
    expect(runInWorkspace("rs_a", () => listProjects().map((p) => p.id))).not.toContain(b.id);
    expect(runInWorkspace("rs_b", () => getProject(a.id))).toBeNull();
    expect(runInWorkspace("rs_b", () => deleteProject(a.id))).toBe(false);
    expect(runInWorkspace("rs_a", () => getProject(a.id))?.name).toBe("A site");
  });

  it("renames, resumes and deletes", () => {
    const p = make("Old");
    expect(renameProject(p.id, "  New  ")?.name).toBe("New");
    expect(renameProject(p.id, "   ")).toBeNull();
    setSession(p.id, "sess-1");
    expect(getProject(p.id)?.sessionId).toBe("sess-1");
    setSession(p.id, undefined);
    expect(getProject(p.id)?.sessionId).toBeUndefined();
    expect(deleteProject(p.id)).toBe(true);
    expect(deleteProject(p.id)).toBe(false);
    expect(getProject(p.id)).toBeNull();
  });

  it("adds up the runs of a project and keeps their history", () => {
    const p = make("Totals");
    const base = { projectId: p.id, userId: "u1", startedAt: 1, endedAt: 2, ok: true, inputTokens: 10, outputTokens: 5 };
    recordRun({ ...base, id: "run_1", costUsd: 0.2, credits: 12 });
    recordRun({ ...base, id: "run_2", costUsd: 0.1, credits: 6, ok: false, note: "stopped\u0000 early" });
    expect(getProject(p.id)).toMatchObject({ runs: 2, credits: 18 });
    expect(getProject(p.id)?.costUsd).toBeCloseTo(0.3, 5);
    expect(runsOf(p.id).map((r) => r.id)).toEqual(["run_2", "run_1"]);
    expect(runsOf(p.id)[0].note).toBe("stopped early");
    deleteProject(p.id);
    expect(runsOf(p.id)).toEqual([]);
  });

  it("ignores a run for a project that does not exist", () => {
    recordRun({ id: "run_x", projectId: "p_000000000000", userId: "u", startedAt: 1, endedAt: 2, ok: true, costUsd: 1, credits: 1, inputTokens: 0, outputTokens: 0 });
    expect(runsOf("p_000000000000")).toEqual([]);
  });
});
