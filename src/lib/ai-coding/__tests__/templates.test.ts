// Starter projects: every kind writes a real, safe, complete project, and a failed write stops the seeding.

import { describe, expect, it } from "vitest";
import { isKind, kindNote, kindsList, PROJECT_KINDS, seedProject, templateFiles, type TemplateFile } from "../templates";

const NAME = "Dental Clinic <b>& \"Co\"";
const real = PROJECT_KINDS.filter((k) => k !== "blank");

describe("kinds", () => {
  it("lists every kind once, blank first, and recognises only those", () => {
    expect(kindsList().map((k) => k.key)).toEqual([...PROJECT_KINDS]);
    expect(PROJECT_KINDS[0]).toBe("blank");
    expect(isKind("mobile")).toBe(true);
    expect(isKind("../etc")).toBe(false);
    expect(isKind(undefined)).toBe(false);
    for (const k of kindsList()) { expect(k.label.length).toBeGreaterThan(2); expect(k.blurb.length).toBeGreaterThan(10); }
  });

  it("a blank project gets no files and no note", () => {
    expect(templateFiles("blank", NAME)).toEqual([]);
    expect(kindNote("blank")).toBe("");
    expect(kindNote(undefined)).toBe("");
  });
});

describe.each(real)("the %s starter", (key) => {
  const files = templateFiles(key, NAME);
  const byPath = new Map(files.map((f) => [f.path, f.content]));

  it("has only safe, unique, non-empty files within the runner's limits", () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
    expect(files.length).toBeLessThanOrEqual(15);
    expect(new Set(files.map((f) => f.path)).size).toBe(files.length);
    for (const f of files) {
      expect(f.path, f.path).toMatch(/^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/);
      expect(f.path.split("/").some((p) => p === ".." || p === "." || /^\.env/i.test(p) || p.toLowerCase() === ".git")).toBe(false);
      expect(f.content.trim().length, f.path).toBeGreaterThan(0);
      expect(f.content.length, f.path).toBeLessThan(20_000);
    }
  });

  it("keeps the plan and the architecture notes that carry a long build across runs", () => {
    expect(byPath.get("PLAN.md")).toMatch(/- \[ \] 1\./);
    expect(byPath.get("PLAN.md")).toContain("Dental Clinic");
    expect(byPath.get("docs/ARCHITECTURE.md")).toMatch(/Folder layout/);
    expect(byPath.get("README.md")).toMatch(/Run it on your computer/);
  });

  it("tells the agent which project it is in and what it cannot do", () => {
    const note = kindNote(key);
    expect(note).toContain("PLAN.md");
    expect(note).toContain("cannot run commands");
    expect(note.length).toBeLessThan(700);
  });
});

