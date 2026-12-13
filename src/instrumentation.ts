// Runs once when the Next.js server starts: load the InsForge-backed documents into memory so the
// synchronous store modules (lib/*/store.ts) can serve requests immediately.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { hydrateDocs } = await import("./lib/insforge/doc-store");
  await hydrateDocs();
  // AI Meeting: send the bot into scheduled meetings when they are due (every 30 seconds).
  const { startMeetingScheduler } = await import("./lib/ai-meeting/scheduler");
  startMeetingScheduler();
}
