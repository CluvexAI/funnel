// Is the AI Coding Agent switched on and reachable, and what does a run cost this workspace? No secrets, no addresses.

import { connection } from "next/server";
import { done } from "@/lib/auth/http";
import { creditsFor } from "@/lib/credits/meter";
import { aiCodingEnabled, runnerConfig } from "@/lib/ai-coding/config";
import { runnerStatus } from "@/lib/ai-coding/runner";
import { ensureRunner } from "@/lib/ai-coding/supervisor";
import { githubConfig } from "@/lib/ai-coding/github";
import { previewOrigin } from "@/lib/ai-coding/live-preview";
import { MAX_PROJECTS } from "@/lib/ai-coding/store";
import { getPolicy } from "@/lib/ruflo/policy";
import { ACTION, creditsPerUsd } from "@/lib/ai-coding/usage";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

export const GET = ownerRoute(async () => {
  await connection();
  const enabled = aiCodingEnabled();
  const configured = !!runnerConfig();
  const runner = enabled && configured ? await runnerStatus() : { up: false };
  // Down on this computer: start it now (once). The page asks again in a few seconds. The reason stays in the server log, never in the reply.
  const start = enabled && configured && !runner.up ? await ensureRunner() : null;
  const money = creditsFor(currentWorkspace(), ACTION);
  return done({
    enabled,
    configured,
    ready: enabled && configured && runner.up,
    runner: runner.up ? "up" : start?.state === "starting" ? "starting" : enabled && configured ? "down" : undefined,
    queued: runner.up ? runner.queued ?? 0 : 0,
    models: getPolicy().models, // the models a run may use (the first is the default)
    pricePerRun: money.price,
    creditsPerDollar: creditsPerUsd(),
    balance: money.credits, // null for the agency: not metered
    maxProjects: MAX_PROJECTS,
    // Optional extras, each off until the admin switches it on AND the server is set up for it
    livePreview: enabled && getPolicy().livePreview && previewOrigin() !== null,
    github: enabled && getPolicy().github && githubConfig() !== null,
    userMcp: enabled && getPolicy().userMcp,
    // Commands in a sandbox: the admin switched them on AND the runner has Docker ready
    commands: enabled && getPolicy().commands && runner.up && runner.sandbox === "ready",
  });
}, ["admin", "reseller"]);
