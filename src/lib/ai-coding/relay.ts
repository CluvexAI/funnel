// Passes a run's progress from the runner to the browser, one JSON event per line, and settles the credits when it ends.
//  - Only well-formed events are forwarded; anything else from the runner is dropped.
//  - The runner's own "done" is held back. The browser gets one final "done" after billing, with the credits used. The
//    dollar cost and the runner's usage detail stay on the server (they are the platform's margin, not the reseller's).
//  - A run that ends without a "done" (the caller left, the runner dropped) keeps the minimum charge if it had started
//    working, and is refunded in full if it had not.

import { creditsPerUsd, MIN_RUN_CREDITS, settleRun, type RunHold } from "./usage";
import { recordRun, setSession, type SubagentUse } from "./store";

type Hold = Extract<RunHold, { ok: true }>;
export interface RelayOptions { upstream: Response; hold: Hold; projectId: string; userId: string | null; startedAt: number }

interface RunnerEvent { type: string; [key: string]: unknown }
const FORWARD = new Set(["queued", "session", "text", "tool", "changes", "storage", "error"]);
const AGENT_NAME = /^[a-z][a-z0-9-]{0,39}$/;

/** A step done by a subagent carries its name; anything that is not a plain agent name is dropped. */
function tagged(event: RunnerEvent): RunnerEvent {
  if (!("agent" in event)) return event;
  const { agent, ...rest } = event;
  return typeof agent === "string" && AGENT_NAME.test(agent) ? event : rest as RunnerEvent;
}

export function relayRun({ upstream, hold, projectId, userId, startedAt }: RelayOptions): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const emit = (event: object) => {
        if (closed) return;
        try { controller.enqueue(enc.encode(`${JSON.stringify(event)}\n`)); } catch { closed = true; }
      };

      let sessionId: string | undefined;
      let finished: RunnerEvent | null = null;
      let worked = false;
      let note = "";
      const used = new Map<string, SubagentUse>();

      const handle = (line: string) => {
        let event: RunnerEvent;
        try { event = JSON.parse(line) as RunnerEvent; } catch { return; }
        if (!event || typeof event.type !== "string") return;
        if (typeof event.sessionId === "string") sessionId = event.sessionId;
        if (event.type === "text" || event.type === "tool") worked = true;
        if (event.type === "error" && typeof event.message === "string") note = event.message;
        if (event.type === "done") { finished = event; return; }
        if (event.type === "subagent") {
          // The browser learns that a subagent finished; its token use is kept for the admin only.
          const name = typeof event.name === "string" && AGENT_NAME.test(event.name) ? event.name : "";
          if (!name) return;
          const u = used.get(name) ?? { name, tokens: 0, toolUses: 0 };
          u.tokens += Number(event.tokens) || 0;
          u.toolUses += Number(event.toolUses) || 0;
          used.set(name, u);
          emit({ type: "subagent", name, status: event.status === "completed" ? "completed" : "stopped" });
          return;
        }
        if (FORWARD.has(event.type)) emit(tagged(event));
      };

      try {
        const reader = upstream.body!.getReader();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += dec.decode(value, { stream: true });
          let at: number;
          while ((at = buffer.indexOf("\n")) >= 0) {
            handle(buffer.slice(0, at));
            buffer = buffer.slice(at + 1);
          }
        }
        if (buffer.trim()) handle(buffer);
      } catch {
        /* the caller left or the runner dropped: settle below */
      }

      const end = finished as RunnerEvent | null;
      const ok = end?.ok === true;
      const costUsd = end ? Number(end.costUsd) || 0 : worked ? MIN_RUN_CREDITS / creditsPerUsd() : 0;
      const credits = settleRun(hold, { ok, costUsd });
      const usage = (end?.usage ?? {}) as { inputTokens?: number; outputTokens?: number };
      const endedAt = Date.now();

      try {
        if (ok && sessionId) setSession(projectId, sessionId);
        if (credits > 0 || costUsd > 0 || ok) {
          recordRun({
            id: `run_${endedAt.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
            projectId,
            userId: userId ?? "owner",
            startedAt,
            endedAt,
            ok,
            costUsd,
            credits,
            inputTokens: Number(usage.inputTokens) || 0,
            outputTokens: Number(usage.outputTokens) || 0,
            note,
            subagents: [...used.values()],
          });
        }
      } catch {
        /* the run is over and billed; a store hiccup must not turn it into an error */
      }

      emit({
        type: "done",
        ok,
        result: typeof end?.result === "string" ? end.result : "The run stopped before it finished.",
        sessionId: ok ? sessionId : undefined,
        turns: Number(end?.turns) || 0,
        credits,
        metered: hold.ws !== null,
      });
      closed = true;
      try { controller.close(); } catch { /* already closed */ }
    },
  });
}
