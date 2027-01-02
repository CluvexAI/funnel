// Proof, for the admin screen, that an agent is really connected to its own backend code: which files it runs in, whether each one
// exists, whether each one actually calls into the Agent Configuration Center, and what the center controls for it. The check reads the
// source files on the server; nothing here is a label that can drift from the code.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export interface WiringSpec {
  /** The files that make up the agent in the backend. */
  files: string[];
  /** What the Configuration Center controls for it. */
  reads: string[];
}

const PROMPT_READS = ["Role", "Instructions", "Model and token limit", "Guardrails (banned terms, never-do rules)", "Skill and workspace files", "Approval tiers", "Pause switch and spend caps", "Run log"];
const OVERLAY_READS = ["Instructions (added after the built-in prompt)", "Role", "Model and token limit", "Guardrails", "Skill and workspace files", "Approval tiers", "Pause switch and spend caps", "Run log"];

export const WIRING: Record<string, WiringSpec> = {
  "ai-ads-create-ad": { files: ["lib/ai-ads/create-ad-server.ts", "lib/ai-ads/create-ad.ts", "app/api/ai-ads/create-ad/route.ts"], reads: [...PROMPT_READS, "Niche rules for the built-in fallback draft"] },
  "ai-ads-promote": { files: ["lib/ai-ads/promote-server.ts", "lib/ai-ads/promote.ts", "app/api/ai-ads/promote/route.ts"], reads: PROMPT_READS },
  "ai-ads-image": { files: ["components/ai-ads/ad-image.ts", "components/ai-ads/agent-rules.ts", "app/api/ai-ads/agent-rules/route.ts"], reads: ["Headline wrap width and line count", "The five theme colour sets", "Pause switch (back to the original look)"] },
  "ai-audit-agent": { files: ["lib/ai-audit/agent.ts"], reads: OVERLAY_READS },
  "cluvex-assistant": { files: ["lib/assistant/run.ts", "lib/assistant/tools.ts"], reads: OVERLAY_READS },
  "ai-audit-narrative": { files: ["lib/ai-audit/narrative.ts"], reads: OVERLAY_READS },
  "vsl-script": { files: ["lib/vsl/script.ts"], reads: OVERLAY_READS },
  "vsl-outreach": { files: ["lib/vsl/deliver.ts", "lib/vsl/watch.ts", "lib/vsl/optout.ts"], reads: ["Role", "Approval tiers", "Pause switch and spend caps", "Run log"] },
  "vsl-video": { files: ["lib/vsl/video.ts", "lib/vsl/compose.ts", "lib/vsl/capture.ts", "lib/vsl/voice.ts"], reads: ["Role", "Approval tiers", "Pause switch and spend caps", "Run log"] },

  "seo-geo-content-judge": { files: ["lib/seo-geo/ai.ts"], reads: OVERLAY_READS },
  "outreach-writer": { files: ["lib/outreach/writer.ts", "lib/seo-geo/ai.ts"], reads: OVERLAY_READS },
  "outreach-search-lmstudio": { files: ["lib/outreach/lmstudio.ts", "lib/outreach/extras.ts"], reads: [...OVERLAY_READS, "LM Studio server address, temperature and time limit"] },
  "seo-geo-fix-writer": { files: ["lib/seo-geo/ai.ts", "lib/seo-geo/fixes.ts"], reads: OVERLAY_READS },
  "ai-product-agent": { files: ["lib/client-portals/ai-products-server.ts", "lib/client-portals/ai-products.ts", "app/api/p/[slug]/ai-products/route.ts"], reads: OVERLAY_READS },
  "ad-offers-agent": { files: ["lib/client-portals/ad-offers.ts", "app/api/p/[slug]/ad-offers/route.ts", "app/api/p/[slug]/ad-copy/route.ts"], reads: OVERLAY_READS },
  "ai-content-agent": { files: ["lib/client-portals/ai-content.ts", "app/api/p/[slug]/ai-content/route.ts"], reads: OVERLAY_READS },
  "business-profile-inference": { files: ["lib/client-portals/business-profile.ts"], reads: OVERLAY_READS },
  "social-viral-strategist": { files: ["lib/social-ai/employee.ts", "lib/social-ai/ai.ts", "lib/social-ai/rules.ts"], reads: OVERLAY_READS },
  "website-builder-agent": { files: ["lib/websites/agent.ts", "lib/websites/analysis.ts", "app/api/websites/generate/route.ts"], reads: OVERLAY_READS },
  "viral-reel-agent": { files: ["lib/short-reels/agent.ts", "lib/short-reels/moments.ts", "lib/short-reels/pipeline.ts"], reads: OVERLAY_READS },
  "content-studio-video-ai": { files: ["lib/content-studio/video-ai.ts", "app/api/content-studio/[portalId]/video/route.ts"], reads: OVERLAY_READS },
  "ai-video-director": { files: ["lib/ai-video/quick/director.ts", "app/api/ai-video/quick/director/route.ts"], reads: OVERLAY_READS },
  "ai-employee-roas": { files: ["components/ai-ads/employee.ts", "components/ai-ads/employee-view.tsx", "components/ai-ads/agent-rules.ts", "app/api/ai-ads/agent-rules/route.ts"], reads: ["Minimum spend and clicks before judging", "The scale and pause lines", "The largest budget step", "Pause switch (back to the defaults)"] },
  "ai-sales-agent": { files: ["components/pipeline/agent.ts", "components/pipeline/center-rules.ts", "app/api/crm/agent-rules/route.ts"], reads: ["Pause switch: stops every send", "Guardrails > banned terms: added to every message check", "Approval tiers > send a message: needs approval, or never autonomous", "Platform send window for every pipeline", "Defaults a new pipeline's agent starts with"] },
  "icp-persona-writer": { files: ["lib/ideal-persona/generate.ts", "lib/ideal-persona/openai.ts", "lib/ideal-persona/agent-config.ts", "app/api/ideal-persona/route.ts"], reads: OVERLAY_READS },
  "icp-analysis-writer": { files: ["lib/ideal-persona/analysis.ts", "lib/ideal-persona/openai.ts", "lib/ideal-persona/agent-config.ts", "app/api/ideal-persona/[id]/analysis/route.ts"], reads: OVERLAY_READS },
  "icp-report-writer": { files: ["lib/ideal-persona/report.ts", "lib/ideal-persona/agent-config.ts", "app/api/ideal-persona/[id]/analysis/route.ts", "app/api/ideal-persona/[id]/feedback/route.ts", "app/api/ideal-persona/[id]/calendar/route.ts"], reads: OVERLAY_READS },
  "icp-customer-analyst": { files: ["lib/ideal-persona/agent.ts", "lib/ideal-persona/agent-config.ts", "app/api/ideal-persona/agent/route.ts"], reads: OVERLAY_READS },
  "ads-niche-agent": { files: ["components/ai-ads/niches.ts", "components/ai-ads/agent-rules.ts", "app/api/ai-ads/agent-rules/route.ts"], reads: ["Default offer: discount, what is included, button, urgency line", "Default daily budget", "Pause switch (back to the defaults)"] },
};

