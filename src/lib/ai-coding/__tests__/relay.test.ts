// What the browser sees of a run: only well-formed events, one final "done" with credits (never dollars or token detail),
// and the right bill when the runner ends the run, drops it, or never started it.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RunHold } from "../usage";

let relay: typeof import("../relay");
let store: typeof import("../store");

beforeEach(async () => {
  vi.resetModules();
  process.env.AI_CODING_STORE_PATH = path.join(mkdtempSync(path.join(tmpdir(), "ai-coding-relay-")), "store.json");
  delete process.env.AI_CODING_CREDITS_PER_USD;
  store = await import("../store");
  relay = await import("../relay");
});

const agency: Extract<RunHold, { ok: true }> = { ok: true, ws: null, key: null, held: 0, budgetUsd: 0.67 };

// A dropped connection delivers what it had already sent, then fails: error() right after enqueue() would discard the data.
const upstream = (lines: string[], opts: { dropAfter?: boolean } = {}) => {
  let sent = false;
  return new Response(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        if (!sent) {
          sent = true;
          // The runner ends every event with a newline, so a drop never cuts one in half here
          controller.enqueue(new TextEncoder().encode(lines.join("\n") + "\n"));
          if (!opts.dropAfter) controller.close();
        } else {
          controller.error(new Error("connection dropped"));
        }
      },
    }),
  );
};

const events = async (stream: ReadableStream<Uint8Array>) => {
  const text = await new Response(stream).text();
  return text.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
};

const project = () => {
  const c = store.createProject({ name: "Site" });
  if (!c.ok) throw new Error(c.error);
  return c.project;
};

const line = (o: object) => JSON.stringify(o);

describe("relayRun", () => {
  it("passes progress on, then one done with credits and without dollars or token detail", async () => {
    const p = project();
    const out = await events(relay.relayRun({
      hold: agency, projectId: p.id, userId: "u1", startedAt: Date.now(),
      upstream: upstream([
        line({ type: "queued", position: 1 }),
        line({ type: "session", sessionId: "s-1" }),
        line({ type: "text", text: "Building it." }),
        line({ type: "tool", name: "Write", input: { file_path: "index.html" } }),
        line({ type: "changes", files: [{ path: "index.html", before: "", after: "<h1>" }] }),
        line({ type: "done", ok: true, sessionId: "s-1", result: "All done", costUsd: 0.2, turns: 3, usage: { inputTokens: 900, outputTokens: 80 } }),
        line({ type: "storage", bytes: 10, files: 1, over: false }),
      ]),
    }));
    expect(out.map((e) => e.type)).toEqual(["queued", "session", "text", "tool", "changes", "storage", "done"]);
    const done = out.at(-1)!;
    expect(done).toMatchObject({ type: "done", ok: true, result: "All done", sessionId: "s-1", turns: 3, credits: 12, metered: false });
    expect(JSON.stringify(out)).not.toMatch(/costUsd|inputTokens|outputTokens|usage/);

    expect(store.getProject(p.id)).toMatchObject({ runs: 1, credits: 12, sessionId: "s-1" });
    expect(store.runsOf(p.id)[0]).toMatchObject({ ok: true, credits: 12, inputTokens: 900, outputTokens: 80, userId: "u1" });
  });

  it("drops anything that is not a well-formed known event", async () => {
    const p = project();
    const out = await events(relay.relayRun({
      hold: agency, projectId: p.id, userId: null, startedAt: Date.now(),
      upstream: upstream([
        "not json at all", line({ nothing: true }), line({ type: "secret-debug", token: "t" }), line({ type: 5 }),
        line({ type: "text", text: "ok" }),
        line({ type: "done", ok: true, result: "r", costUsd: 0, turns: 1, usage: {} }),
      ]),
    }));
    expect(out.map((e) => e.type)).toEqual(["text", "done"]);
    expect(JSON.stringify(out)).not.toContain("secret-debug");
  });

  it("keeps the old conversation when a run fails, and says why", async () => {
    const p = project();
    store.setSession(p.id, "old-session");
    const out = await events(relay.relayRun({
      hold: agency, projectId: p.id, userId: "u1", startedAt: Date.now(),
      upstream: upstream([
        line({ type: "session", sessionId: "new-session" }),
        line({ type: "error", message: "The time limit for one task was reached" }),
        line({ type: "done", ok: false, sessionId: "new-session", result: "ran out of turns", costUsd: 0.1, turns: 25, usage: {} }),
      ]),
    }));
    expect(out.at(-1)).toMatchObject({ type: "done", ok: false, result: "ran out of turns", credits: 6 });
    expect(out.at(-1)!.sessionId).toBeUndefined();
    expect(store.getProject(p.id)?.sessionId).toBe("old-session");
    expect(store.runsOf(p.id)[0].note).toBe("The time limit for one task was reached");
  });

  it("charges the minimum when the runner drops after the agent started working", async () => {
    const p = project();
    const out = await events(relay.relayRun({
      hold: agency, projectId: p.id, userId: "u1", startedAt: Date.now(),
      upstream: upstream([line({ type: "session", sessionId: "s" }), line({ type: "text", text: "Starting…" })], { dropAfter: true }),
    }));
    expect(out.at(-1)).toMatchObject({ type: "done", ok: false, credits: 5, result: "The run stopped before it finished." });
  });

  it("charges nothing, and records nothing, when the run never started", async () => {
    const p = project();
    const out = await events(relay.relayRun({
      hold: agency, projectId: p.id, userId: "u1", startedAt: Date.now(),
      upstream: upstream([line({ type: "queued", position: 2 })], { dropAfter: true }),
    }));
    expect(out.at(-1)).toMatchObject({ type: "done", ok: false, credits: 0 });
    expect(store.getProject(p.id)?.runs).toBe(0);
    expect(store.runsOf(p.id)).toEqual([]);
  });

  it("labels a subagent's steps, tells the browser when it finishes, and keeps its token use for the admin only", async () => {
    const p = project();
    const out = await events(relay.relayRun({
      hold: agency, projectId: p.id, userId: "u1", startedAt: Date.now(),
      upstream: upstream([
        line({ type: "tool", name: "Agent", input: { subagent_type: "reviewer", description: "Check it" } }),
        line({ type: "text", text: "Looks fine.", agent: "reviewer" }),
        line({ type: "tool", name: "Read", input: { file_path: "index.html" }, agent: "../../etc" }),
        line({ type: "subagent", name: "reviewer", status: "completed", tokens: 4321, toolUses: 2, ms: 900 }),
        line({ type: "subagent", name: "Bad Name", status: "completed", tokens: 1, toolUses: 1, ms: 1 }),
        line({ type: "done", ok: true, sessionId: "s-1", result: "ok", costUsd: 0.1, turns: 2, usage: {} }),
      ]),
    }));
    expect(out.map((e) => e.type)).toEqual(["tool", "text", "tool", "subagent", "done"]);
    expect(out[1]).toMatchObject({ agent: "reviewer" });
    expect(out[2]).not.toHaveProperty("agent"); // an odd name is dropped, the step itself still shows
    expect(out[3]).toEqual({ type: "subagent", name: "reviewer", status: "completed" });
    expect(JSON.stringify(out)).not.toMatch(/4321|tokens|toolUses/);
    expect(store.runsOf(p.id)[0].subagents).toEqual([{ name: "reviewer", tokens: 4321, toolUses: 2 }]);
  });
});
