import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";
import { colourVariants } from "@/lib/thumbnails/colours";
import { scoreSpec } from "@/lib/thumbnails/score";
import { addVariants, deleteProject, duplicateVariant, getProject, newId, removeVariant, renameProject, saveVariantSpec, setFavourite, type SaveResult } from "@/lib/thumbnails/store";
import { cleanName, validateSpec } from "@/lib/thumbnails/validate";

type Ctx = { params: Promise<{ id: string }> };
const missing = () => failure({ error: "Thumbnail project not found.", code: "not_found", status: 404 });

export const GET = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const p = getProject((await params).id);
  return p ? done({ project: p }) : missing();
}, ["admin", "reseller"]);

const answer = (r: SaveResult) => {
  if (r.ok) return done({ project: r.project });
  if (r.reason === "missing") return missing();
  if (r.reason === "conflict") return failure({ error: "This project was changed somewhere else. Reload to see the latest.", code: "conflict", status: 409 });
  return failure({ error: "That thumbnail was not found.", code: "not_found", status: 404 });
};

// One change per call:
//   {name}                          rename
//   {variant: {id, spec}, baseRev}  save an edit (409 when another tab saved first)
//   {favourite: {id, value}}        star / unstar
//   {colours: {id, themes: [...]}}  the same design in other colour themes (free), one new variant per theme
//   {duplicate: id}                 copy a variant
//   {remove: id}                    delete a variant
export const PATCH = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { id } = await params;
  const b = r.body;
  if (b.name !== undefined) {
    const name = cleanName(b.name);
    if (name.length < 2) return failure({ error: "Give the project a name (2–60 characters).", code: "name", status: 400 });
    return answer(renameProject(id, name));
  }
  const v = b.variant as { id?: unknown; spec?: unknown } | undefined;
  if (v && typeof v === "object") {
    const spec = validateSpec(v.spec, currentWorkspace());
    if (!spec.ok) return failure({ error: spec.error, code: "invalid", status: 400 });
    const p = getProject(id);
    if (!p) return missing();
    return answer(saveVariantSpec(id, str(v.id), spec.value, scoreSpec(spec.value, { title: p.brief.title }), typeof b.baseRev === "number" ? b.baseRev : -1));
  }
  const c = b.colours as { id?: unknown; themes?: unknown } | undefined;
  if (c && typeof c === "object") {
    const p = getProject(id);
    const src = p?.variants.find((x) => x.id === str(c.id));
    if (!p || !src) return failure({ error: "That thumbnail was not found.", code: "not_found", status: 404 });
    const themes = (Array.isArray(c.themes) ? c.themes : []).filter((t): t is string => typeof t === "string");
    const made = colourVariants(src, themes, p.brief.title, () => newId("var"));
    if (!made.length) return failure({ error: "Pick at least one colour that this thumbnail isn't already in.", code: "invalid", status: 400 });
    return answer(addVariants(id, made));
  }
  const f = b.favourite as { id?: unknown; value?: unknown } | undefined;
  if (f && typeof f === "object") return answer(setFavourite(id, str(f.id), f.value === true));
  if (typeof b.duplicate === "string") return answer(duplicateVariant(id, b.duplicate));
  if (typeof b.remove === "string") return answer(removeVariant(id, b.remove));
  return failure({ error: "Nothing to change.", code: "invalid", status: 400 });
}, ["admin", "reseller"]);

export const DELETE = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  return deleteProject((await params).id) ? done({}) : missing();
}, ["admin", "reseller"]);
