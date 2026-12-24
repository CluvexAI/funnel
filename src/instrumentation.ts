// Runs once when the Next.js server starts: load the InsForge-backed documents into memory so the
// synchronous store modules (lib/*/store.ts) can serve requests immediately.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { hydrateDocs } = await import("./lib/insforge/doc-store");
  await hydrateDocs();
  // AI Meeting: send the bot into scheduled meetings when they are due (every 30 seconds).
  const { startMeetingScheduler } = await import("./lib/ai-meeting/scheduler");
  startMeetingScheduler();
  // AI agents: background workers for long-running tasks (the queue lives in the document store; a task a stopped worker held is taken over by another).
  const { startWorkerPool } = await import("./lib/agents/long-tasks/pool");
  startWorkerPool();
  // AI agents: wake on a heartbeat or an application event, decide whether it is worth their attention, and queue the work.
  const { startProactivityScheduler } = await import("./lib/agents/proactivity/scheduler");
  startProactivityScheduler();
  // AI Coding Agent: its runner (Ruflo's coding agent) starts with Cluvex and starts again if it ever stops (only when the tool is switched on and set up).
  const { startRunnerKeepAlive } = await import("./lib/ai-coding/supervisor");
  startRunnerKeepAlive();
}
