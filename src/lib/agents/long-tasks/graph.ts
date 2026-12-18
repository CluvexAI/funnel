// The LangGraph for one long task:   make_plan  →  do_step (once per step, looping)  →  write_answer
// LangGraph writes a checkpoint after every node (through StoreCheckpointSaver), so the work is saved step by step. Before each node a guard runs:
// it renews the worker's lease, and stops the graph, between nodes and never in the middle of one, when the task was paused or cancelled, when
// another worker took it, or when this tick's time is used up. Nothing finished is lost by stopping there; the next worker continues from the checkpoint.

import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import { MAX_PLAN_STEPS, MAX_RESULT_CHARS } from "./types";

export interface ModelAnswer { text: string; tokensIn: number; tokensOut: number; costUsd: number }
export type ModelFn = (user: string, o?: { maxTokens?: number }) => Promise<ModelAnswer>;

/** Thrown by the guard to end a worker's turn without it counting as a failure. */
export class TurnOver extends Error {
  constructor(readonly why: "lost" | "time" | "deadline") { super(why === "lost" ? "The task is no longer this worker's." : why === "deadline" ? "The task ran past its time limit." : "This turn's time is used up."); }
}

export interface GraphHooks {
  model: ModelFn;
  /** Renews the lease; false when the task was paused, cancelled or taken. */
  guard: () => boolean;
  timeLeft: () => boolean;
  /** True once the whole task is past its time limit. */
  expired: () => boolean;
  /** Tells the tool gate which step this is ("plan", "step-2", "answer"). */
  enter: (label: string) => void;
  onPlan: (titles: string[]) => void;
  onStep: (index: number, result: string, u: ModelAnswer) => void;
  onUsage: (u: ModelAnswer) => void;
}

const State = Annotation.Root({
  goal: Annotation<string>(),
  plan: Annotation<string[]>(),
  index: Annotation<number>(),
  notes: Annotation<string[]>(),
  final: Annotation<string>(),
});
type S = typeof State.State;

/** The model's plan as a list of step titles. It is asked for a JSON array; anything else falls back to one step: the goal itself. */
export function parsePlan(text: string, goal: string): string[] {
  const m = text.match(/\[[\s\S]*\]/);
  if (m) {
    try {
      const arr = JSON.parse(m[0]) as unknown;
      if (Array.isArray(arr)) {
        const steps = arr.map((x) => (typeof x === "string" ? x : x && typeof x === "object" && typeof (x as { title?: unknown }).title === "string" ? (x as { title: string }).title : "")).map((x) => x.replace(/\s+/g, " ").trim().slice(0, 200)).filter(Boolean).slice(0, MAX_PLAN_STEPS);
        if (steps.length) return steps;
      }
    } catch { /* not JSON: use the fallback */ }
  }
  return [goal.replace(/\s+/g, " ").trim().slice(0, 200)];
}

const brief = (notes: string[]): string => notes.map((n, i) => `Step ${i + 1} result:\n${n.slice(0, 1200)}`).join("\n\n");

export function buildGraph(h: GraphHooks, saver: BaseCheckpointSaver) {
  const check = (label: string): void => { if (!h.guard()) throw new TurnOver("lost"); if (h.expired()) throw new TurnOver("deadline"); if (!h.timeLeft()) throw new TurnOver("time"); h.enter(label); };

  return new StateGraph(State)
    .addNode("make_plan", async (s: S) => {
      check("plan");
      // A plan the checkpoint already holds is never made again.
      if (s.plan?.length) return {};
      const a = await h.model(
        `Goal:\n${s.goal}\n\nBreak this goal into at most ${MAX_PLAN_STEPS} short, ordered steps that you can do one at a time. Reply with only a JSON array of step titles, for example ["Find the pages","Compare prices","Write the summary"].`,
        { maxTokens: 700 },
      );
      h.onUsage(a);
      const plan = parsePlan(a.text, s.goal);
      h.onPlan(plan);
      return { plan, index: 0, notes: [] };
    })
    .addNode("do_step", async (s: S) => {
      const i = s.index;
      check(`step-${i + 1}`);
      const a = await h.model(
        `Overall goal:\n${s.goal}\n\nThe plan:\n${s.plan.map((t, j) => `${j + 1}. ${t}`).join("\n")}\n\n${s.notes.length ? `What is done so far:\n${brief(s.notes)}\n\n` : ""}Now do step ${i + 1} of ${s.plan.length}: ${s.plan[i]}\nUse your tools if the step needs them. Reply with the result of this step only.`,
      );
      const result = a.text.trim() || "(no text)";
      h.onStep(i, result, a);
      return { notes: [...s.notes, result], index: i + 1 };
    })
    .addNode("write_answer", async (s: S) => {
      check("answer");
      const a = await h.model(
        `Overall goal:\n${s.goal}\n\nEvery step is done:\n${brief(s.notes)}\n\nWrite the final answer to the goal, using the results above. Keep it complete and clear.`,
        { maxTokens: 1500 },
      );
      h.onUsage(a);
      return { final: a.text.trim().slice(0, MAX_RESULT_CHARS) || s.notes[s.notes.length - 1] || "" };
    })
    .addEdge(START, "make_plan")
    .addEdge("make_plan", "do_step")
    .addConditionalEdges("do_step", (s: S) => (s.index < s.plan.length ? "do_step" : "write_answer"), ["do_step", "write_answer"])
    .addEdge("write_answer", END)
    .compile({ checkpointer: saver });
}
