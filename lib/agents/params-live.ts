// The live parameters of a rules-based agent, read on the server from its published version. When the center is off, the agent is
// paused, or anything fails, the defaults come back, so behaviour never depends on the store being reachable.

import { resolveParams, type ParamValue } from "./params";
import { runtimeEnabled } from "./runtime";
import { getAgent, liveVersion, masterPaused } from "./store";

export function liveParams(slug: string): Record<string, ParamValue> {
  if (!runtimeEnabled()) return resolveParams(slug, null);
  try {
    const agent = getAgent(slug);
    if (!agent || agent.status === "paused" || masterPaused()) return resolveParams(slug, null);
    const v = liveVersion(slug);
    // The seeded version carries today's values already; reading it is the same as the defaults.
    return resolveParams(slug, v?.params ?? null);
  } catch {
    return resolveParams(slug, null);
  }
}
