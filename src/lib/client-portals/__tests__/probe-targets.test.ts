// Every live-probe target must resolve to a REAL route file under app/. This is what
// stops the "/api/p/{slug}/studio" class of typo (a probe for a route that doesn't
// exist 404s and wrongly fails a healthy portal).

import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PROBE_TARGETS } from "../parity-probe";
import type { ClientPortal } from "../types";

const APP = path.join(process.cwd(), "src", "app");
const sample = { slug: "sample-store", id: "cp_sample123" } as ClientPortal;

interface RouteFile {
  segments: string[];
  file: string;
  kind: "route" | "page";
}

function walk(dir: string, segs: string[], out: RouteFile[]): void {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      // route groups "(console)" and private folders "_x" are not part of the URL
      if (/^\(.*\)$/.test(name) || name.startsWith("_")) walk(full, segs, out);
      else walk(full, [...segs, name], out);
    } else if (/^(route|page)\.(ts|tsx|js|jsx)$/.test(name)) {
      out.push({ segments: segs, file: path.relative(process.cwd(), full).replace(/\\/g, "/"), kind: name.startsWith("route") ? "route" : "page" });
    }
  }
}

const files: RouteFile[] = [];
walk(APP, [], files);

function matches(route: RouteFile, urlSegs: string[]): boolean {
  if (route.segments.length !== urlSegs.length) return false;
  return route.segments.every((s, i) => s === urlSegs[i] || /^\[[^\]]+\]$/.test(s));
}

describe("live probe targets point at real routes", () => {
  const rows = PROBE_TARGETS.map((t) => {
    const url = t.path(sample);
    const segs = url.split("/").filter(Boolean);
    // prefer the most specific (fewest dynamic segments) match
    const hit = files
      .filter((f) => matches(f, segs))
      .sort((a, b) => a.segments.filter((s) => s.startsWith("[")).length - b.segments.filter((s) => s.startsWith("[")).length)[0];
    return { feature: t.featureId, owner: t.owner, url, file: hit?.file ?? "— NO MATCHING ROUTE —" };
  });

  it("prints the full table", () => {
    console.table(rows);
    expect(rows.length).toBeGreaterThanOrEqual(21);
  });

  for (const r of rows) {
    it(`${r.feature} ${r.url} → ${r.file}`, () => {
      expect(r.file, `no app/** route matches ${r.url}`).not.toContain("NO MATCHING ROUTE");
    });
  }

  it("owner-only targets are under /api (pages need a browser session, not a cookie probe)", () => {
    for (const r of rows.filter((x) => x.owner)) expect(r.url.startsWith("/api/")).toBe(true);
  });
});
