// Pipelines > Publish: persistence, one document per workspace (.data/pipeline-forms-store.json for the agency, a separate file for each reseller). One form per pipeline.
// The public address is registered in the global slug registry (kind "pipeline-form"), so two workspaces never share one.

import { claimSlug, releaseSlug } from "@/lib/slugs/registry";
import { ambientDoc, currentWorkspace } from "@/lib/workspace-context";
import { cleanFormInput, publicFormOf, slugify, type PipelineForm, type PublicForm } from "./shared";

interface Db { version: 1; forms: PipelineForm[] }
const io = ambientDoc("pipeline-forms", "PIPELINE_FORMS_STORE_PATH", "pipeline-forms-store.json");
const KIND = "pipeline-form";
const MAX_FORMS = 200;

const read = (): Db => {
  try {
    const raw = io.read() as Partial<Db> | null | undefined;
    return { version: 1, forms: Array.isArray(raw?.forms) ? (raw!.forms as PipelineForm[]) : [] };
  } catch { return { version: 1, forms: [] }; }
};
const write = (db: Db): void => io.write(db);
const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const owner = (): string => currentWorkspace() ?? "";

export type Result<T> = { ok: true; value: T } | { ok: false; error: string; status: 400 | 404 | 409 };
const fail = (error: string, status: 400 | 404 | 409 = 400): { ok: false; error: string; status: 400 | 404 | 409 } => ({ ok: false, error, status });

export const listForms = (): PipelineForm[] => copy(read().forms);
export const getFormByPipeline = (pipelineId: string): PipelineForm | null => copy(read().forms.find((f) => f.pipelineId === pipelineId) ?? null);
export const getFormBySlug = (slug: string): PipelineForm | null => copy(read().forms.find((f) => f.slug === slug.trim().toLowerCase()) ?? null);

/** What a visitor sees: only a published form, without the pipeline's id. */
export const publicFormBySlug = (slug: string): PublicForm | null => { const f = getFormBySlug(slug); return f && f.published ? publicFormOf(f) : null; };

/** A free default address for a pipeline: its name, then the name with a number. */
export function suggestSlug(pipelineName: string): string {
  const base = slugify(pipelineName) || "lead-form";
  const taken = new Set(read().forms.map((f) => f.slug));
  for (let n = 0; n < 50; n++) {
    const cand = n === 0 ? base : `${base.slice(0, 54)}-${n + 1}`;
    if (!taken.has(cand)) return cand;
  }
  return `${base.slice(0, 50)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Saves a pipeline's form (and publishes it unless `published: false`). The address is claimed first, so a taken one is refused. */
export function saveForm(pipelineId: string, pipelineName: string, input: unknown, now = Date.now()): Result<PipelineForm> {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(pipelineId)) return fail("Pipeline not found.", 404);
  const name = pipelineName.trim().slice(0, 100);
  const raw = (input ?? {}) as Record<string, unknown>;
  const db = read();
  const existing = db.forms.find((f) => f.pipelineId === pipelineId);
  const slugIn = typeof raw.slug === "string" && raw.slug.trim() ? raw.slug : existing?.slug ?? suggestSlug(name);
  const c = cleanFormInput({ ...raw, slug: slugIn }, name || existing?.pipelineName || "Lead form");
  if (!c.ok) return fail(c.error);
  if (!existing && db.forms.length >= MAX_FORMS) return fail(`You can publish up to ${MAX_FORMS} pipeline pages.`, 409);
  const clash = db.forms.some((f) => f.slug === c.value.slug && f.pipelineId !== pipelineId);
  const claim = clash ? ({ ok: false, reason: "taken" } as const) : claimSlug(KIND, c.value.slug, owner());
  if (!claim.ok) return fail(claim.reason === "reserved" ? "That address is not available. Choose another." : claim.reason === "taken" ? "That address is already used. Choose another." : "The page address is not valid.", 409);
  if (existing && existing.slug !== c.value.slug) releaseSlug(KIND, existing.slug, owner());
  const form: PipelineForm = {
    ...c.value, pipelineId, pipelineName: name || existing?.pipelineName || "Lead form",
    publishedAt: c.value.published ? (existing?.published && existing.publishedAt ? existing.publishedAt : now) : existing?.publishedAt ?? null,
    submissions: existing?.submissions ?? 0, updatedAt: now,
  };
  db.forms = db.forms.filter((f) => f.pipelineId !== pipelineId).concat(form);
  write(db);
  return { ok: true, value: copy(form) };
}

/** Takes the page offline for good: the address is freed. */
export function removeForm(pipelineId: string): Result<true> {
  const db = read();
  const f = db.forms.find((x) => x.pipelineId === pipelineId);
  if (!f) return fail("This pipeline has no published page.", 404);
  db.forms = db.forms.filter((x) => x.pipelineId !== pipelineId);
  write(db);
  releaseSlug(KIND, f.slug, owner());
  return { ok: true, value: true };
}

/** Counts a lead that came through the page. */
export function recordSubmission(slug: string): void {
  const db = read();
  const f = db.forms.find((x) => x.slug === slug.trim().toLowerCase());
  if (!f) return;
  f.submissions += 1;
  write(db);
}
