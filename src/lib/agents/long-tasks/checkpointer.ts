// LangGraph checkpoint saver that keeps its state in the InsForge document store (long-tasks/store.ts), one blob per task.
// It is LangGraph's own MemorySaver (so the checkpoint rules are LangGraph's, not ours) with two additions:
//   • after every checkpoint or pending write, the task's state is written to the store, so it survives a restart;
//   • when it is created for a task, it loads what the store has, so the graph continues from the last checkpoint instead of starting over.
// Only the newest CHECKPOINTS_KEPT checkpoints of a task are kept.

import { MemorySaver } from "@langchain/langgraph";
import type { RunnableConfig } from "@langchain/core/runnables";
import { CHECKPOINTS_KEPT } from "./types";
import { readCheckpoints, writeCheckpoints } from "./store";

const enc = (v: unknown): unknown => {
  if (v instanceof Uint8Array) return { $b64: Buffer.from(v).toString("base64") };
  if (Array.isArray(v)) return v.map(enc);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)]));
  return v;
};
const dec = (v: unknown): unknown => {
  if (v && typeof v === "object" && !Array.isArray(v) && typeof (v as { $b64?: unknown }).$b64 === "string") return new Uint8Array(Buffer.from((v as { $b64: string }).$b64, "base64"));
  if (Array.isArray(v)) return v.map(dec);
  if (v && typeof v === "object") { const o = Object.create(null) as Record<string, unknown>; for (const [k, x] of Object.entries(v)) o[k] = dec(x); return o; }
  return v;
};

export class StoreCheckpointSaver extends MemorySaver {
  constructor(private readonly taskId: string) {
    super();
    const saved = readCheckpoints(taskId);
    if (saved) {
      this.storage = dec(saved.storage) as typeof this.storage;
      this.writes = dec(saved.writes) as typeof this.writes;
    }
  }

  /** True when the store already holds a checkpoint for this task: the graph has run before and must be resumed, not started. */
  get hasCheckpoint(): boolean { return Object.keys(this.storage[this.taskId]?.[""] ?? {}).length > 0; }

  private persist(): void {
    const ns = this.storage[this.taskId]?.[""];
    if (ns) {
      const ids = Object.keys(ns).sort();
      for (const id of ids.slice(0, Math.max(0, ids.length - CHECKPOINTS_KEPT))) {
        delete ns[id];
        delete this.writes[JSON.stringify([this.taskId, "", id])];
      }
    }
    writeCheckpoints(this.taskId, { storage: enc(this.storage), writes: enc(this.writes), savedAt: Date.now() });
  }

  override async put(...args: Parameters<MemorySaver["put"]>): Promise<RunnableConfig> {
    const out = await super.put(...args);
    this.persist();
    return out;
  }

  override async putWrites(...args: Parameters<MemorySaver["putWrites"]>): Promise<void> {
    await super.putWrites(...args);
    this.persist();
  }
}
