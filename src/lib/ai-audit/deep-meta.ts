// Client-safe constants for the deep audit (no server imports).
export type SectionKey = "technical" | "structure" | "seo" | "aeo" | "gmb" | "social";
export const SECTION_LABEL: Record<SectionKey, string> = { technical: "Technical health", structure: "Website structure", seo: "SEO", aeo: "AI-search readiness", gmb: "Google Business Profile", social: "Facebook and Instagram" };
export const SECTION_ORDER: SectionKey[] = ["gmb", "social", "technical", "structure", "seo", "aeo"];
