// The Output option of each agent: off by default, per agent, saved as a file after a finished run, downloadable, capped.

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agent-outputs-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.AGENT_OUTPUTS_STORE_PATH = path.join(dir, "outputs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");

const o = await import("../outputs");
const store = await import("../store");
const files = await import("../output-store");
const runtime = await import("../runtime");
const { AGENT_SEEDS } = await import("../defs");

const admin = { id: "a1", email: "admin@example.com" };
const A = "ai-ads-create-ad";
const B = "ai-ads-promote";
const run = (output: string, extra: Partial<Parameters<typeof o.buildOutput>[1]> = {}) => ({ slug: A, agentName: "Create ad", runId: "run_1", at: Date.UTC(2026, 11, 8, 10, 30, 5), input: "Make an ad", output, ...extra });
const spec = (format: Parameters<typeof o.fileNameFor>[0]["format"], includeInput = false) => ({ format, name: o.DEFAULT_NAME, includeInput });

describe("the option itself", () => {
  it("is off for every agent until the admin switches it on", () => {
    for (const s of AGENT_SEEDS) expect(store.getOutputSpec(s.slug).enabled, s.slug).toBe(false);
    expect(o.defaultOutputSpec("ai-video-maker").format).toBe("media");
    expect(o.defaultOutputSpec("ai-ads-create-ad").format).toBe("md");
  });
  it("is saved per agent, versioned and cleaned", () => {
    const r = store.setOutputSpec(A, { enabled: true, format: "pdf", name: "../ad {date}", keep: 9999, includeInput: true }, admin);
    expect(r.ok && r.output).toMatchObject({ enabled: true, format: "pdf", keep: o.MAX_KEEP, includeInput: true, version: 1 });
    expect(r.ok && r.output.name).not.toContain("/");
    expect(store.getOutputSpec(B).enabled).toBe(false);
    const bad = store.setOutputSpec(A, { format: "exe" }, admin);
    expect(bad.ok && bad.output.format).toBe("pdf");
    expect(store.setOutputSpec("nope", {}, admin)).toMatchObject({ ok: false, status: 404 });
  });
});

