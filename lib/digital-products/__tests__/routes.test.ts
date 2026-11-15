import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../../..");
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const f = path.join(d, n); return statSync(f).isDirectory() ? walk(f) : [f]; });
const routes = (dir: string) => walk(path.join(root, dir)).filter((f) => f.endsWith("route.ts"));

describe("digital product routes", () => {
  it("every seller route runs inside the caller's workspace", () => {
    for (const f of routes("app/api/digital-products")) {
      const src = readFileSync(f, "utf8");
      expect(/ownerRoute\(/.test(src), f).toBe(true);
      expect(/^export async function (GET|POST|PUT|PATCH|DELETE)\(/m.test(src), `${f} exports an unwrapped handler`).toBe(false);
    }
  });
  it("every public route runs inside the workspace that owns the product or order", () => {
    for (const f of routes("app/api/dp")) expect(readFileSync(f, "utf8"), f).toContain("publicRoute(");
  });
  it("public routes never return a stored file name", () => {
    for (const f of routes("app/api/dp")) expect(readFileSync(f, "utf8"), f).not.toMatch(/storedName[^)]*\}\s*\)/);
  });
  it("the public uploads route refuses deliverable names", () => {
    expect(readFileSync(path.join(root, "app/api/uploads/[file]/route.ts"), "utf8")).toContain('startsWith("dp-")');
  });
});
