// SEO workspace projects: a project is one website, hosts are normalised, the ranking log keeps one reading per keyword per day, and a rise is a positive change.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "seo-projects-"));
process.env.SEO_GEO_PROJECTS_PATH = path.join(dir, "projects.json");
process.env.SEO_GEO_STORE_PATH = path.join(dir, "scans.json");

import { addRank, createProject, deleteProject, hostFromInput, listProjects, rankRows, removeRank, renameProject } from "../projects";

describe("projects", () => {
  it("takes the host from a typed address", () => {
    expect(hostFromInput("https://www.Example.com/shop?x=1")).toBe("example.com");
    expect(hostFromInput("example.com")).toBe("example.com");
    expect(hostFromInput("http://localhost:3000")).toBeNull();
    expect(hostFromInput("")).toBeNull();
  });

  it("adds, renames and deletes a project, and refuses the same website twice", () => {
    const a = createProject({ url: "www.zion-beauty.test.example.com", name: "Zion" });
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(a.value.host).toBe("zion-beauty.test.example.com");
    const again = createProject({ url: "https://zion-beauty.test.example.com/" });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.code).toBe("exists");
    const r = renameProject(a.value.id, "  Zion   Beauty ");
    expect(r.ok && r.value.name).toBe("Zion Beauty");
    expect(renameProject(a.value.id, "   ").ok).toBe(false);
    expect(listProjects().some((p) => p.id === a.value.id)).toBe(true);
    expect(deleteProject(a.value.id)).toBe(true);
    expect(deleteProject(a.value.id)).toBe(false);
    // Adding the website again works after it was deleted.
    expect(createProject({ url: "zion-beauty.test.example.com" }).ok).toBe(true);
  });

  it("refuses an address that is not a public website", () => {
    const r = createProject({ url: "http://127.0.0.1:3000" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("invalid");
  });
});

describe("ranking log", () => {
  const mk = () => { const p = createProject({ url: `rank${Math.random().toString(36).slice(2, 8)}.example.com` }); if (!p.ok) throw new Error("create"); return p.value; };

  it("keeps one reading per keyword per day", () => {
    const p = mk();
    addRank(p.id, { keyword: "Hair Salon", position: 12, date: "2026-12-01" });
    const r = addRank(p.id, { keyword: "hair salon", position: 9, date: "2026-12-01" });
    expect(r.ok && r.value.ranks).toHaveLength(1);
    expect(r.ok && r.value.ranks[0].position).toBe(9);
  });

  it("checks the position and the keyword", () => {
    const p = mk();
    expect(addRank(p.id, { keyword: "", position: 3 }).ok).toBe(false);
    expect(addRank(p.id, { keyword: "x", position: 0 }).ok).toBe(false);
    expect(addRank(p.id, { keyword: "x", position: 101 }).ok).toBe(false);
    expect(addRank(p.id, { keyword: "x", position: 2.5 }).ok).toBe(false);
    expect(addRank(p.id, { keyword: "x", position: "" }).ok).toBe(true);
  });

  it("reports a rise as a positive change, and entering the top 100 as a rise", () => {
    const p = mk();
    addRank(p.id, { keyword: "a", position: 20, date: "2026-12-01" });
    addRank(p.id, { keyword: "a", position: 8, date: "2026-12-08" });
    addRank(p.id, { keyword: "b", position: null, date: "2026-12-01" });
    addRank(p.id, { keyword: "b", position: 70, date: "2026-12-08" });
    addRank(p.id, { keyword: "c", position: 5, date: "2026-12-01" });
    addRank(p.id, { keyword: "c", position: 9, date: "2026-12-08" });
    const rows = Object.fromEntries(rankRows(listProjects().find((x) => x.id === p.id)!.ranks).map((r) => [r.keyword, r]));
    expect(rows.a.change).toBe(12);
    expect(rows.b.change).toBe(31);
    expect(rows.c.change).toBe(-4);
    expect(rowsSorted(p.id)).toEqual(["a", "c", "b"]);
  });

  it("removes a reading", () => {
    const p = mk();
    const r = addRank(p.id, { keyword: "z", position: 4 });
    if (!r.ok) throw new Error("add");
    expect(removeRank(p.id, r.value.ranks[0].id).ok).toBe(true);
    expect(removeRank(p.id, "nope").ok).toBe(false);
  });
});

function rowsSorted(pid: string): string[] { return rankRows(listProjects().find((x) => x.id === pid)!.ranks).map((r) => r.keyword); }
