// The AI Sales Agent's rules from the Agent Configuration Center, on the server: its published parameters, the banned terms from its
// Guardrails tab, the tier set for "send a message", and whether the agent (or every agent) is paused. When the center is off or the
// store fails, the defaults come back and the agent behaves as it always has.

import { salesRulesFrom, type SalesRules, type SendTier } from "@/components/pipeline/center-rules";
import { liveParams } from "./params-live";
import { runtimeEnabled } from "./runtime";
import { getAgent, getGuardrails, getTiers, masterPaused } from "./store";

export const SALES_SLUG = "ai-sales-agent";

export function liveSalesRules(): SalesRules {
  const params = liveParams(SALES_SLUG);
  if (!runtimeEnabled()) return salesRulesFrom(params);
  try {
    const agent = getAgent(SALES_SLUG);
    if (!agent) return salesRulesFrom(params);
    const tier = (getTiers(SALES_SLUG).send_message?.tier ?? "automate") as SendTier;
    return salesRulesFrom(params, { paused: agent.status === "paused" || masterPaused(), bannedTerms: getGuardrails(SALES_SLUG).bannedTerms, sendTier: tier });
  } catch {
    return salesRulesFrom(params);
  }
}
