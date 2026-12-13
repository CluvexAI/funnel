// AI Meeting's own timer: every 30 seconds it sends the bot into scheduled meetings that are due (and keeps live ones billed and refreshed),
// in every workspace. The platform cron (/api/cron/tick) does the same job once a minute when something calls it; this makes
// scheduled meetings work without it, for example on a single server. Safe to overlap: joining is guarded per meeting.
// Turn off with AI_MEETING_SCHEDULER=0. Server only.

import { allWorkspaces, runInWorkspace } from "@/lib/workspace-context";
import { heldKind } from "@/lib/admin/access";
import { tickMeetings } from "@/lib/ai-meeting/store";

const EVERY_MS = 30_000;
const KEY = Symbol.for("cluvex.aiMeetingScheduler");
type Slot = { timer?: ReturnType<typeof setInterval>; running: boolean };
const slot = (): Slot => { const g = globalThis as unknown as Record<symbol, Slot | undefined>; return (g[KEY] ??= { running: false }); };

/** One pass over every workspace that is not held (paused or blocked). */
export async function tickAllMeetings(now = Date.now()): Promise<{ joined: number; billed: number; stopped: number; refreshed: number }> {
  const t = { joined: 0, billed: 0, stopped: 0, refreshed: 0 };
  for (const ws of allWorkspaces()) {
    if (heldKind(ws)) continue;
    try {
      const r = await runInWorkspace(ws, () => tickMeetings(now));
      t.joined += r.joined; t.billed += r.billed; t.stopped += r.stopped; t.refreshed += r.refreshed;
    } catch { /* one workspace failing never stops the others */ }
  }
  return t;
}

export function startMeetingScheduler(): void {
  if (process.env.AI_MEETING_SCHEDULER === "0") return;
  const s = slot();
  if (s.timer) return;
  s.timer = setInterval(() => {
    if (s.running) return;
    s.running = true;
    void tickAllMeetings().catch(() => undefined).finally(() => { s.running = false; });
  }, EVERY_MS);
  s.timer.unref?.();
}
