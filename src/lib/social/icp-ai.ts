// Social Media app: "Generate ICPs". Asks the AI for a few audience profiles for a product or service, and checks every field before it is kept.
// Uses the same provider chain as the Content Studio (Anthropic, OpenAI, Gemini), with a plain fallback when no AI key is set, so the button always works.

import { generateStructured } from "@/lib/content-studio/llm";
import { cleanIcp, type AudienceProfile } from "./content";

type Raw = { profiles?: unknown[] };

const fallback = (product: string): Raw => ({
  profiles: [
    { name: `${product} buyers: owners`, industry: "Small business", location: "", jobTitle: "Owner or founder", companySize: "1-10 employees", painPoints: "Not enough new customers, little time for marketing, unsure what works." },
    { name: `${product} buyers: managers`, industry: "Growing business", location: "", jobTitle: "Marketing or operations manager", companySize: "11-50 employees", painPoints: "Needs steady results to report, limited budget, many tools to juggle." },
  ],
});

/** Up to 4 profiles for the product, each cleaned to the form's limits. `provider` says where they came from. */
export async function generateIcps(product: string, context: { industry?: string; location?: string } = {}): Promise<{ profiles: Omit<AudienceProfile, "id" | "brandId">[]; provider: string }> {
  const name = product.trim().slice(0, 200);
  const r = await generateStructured<Raw>({
    system: "You are a marketing strategist. Describe realistic ideal customer profiles. Never invent statistics or named companies. Answer with JSON only.",
    prompt: `Product or service: ${name}\nIndustry: ${context.industry ?? "not given"}\nLocation: ${context.location ?? "not given"}\nWrite 3 different ideal customer profiles.`,
    schemaHint: '{"profiles":[{"name":"short label (max 100)","industry":"max 200","location":"max 200","jobTitle":"max 200","companySize":"max 200","painPoints":"max 500, plain sentences"}]}',
    maxTokens: 900,
    temperature: 0.6,
  }, () => fallback(name));
  const list = Array.isArray(r.data?.profiles) ? r.data!.profiles!.slice(0, 4) : [];
  const profiles = list.map((p) => cleanIcp(p, "ai")).flatMap((c) => (c.ok ? [c.value] : []));
  return profiles.length ? { profiles, provider: r.provider } : { profiles: (fallback(name).profiles ?? []).flatMap((p) => { const c = cleanIcp(p, "ai"); return c.ok ? [c.value] : []; }), provider: "builtin" };
}
