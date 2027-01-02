// The Ideal Customer Persona agents as they are registered in the Agent Configuration Center (Admin > AI agents). Pure: the screens and the
// server both read these names; lib/agents/defs.ts registers the same slugs (a test keeps them in step).

export const ICP_AGENTS = {
  persona: "icp-persona-writer",
  analysis: "icp-analysis-writer",
  analyst: "icp-customer-analyst",
  report: "icp-report-writer",
} as const;

export type IcpSlug = (typeof ICP_AGENTS)[keyof typeof ICP_AGENTS];
export const isIcpSlug = (v: unknown): v is IcpSlug => Object.values(ICP_AGENTS).includes(v as IcpSlug);