describe("what each starter really is", () => {
  const get = (key: (typeof PROJECT_KINDS)[number], path: string) => templateFiles(key, "My App").find((f) => f.path === path)?.content ?? "";

  it("website: a page that links its own files", () => {
    const html = get("website", "index.html");
    expect(html).toContain('href="styles.css"');
    expect(html).toContain('src="script.js"');
    expect(html).toMatch(/<h1>/);
    expect(html).not.toContain("<b>");
  });

  it("web app: a Next.js project with a root layout and a home page", () => {
    const pkg = JSON.parse(get("webapp", "package.json"));
    expect(pkg.name).toBe("my-app");
    expect(pkg.scripts).toMatchObject({ dev: "next dev", build: "next build" });
    expect(Object.keys(pkg.dependencies)).toEqual(expect.arrayContaining(["next", "react", "react-dom"]));
    expect(() => JSON.parse(get("webapp", "tsconfig.json"))).not.toThrow();
    expect(get("webapp", "src/app/layout.tsx")).toContain("<html lang=\"en\">");
    expect(get("webapp", "src/app/page.tsx")).toContain("export default function Home");
  });

  it("mobile app: an Expo project whose React and React Native versions are pinned together", () => {
    const pkg = JSON.parse(get("mobile", "package.json"));
    expect(pkg.main).toBe("index.ts");
    expect(pkg.dependencies).toMatchObject({ react: "19.3.0", "react-native": "0.88.2" });
    expect(JSON.parse(get("mobile", "app.json")).expo).toMatchObject({ name: "My App", slug: "my-app" });
    expect(get("mobile", "index.ts")).toContain("registerRootComponent");
    expect(get("mobile", "App.tsx")).toContain("StyleSheet.create");
  });

  it("api: an Express server with a health route, a 404 and an error handler", () => {
    const src = get("api", "src/index.ts");
    expect(src).toContain('app.get("/health"');
    expect(src).toContain("status(404)");
    expect(src).toContain("status(500)");
    expect(src).toContain("`Listening on http://localhost:${port}`");
    expect(JSON.parse(get("api", "package.json")).type).toBe("module");
  });

  it("a hostile project name cannot break out of the generated code", () => {
    const evil = 'x"; process.exit(1); //`${1}<script>{a}\\';
    const get2 = (key: (typeof PROJECT_KINDS)[number], path: string) => templateFiles(key, evil).find((f) => f.path === path)?.content ?? "";
    // The name is only ever text: it cannot open a tag, an attribute, a JSX expression or end a string
    const html = get2("website", "index.html");
    expect((html.match(/<script/g) ?? []).length).toBe(1); // the page's own script tag, nothing from the name
    expect(/<title>([^<]*)<\/title>/.exec(html)?.[1]).not.toMatch(/[<>"&]/);
    const layoutTitle = /title: ("(?:[^"\\]|\\.)*")/.exec(get2("webapp", "src/app/layout.tsx"))?.[1];
    expect(() => JSON.parse(layoutTitle ?? "x")).not.toThrow();
    expect(/<h1>([^]*?)<\/h1>/.exec(get2("webapp", "src/app/page.tsx"))?.[1]).not.toMatch(/[<>{}&"]/);
    expect(/<Text style=\{styles\.title\}>([^]*?)<\/Text>/.exec(get2("mobile", "App.tsx"))?.[1]).not.toMatch(/[<>{}&"`$\\]/);
    for (const key of real) for (const f of templateFiles(key, evil)) {
      if (f.path.endsWith(".json")) expect(() => JSON.parse(f.content), f.path).not.toThrow();
    }
  });
});

describe("what the agent is told about commands", () => {
  it("is told it cannot run commands unless this run may use the sandbox", () => {
    for (const key of real) {
      expect(kindNote(key)).toContain("cannot run commands");
      expect(kindNote(key, { commands: false })).toContain("cannot run commands");
      expect(kindNote(key, { commands: false })).not.toContain("mcp__sandbox__run");
    }
  });

  it("is told to install, build and test with the sandbox tool when it may, and to fall back if the tool is missing", () => {
    for (const key of real) {
      const note = kindNote(key, { commands: true });
      expect(note).toContain("mcp__sandbox__run");
      expect(note).toMatch(/type-check, build and test/);
      expect(note).toMatch(/If you do not have that tool, you cannot run commands/);
      expect(note).toContain("PLAN.md");
      expect(note.length).toBeLessThan(1100);
    }
    expect(kindNote("blank", { commands: true })).toBe("");
  });
});

describe("seedProject", () => {
  it("writes every file in order and reports how many", async () => {
    const seen: string[] = [];
    const r = await seedProject("webapp", "App", async (f: TemplateFile) => { seen.push(f.path); return { ok: true }; });
    expect(r).toEqual({ ok: true, written: seen.length });
    expect(seen[0]).toBe("package.json");
  });

  it("stops at the first file that cannot be written and says so", async () => {
    const seen: string[] = [];
    const r = await seedProject("mobile", "App", async (f) => { seen.push(f.path); return seen.length === 3 ? { ok: false, error: "disk full" } : { ok: true }; });
    expect(r).toEqual({ ok: false, written: 2, error: "disk full" });
    expect(seen).toHaveLength(3);
  });

  it("writes nothing for a blank project", async () => {
    let calls = 0;
    expect(await seedProject("blank", "App", async () => { calls += 1; return { ok: true }; })).toEqual({ ok: true, written: 0 });
    expect(calls).toBe(0);
  });
});
