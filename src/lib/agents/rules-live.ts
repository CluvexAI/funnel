// The rules the Ads agents (Sales / ROAS employee, ad image, niche rules) run on, from their published versions. Server side.
// The browser gets the same numbers from GET /api/ai-ads/agent-rules; the server uses them for Create Ad's built-in fallback.

import { applyAdAgentRules, imageRulesFrom, nicheRulesFrom, type AdAgentRules } from "@/components/ai-ads/agent-rules";
import { liveParams } from "./params-live";

export function liveAdRules(): AdAgentRules {
  const e = liveParams("ai-employee-roas");
  return applyAdAgentRules({
    employee: { minSpend: e.min_spend, minClicks: e.min_clicks, scaleAt: e.scale_at, pauseAt: e.pause_at, maxStepPct: e.max_scale_step_pct },
    image: imageRulesFrom(liveParams("ai-ads-image")),
    niche: nicheRulesFrom(liveParams("ads-niche-agent")),
  });
}
