// Phase 6.1 guardrails: the console's colours come from CSS variables, the palette file and globals.css agree, every
// variable a component uses exists, and nobody quietly reintroduces a hard-coded colour.

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const palette = JSON.parse(readFileSync("src/lib/theme/palette.json", "utf8")) as {
  tokens: Record<string, string>;
  semantic: { hex: Record<string, string>; rgba: Record<string, string>; rgbBase: Record<string, string> };
};
const globals = readFileSync("src/app/globals.css", "utf8");

const SCOPE = [
  "src/app/(console)", "src/components/pipeline", "src/components/booking", "src/components/ai-ads", "src/components/automation",
  "src/components/reselling", "src/components/payments", "src/components/nav", "src/components/content-studio",
];

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (name !== "__tests__" && name !== "node_modules") yield* walk(p); }
    else if (/\.(tsx|css)$/.test(name)) yield p;
  }
}
const files = [...SCOPE.flatMap((d) => [...walk(d)]), "src/app/globals.css"];
const norm = (p: string) => relative(".", p).split(sep).join("/");

describe("palette", () => {
  it("has well-formed, unique tokens", () => {
    const names = Object.keys(palette.tokens);
    expect(new Set(names).size).toBe(names.length);
    for (const [name, hex] of Object.entries(palette.tokens)) {
      expect(name, name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(hex, name).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("is written into app/globals.css exactly (run node scripts/theme/sync-palette.mjs if this fails)", () => {
    const start = globals.indexOf("/* palette:begin */");
    const end = globals.indexOf("/* palette:end */");
    expect(start).toBeGreaterThan(0);
    const block = globals.slice(start + "/* palette:begin */".length, end).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    expect(block).toEqual(Object.entries(palette.tokens).map(([name, hex]) => `--${name}: ${hex};`));
  });

  it("only points semantic shortcuts at variables that exist", () => {
    const defined = new Set([...globals.matchAll(/--([a-z0-9-]+)\s*:/gi)].map((m) => m[1]));
    for (const target of [...Object.values(palette.semantic.hex), ...Object.values(palette.semantic.rgba), ...Object.values(palette.semantic.rgbBase)]) {
      const name = /var\(--([a-z0-9-]+)\)/.exec(target)?.[1];
      expect(name && defined.has(name), target).toBe(true);
    }
  });
});

describe("console colours", () => {
  // Hex that is DATA rather than styling: the native colour picker's default, and the saved stage-colour presets.
  const ALLOWED = new Set(["src/app/(console)/settings/page.tsx", "src/components/pipeline/stage-manager.tsx"]);
  const RAW = /#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|\brgba?\(\s*\d/;

  // Hard-coded colours that were already in the code when this list was made (lead magnets, AI ads, pipeline forms,
  // content studio, offer pages...). They still need converting to variables; until then they are tolerated, and any
  // NEW hard-coded colour fails. Delete a line from the file when you convert it.
  const BASELINE = new Set(JSON.parse(readFileSync("src/lib/theme/__tests__/hardcoded-colours.baseline.json", "utf8")) as string[]);

  it("uses no hard-coded colours outside the palette definitions (beyond the known baseline)", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const rel = norm(file);
      const lines = readFileSync(file, "utf8").split("\n");
      // globals.css: everything before the Tailwind theme block defines the tokens themselves.
      const first = rel === "src/app/globals.css" ? lines.findIndex((l) => l.includes("Tailwind v4 theme")) : 0;
      lines.forEach((line, i) => {
        if (i < first || !RAW.test(line) || ALLOWED.has(rel)) return;
        // ignore colours quoted inside comments
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
        if (BASELINE.has(`${rel}: ${line.trim()}`)) return;
        offenders.push(`${rel}:${i + 1}: ${line.trim().slice(0, 100)}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  // Variables components may use WITHOUT the stylesheet defining them, but only with a fallback: they are deliberate
  // extension points (a theme can set them later).
  const OPTIONAL_HOOKS = new Set(["bg-input", "accent-text", "sway"]);
  // Known bugs found by this test and left untouched on purpose in Phase 6.1 (zero visual change): these are used with no
  // fallback and defined nowhere, so the property they style is currently ignored. Phase 6.2 defines them (see
  // docs/theming-phase6.md, finding 1). Remove an entry here when you fix it; the test fails if the list changes.
  // The rest were added by later features (offer pages, Ad Studio, charts...) and are just as undefined in globals.css.
  const KNOWN_UNDEFINED = [
    "bg-card", "bg-surface",
    "accent-2", "accent-3", "aurora-opacity", "border-warning", "chart-5", "grid-line",
    "offer-grid", "offer-line", "offer-text", "on-accent", "page-bg", "r",
  ];

  it("only uses variables that are defined somewhere", () => {
    const defined = new Set([...globals.matchAll(/--([a-z0-9-]+)\s*:/gi)].map((m) => m[1]));
    const unknown = new Map<string, string[]>();
    for (const file of files) {
      const src = readFileSync(file, "utf8");
      // variables a component sets itself (style={{ "--row-bg": ... }}) count as defined
      for (const m of src.matchAll(/["'`]--([a-z0-9-]+)["'`]?\s*:/gi)) defined.add(m[1]);
      for (const m of src.matchAll(/var\(--([a-z0-9-]+)(\s*,)?/gi)) {
        if (defined.has(m[1]) || /^font-/.test(m[1])) continue; // --font-* come from next/font
        unknown.set(m[1], [...(unknown.get(m[1]) ?? []), `${norm(file)}${m[2] ? " (with fallback)" : " (NO fallback)"}`]);
      }
    }
    const undefinedNames = [...unknown.keys()].sort();
    // optional hooks must always carry a fallback
    for (const name of OPTIONAL_HOOKS) {
      for (const use of unknown.get(name) ?? []) expect(use, `--${name}`).toContain("(with fallback)");
    }
    expect(undefinedNames.filter((n) => !OPTIONAL_HOOKS.has(n))).toEqual([...KNOWN_UNDEFINED].sort());
  });

  it("never builds a colour by gluing a hex alpha onto a variable", () => {
    const bad: string[] = [];
    for (const file of files) {
      readFileSync(file, "utf8").split("\n").forEach((line, i) => {
        if (/\$\{[^{}]+\}[0-9a-fA-F]{2}(?![0-9a-zA-Z])/.test(line) && /(color|background|border|shadow|fill|stroke)/i.test(line)) bad.push(`${norm(file)}:${i + 1}`);
        if (/var\(--[a-z0-9-]+\)[0-9a-fA-F]{2}\b/.test(line)) bad.push(`${norm(file)}:${i + 1}`);
      });
    }
    expect(bad).toEqual([]);
  });

  // The baseline above holds 82 colours the tool could convert; the number may only go down.
  const CONVERTIBLE_BASELINE = 82;

  it("the conversion tool has no more to do than the known baseline", () => {
    const out = execFileSync(process.execPath, ["scripts/theme/tokenize.mjs"], { encoding: "utf8" });
    const left = Number(/dry run: (\d+) colours -> variables/.exec(out)?.[1]);
    expect(left).toBeLessThanOrEqual(CONVERTIBLE_BASELINE);
    expect(out).toContain("0 glued-on alpha suffixes");
  });
});