/** A file counts as connected when it refers to the center's loader, runtime, rules or parameter modules. */
const CONNECTED = /@\/lib\/agents\/|from "\.\/agent-rules"|from "\.\/center-rules"|\/agent-rules|center-rules|rules-live|sales-live|params-live/;

export interface FileCheck { path: string; exists: boolean; connected: boolean }
export interface Wiring { files: FileCheck[]; reads: string[]; allExist: boolean; connectedFiles: number }

export function wiringFor(slug: string, codePath: string): Wiring {
  const spec = WIRING[slug];
  const files = (spec?.files ?? (codePath ? [codePath] : [])).map((p): FileCheck => {
    // Code paths are relative to src/ ("lib/…", "app/…"); a stored path that already starts with src/ also works.
    const full = path.join(/*turbopackIgnore: true*/ process.cwd(), p.startsWith("src/") ? "" : "src", p);
    try {
      if (!existsSync(/*turbopackIgnore: true*/ full)) return { path: p, exists: false, connected: false };
      return { path: p, exists: true, connected: CONNECTED.test(readFileSync(/*turbopackIgnore: true*/ full, "utf8")) };
    } catch {
      return { path: p, exists: false, connected: false };
    }
  });
  return { files, reads: spec?.reads ?? [], allExist: files.length > 0 && files.every((f) => f.exists), connectedFiles: files.filter((f) => f.connected).length };
}