describe("the files", () => {
  it("names the file from the template", () => {
    expect(o.fileNameFor({ name: "{agent}-{date}-{time}", format: "csv" }, A, Date.UTC(2026, 11, 8, 10, 30, 5))).toBe("ai-ads-create-ad-2026-12-08-103005.csv");
  });
  it("makes text, markdown, html and json", () => {
    expect(o.buildOutput(spec("txt"), run("Hello"))?.text).toBe("Hello");
    expect(o.buildOutput(spec("txt", true), run("Hello"))?.text).toBe("Asked: Make an ad\n\nHello");
    expect(o.buildOutput(spec("md"), run("Hello"))?.text).toContain("# Create ad");
    const html = o.buildOutput(spec("html"), run("<script>alert(1)</script>"))?.text ?? "";
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(JSON.parse(o.buildOutput(spec("json"), run("```json\n{\"a\":1}\n```"))?.text ?? "")).toEqual({ a: 1 });
    expect(JSON.parse(o.buildOutput(spec("json"), run("plain words"))?.text ?? "")).toEqual({ output: "plain words" });
  });
  it("makes a csv from a JSON list and neutralises formulas", () => {
    const csv = o.toCsv('[{"headline":"Save, today","cta":"=HYPERLINK(1)"},{"headline":"B","extra":2}]');
    expect(csv.split("\r\n")[0]).toBe("headline,cta,extra");
    expect(csv).toContain('"Save, today"');
    expect(csv).toContain("'=HYPERLINK(1)");
    expect(o.toCsv("a\nb")).toBe("output\r\na\r\nb");
  });
  it("makes a valid multi-page PDF", () => {
    const out = o.buildOutput(spec("pdf"), run(Array.from({ length: 120 }, (_, i) => `Line ${i} with (brackets) and \ slashes`).join("\n")));
    const pdf = Buffer.from(out?.b64 ?? "", "base64").toString("latin1");
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(pdf.match(/\/Type \/Page /g)?.length).toBeGreaterThanOrEqual(3);
    // every xref offset points at "N 0 obj"
    const start = Number(/startxref\n(\d+)/.exec(pdf)?.[1]);
    const rows = pdf.slice(start).split("\n").slice(3).filter((l) => /^\d{10} 00000 n/.test(l));
    rows.forEach((l, i) => expect(pdf.slice(Number(l.slice(0, 10)), Number(l.slice(0, 10)) + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
  });
  it("lists the media links, and saves nothing when there are none", () => {
    const text = 'Done. {"image":"https://cdn.example.com/a/b.PNG?x=1","video":"https://cdn.example.com/v.mp4"} see https://example.com/page and https://cdn.example.com/a/b.PNG?x=1.';
    expect(o.findMedia(text)).toEqual([{ url: "https://cdn.example.com/a/b.PNG?x=1", kind: "image" }, { url: "https://cdn.example.com/v.mp4", kind: "video" }]);
    expect(o.buildOutput(spec("media"), run("no links here"))).toBeNull();
    expect(o.buildOutput(spec("txt"), run("   "))).toBeNull();
  });
});

describe("saving after a run", () => {
  it("keeps a file only for an agent whose option is on, only for a finished normal run", () => {
    const info = { input: "q", output: "A good answer", ok: true, engine: "claude" as const };
    runtime.recordAgentRun(B, info);
    expect(files.listOutputs(B)).toHaveLength(0);
    runtime.recordAgentRun(A, { ...info, ok: false });
    runtime.recordAgentRun(A, { ...info, source: "test" });
    expect(files.listOutputs(A)).toHaveLength(0);
    runtime.recordAgentRun(A, info);
    const list = files.listOutputs(A);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ format: "pdf", mime: "application/pdf", agent: A });
    expect(files.getOutput(B, list[0].id)).toBeNull();
    expect(files.getOutput(A, list[0].id)?.b64).toBeTruthy();
  });
  it("keeps only the newest N, and can delete and clear", () => {
    store.setOutputSpec(A, { enabled: true, format: "txt", keep: 2 }, admin);
    files.clearOutputs(A);
    for (let i = 0; i < 4; i++) runtime.recordAgentRun(A, { input: "q", output: `answer ${i}`, ok: true, engine: "claude" });
    const list = files.listOutputs(A);
    expect(list).toHaveLength(2);
    expect(files.getOutput(A, list[0].id)?.text).toMatch(/answer [23]/);
    expect(files.deleteOutput(A, list[0].id)).toBe(true);
    expect(files.deleteOutput(A, list[0].id)).toBe(false);
    expect(files.clearOutputs(A)).toBe(1);
  });
});

describe("uploads", () => {
  const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
  it("checks the name, type, size and first bytes", () => {
    expect(o.validateUpload("../../report final.PDF", pdf)).toEqual({ ok: true, name: "report final.PDF", mime: "application/pdf" });
    expect(o.validateUpload("run.exe", pdf)).toMatchObject({ ok: false, status: 400 });
    expect(o.validateUpload("fake.pdf", new Uint8Array([1, 2, 3]))).toMatchObject({ ok: false });
    expect(o.validateUpload("empty.txt", new Uint8Array())).toMatchObject({ ok: false });
    expect(o.validateUpload("big.mp4", new Uint8Array(o.MAX_UPLOAD_BYTES + 1))).toMatchObject({ ok: false, status: 413 });
    expect(o.validateUpload("page.html", new TextEncoder().encode("<p>x</p>"))).toMatchObject({ ok: true, mime: "text/html; charset=utf-8" });
  });
  it("keeps an upload per agent, outside the 'keep the latest' limit", () => {
    files.clearOutputs(A);
    const up = files.saveUpload(A, { name: "brief.pdf", mime: "application/pdf", bytes: pdf }, "admin@example.com");
    expect(up.ok && up.file).toMatchObject({ format: "upload", name: "brief.pdf", by: "admin@example.com", size: pdf.length });
    store.setOutputSpec(A, { enabled: true, format: "txt", keep: 1 }, admin);
    for (let i = 0; i < 3; i++) runtime.recordAgentRun(A, { input: "q", output: `answer ${i}`, ok: true, engine: "claude" });
    const list = files.listOutputs(A);
    expect(list.filter((f) => f.format === "upload")).toHaveLength(1);
    expect(list.filter((f) => f.format !== "upload")).toHaveLength(1);
    const id = list.find((f) => f.format === "upload")!.id;
    expect(files.getOutput(B, id)).toBeNull();
    expect(Buffer.from(files.getOutput(A, id)?.b64 ?? "", "base64")).toEqual(Buffer.from(pdf));
  });
});
