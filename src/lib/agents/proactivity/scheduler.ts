// The agents' own clock: once a minute it wakes the agents whose heartbeat is due and the ones with application events waiting. The platform cron
// (/api/cron/tick) does the same once a minute when something calls it; this makes it work on a single server with nothing calling. Safe to overlap:
// a heartbeat is claimed in the store before it runs, so it never runs twice. Turn off with AGENT_PROACTIVITY=0. Server only.

import { runProactivityTick } from "./wake";
import { runConversationWorker } from "../gateway/worker";

const KEY = Symbol.for("cluvex.agentProactivity");
type Slot = { timer?: ReturnType<typeof setInterval>; running: boolean };
const slot = (): Slot => { const g = globalThis as unknown as Record<symbol, Slot | undefined>; return (g[KEY] ??= { running: false }); };

export function startProactivityScheduler(): void {
  if (process.env.AGENT_PROACTIVITY === "0" || process.env.VITEST || process.env.NODE_ENV === "test") return;
  const s = slot();
  if (s.timer) return;
  s.timer = setInterval(() => {
    if (s.running) return;
    s.running = true;
    void runProactivityTick().then(() => runConversationWorker()).catch(() => undefined).finally(() => { s.running = false; });
  }, 60_000);
  s.timer.unref?.();
}
