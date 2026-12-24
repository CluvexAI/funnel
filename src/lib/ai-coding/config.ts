// AI Coding Agent settings, read from the environment (never hardcoded, never sent to the browser).
//   AI_CODING_ENABLED=1            the tool is on; without it every route says it is switched off
//   CODING_RUNNER_URL              where the Ruflo coding runner listens, e.g. http://127.0.0.1:3002
//   CODING_RUNNER_TOKEN            shared service token (16+ characters)
//   CODING_RUNNER_SECRET           signs each request's tenant assertion (32+ characters)

export const aiCodingEnabled = (): boolean => process.env.AI_CODING_ENABLED === "1";

export interface RunnerConfig { url: string; token: string; secret: string }

/** The runner's address and secrets, or null when they are missing or malformed. */
export function runnerConfig(): RunnerConfig | null {
  const url = (process.env.CODING_RUNNER_URL ?? "").trim().replace(/\/+$/, "");
  const token = process.env.CODING_RUNNER_TOKEN ?? "";
  const secret = process.env.CODING_RUNNER_SECRET ?? "";
  if (!url || token.length < 16 || secret.length < 32) return null;
  try {
    if (!/^https?:$/.test(new URL(url).protocol)) return null;
  } catch {
    return null;
  }
  return { url, token, secret };
}

/** Why the tool cannot run right now, in words for the person using it; null when it can. */
export function unavailableReason(): string | null {
  if (!aiCodingEnabled()) return "The AI Coding Agent is switched off.";
  if (!runnerConfig()) return "The AI Coding Agent is not set up yet. Ask your admin to connect the coding runner.";
  return null;
}
