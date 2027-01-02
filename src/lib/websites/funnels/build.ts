// Builds a whole funnel from a short description: a new website with one starter page per step, joined in order. The Cluvex AI
// Assistant uses this. The words in a description are plain text placed into the starter pages; anything left out keeps the
// "Add your ..." placeholder, so nothing is invented. Nothing is published.

import { uniqueSlug, type AnyNode, type ContainerNode, type PageDoc } from "@/components/builder/model";
import { currentWorkspace } from "@/lib/workspace-context";
import { checkTotalCount, quotaMessage } from "@/lib/workspace-quota";
import { blankDoc } from "@/lib/websites/plan-to-doc";
import { countSites, createSite } from "@/lib/websites/store";
import { STEP_LABEL, STEP_TYPES, addPageNode, emptyGraph, type StepType } from "./graph";
import { starterPage } from "./starters";
import { MAX_FUNNELS, countFunnels, createFunnel, saveGraph } from "./store";

export const FUNNEL_KINDS = {
  lead_magnet: { label: "Lead magnet funnel", steps: ["optin", "thankyou"] },
  sales: { label: "Sales funnel", steps: ["sales", "upsell", "downsell", "thankyou"] },
  webinar: { label: "Webinar funnel", steps: ["webinar", "thankyou", "sales"] },
  booking: { label: "Appointment funnel", steps: ["landing", "optin", "thankyou"] },
  launch: { label: "Product launch funnel", steps: ["landing", "optin", "sales", "thankyou"] },
  custom: { label: "Funnel", steps: ["landing", "thankyou"] },
} satisfies Record<string, { label: string; steps: StepType[] }>;
export type FunnelKind = keyof typeof FUNNEL_KINDS;

export interface StepSpec { type: StepType; headline: string; text: string; button: string; bullets: string[] }
export interface FunnelSpec { name: string; kind: FunnelKind; steps: StepSpec[] }

const MAX_STEPS = 8;
const plain = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[\u0000-\u001F\u007F<>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Rebuilds a funnel description from known fields only. Null when it has no usable name. */
export function cleanFunnelSpec(raw: unknown): FunnelSpec | null {
  const r = record(raw);
  const name = plain(r.name, 60);
  if (name.length < 2) return null;
  const kind = (Object.keys(FUNNEL_KINDS) as FunnelKind[]).find((k) => k === r.kind) ?? "custom";
  const given = (Array.isArray(r.steps) ? r.steps : []).slice(0, MAX_STEPS).flatMap((x): StepSpec[] => {
    const s = record(x);
    const type = STEP_TYPES.find((t) => t === s.type);
    if (!type) return [];
    const bullets = (Array.isArray(s.bullets) ? s.bullets : []).map((b) => plain(b, 120).replace(/\|/g, "/")).filter(Boolean).slice(0, 6);
    return [{ type, headline: plain(s.headline, 120), text: plain(s.text, 300), button: plain(s.button, 40), bullets }];
  });
  const steps = given.length ? given : FUNNEL_KINDS[kind].steps.map((type) => ({ type, headline: "", text: "", button: "", bullets: [] }));
  return { name, kind, steps };
}

export const stepNames = (spec: FunnelSpec): string[] => spec.steps.map((s) => STEP_LABEL[s.type]);

/** Puts the step's words into its starter page: the first headline, sub-headline, button or form button and bullet list. */
export function writeStep(page: PageDoc, step: StepSpec): PageDoc {
  const used = new Set<string>();
  const write = (node: AnyNode): AnyNode => {
    if ("children" in node) return { ...node, children: (node as ContainerNode).children.map(write) } as AnyNode;
    const once = (slot: string, value: string | string[], prop: string): AnyNode => {
      if (!value.length || used.has(slot)) return node;
      used.add(slot);
      return { ...node, props: { ...node.props, [prop]: value } };
    };
    if (node.type === "headline") return once("headline", step.headline, "text");
    if (node.type === "subheadline") return once("text", step.text, "text");
    if (node.type === "button") return once("button", step.button, "label");
    if (node.type === "form") return once("button", step.button, "buttonText");
    if (node.type === "bulletList") return once("bullets", step.bullets, "items");
    return node;
  };
  const tree = page.tree.map(write);
  // A page with no bullet list of its own still shows the points it was given.
  if (step.bullets.length && !used.has("bullets")) {
    const list = starterPage("landing", "x").tree[1];
    tree.push(write(list));
  }
  return { ...page, tree };
}

export type BuiltFunnel = { ok: true; id: string; name: string; siteId: string; steps: string[] } | { ok: false; error: string };

export function buildFunnel(spec: FunnelSpec, now = Date.now()): BuiltFunnel {
  if (countFunnels() >= MAX_FUNNELS) return { ok: false, error: `You can keep up to ${MAX_FUNNELS} funnels. Delete one first.` };
  const quota = checkTotalCount(currentWorkspace(), "website-builder", countSites());
  if (!quota.ok) return { ok: false, error: quotaMessage(quota) };

  const pages: PageDoc[] = [];
  for (const step of spec.steps) {
    const page = writeStep(starterPage(step.type, STEP_LABEL[step.type]), step);
    const slug = uniqueSlug(pages, page.slug);
    pages.push({ ...page, slug, name: slug === page.slug ? page.name : `${page.name} ${pages.filter((p) => p.name.startsWith(page.name)).length + 1}`, ...(step.type === "thankyou" ? { pageType: "thankyou" as const } : {}) });
  }
  const doc = { ...blankDoc(spec.name, "pending"), pages, startPageId: pages[0].id };
  const site = createSite({ name: spec.name, doc, source: "blank" }, now);
  const funnel = createFunnel(spec.name, site.id, now);
  const graph = pages.reduce((g, page, i) => addPageNode(g, { id: `page_${i + 1}_${page.id}`.slice(0, 80), pageId: page.id, stepType: spec.steps[i].type }), emptyGraph());
  saveGraph(funnel.id, graph, funnel.rev, now);
  return { ok: true, id: funnel.id, name: spec.name, siteId: site.id, steps: stepNames(spec) };
}
