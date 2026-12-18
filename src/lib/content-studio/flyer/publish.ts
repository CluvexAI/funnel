// From flyer to Content Studio: save an export as a media file, attach it to a Google Business post draft, and pack every variation into a zip.
// An export is rendered from the variant's own layers, so it is always what the editor shows. Server only.

import { saveUploadBytes } from "@/lib/uploads/storage";
import { makeZip } from "@/lib/logos/zip";
import { pushAudit } from "../audit";
import { validateMediaSpec } from "../media";
import { mutateCsDb, uid } from "../store";
import type { CalendarItem, MediaAsset, PostVariant } from "../types";
import { PLATFORMS } from "../types";
import { googleCheck, nativeSize, presetById, presetFits, renderFlyer, type Rendered } from "./export";
import { changeFlyer, readFlyer } from "./store";
import type { ExportFormat, FlyerExport, FlyerProject, FlyerVariant } from "./types";

const ext = (f: ExportFormat) => (f === "jpg" ? ".jpg" : "." + f);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "flyer";

export type PublishResult<T> = { ok: true; value: T } | { ok: false; error: string; code: string; status: number };
const fail = (error: string, code: string, status = 400): { ok: false; error: string; code: string; status: number } => ({ ok: false, error, code, status });

function pick(project: FlyerProject | null, vid: string): { project: FlyerProject; variant: FlyerVariant } | null {
  const variant = project?.variants.find((v) => v.id === vid);
  return project && variant ? { project, variant } : null;
}

/** Renders a variant at a preset (or its own size) and saves it as a Content Studio media file. */
export async function exportVariant(portalId: string, flyerId: string, vid: string, opts: { preset?: string; format?: ExportFormat; now?: number } = {}): Promise<PublishResult<{ media: MediaAsset; file: FlyerExport; google: ReturnType<typeof googleCheck> }>> {
  const hit = pick(readFlyer(portalId, flyerId), vid);
  if (!hit) return fail("That flyer is gone.", "not_found", 404);
  const { project, variant } = hit;
  const preset = opts.preset ? presetById(opts.preset) : undefined;
  if (opts.preset && !preset) return fail("Pick a size from the list.", "bad_preset");
  // A preset with another shape than this design would stretch it, so the design has to be made again for that shape.
  if (preset && !presetFits(variant.spec, preset)) return fail(`This design is ${variant.spec.aspect}. Make a ${preset.aspect} version of it first, then export that.`, "wrong_shape", 409);
  const format: ExportFormat = opts.format ?? "png";
  const size = preset ? { w: preset.w, h: preset.h } : nativeSize(variant.spec);
  let r: Rendered;
  try { r = await renderFlyer(variant.spec, size, format); } catch { return fail("The picture could not be made. Try again.", "render", 500); }
  const name = `${uid("flyer")}${ext(r.format)}`;
  await saveUploadBytes(name, r.bytes, r.contentType);
  const now = opts.now ?? Date.now();
  const spec = { type: "image" as const, bytes: r.bytes.length, width: r.width, height: r.height, durationMs: null };
  const specValidation: MediaAsset["specValidation"] = {};
  for (const p of PLATFORMS) specValidation[p] = validateMediaSpec(spec, p);
  const media: MediaAsset = {
    id: uid("med"), portalId, type: "image", storageUrl: `/api/uploads/${name}`, fileName: `${slug(project.campaign.title || project.name)}-${preset?.id ?? variant.spec.aspect}${ext(r.format)}`,
    bytes: r.bytes.length, width: r.width, height: r.height, durationMs: null, specValidation, source: "generated", altText: altOf(project), createdAt: now,
  };
  const file: FlyerExport = { id: uid("fx"), preset: (preset?.id ?? variant.spec.aspect) as FlyerExport["preset"], format: r.format, url: media.storageUrl, mediaId: media.id, bytes: media.bytes, width: r.width, height: r.height, at: now };
  mutateCsDb((db) => {
    db.media.push(media);
    pushAudit(db, { portalId, actor: "user:owner", actorType: "user", action: "flyer.exported", entity: flyerId, after: { variant: vid, preset: file.preset, format: file.format, bytes: file.bytes }, now });
  });
  changeFlyer(portalId, flyerId, null, (p) => { const v = p.variants.find((x) => x.id === vid); if (!v) return false; v.exports = [...v.exports, file].slice(-12); }, undefined, now);
  return { ok: true, value: { media, file, google: googleCheck({ format: r.format, bytes: media.bytes, width: r.width, height: r.height }) } };
}

const altOf = (p: FlyerProject): string => [p.profile.businessName, p.campaign.title || p.campaign.mainOffer].filter(Boolean).join(": ").slice(0, 300);

/** Puts the flyer on a Google Business post draft. Only JPG and PNG can go on a Google post, so a WebP is refused with the reason. */
export async function attachToGbp(portalId: string, flyerId: string, vid: string, opts: { mediaId?: string; postVariantId?: string; now?: number } = {}): Promise<PublishResult<{ postVariantId: string; calendarItemId: string; mediaId: string; created: boolean }>> {
  const hit = pick(readFlyer(portalId, flyerId), vid);
  if (!hit) return fail("That flyer is gone.", "not_found", 404);
  const { project, variant } = hit;
  const now = opts.now ?? Date.now();
  let mediaId = opts.mediaId;
  if (!mediaId) {
    const last = [...variant.exports].reverse().find((e) => e.format !== "webp" && googleCheck(e).attachable);
    if (last) mediaId = last.mediaId;
    else { const made = await exportVariant(portalId, flyerId, vid, { format: "jpg", now }); if (!made.ok) return made; mediaId = made.value.media.id; }
  }
  const check = mutateCsDb((db) => {
    const m = db.media.find((x) => x.id === mediaId && x.portalId === portalId);
    if (!m) return { error: "That picture is gone." };
    const f = /\.(png|jpe?g|webp)$/i.exec(m.fileName)?.[1]?.toLowerCase();
    const format: ExportFormat = f === "png" ? "png" : f === "webp" ? "webp" : "jpg";
    const g = googleCheck({ format, bytes: m.bytes, width: m.width ?? 0, height: m.height ?? 0 });
    return g.attachable ? { error: "" } : { error: g.problems.join(" ") };
  });
  if (check.error) return fail(check.error, "google_rules", 422);

  const result = mutateCsDb((db) => {
    let pv = opts.postVariantId ? db.variants.find((v) => v.id === opts.postVariantId && v.portalId === portalId && v.platform === "gbp") : undefined;
    if (opts.postVariantId && !pv) return { error: "That Google Business post is gone." } as const;
    let created = false;
    if (!pv) {
      const item = { id: uid("ci"), portalId, ideaId: null, title: (project.campaign.title || project.name).slice(0, 120), scheduledAt: now + 24 * 3600_000, status: "drafted", autonomyLevel: "draft_only", campaign: project.campaign.type, notes: "Made in Flyer Studio.", createdBy: "user:owner", createdAt: now, updatedAt: now } satisfies CalendarItem;
      pv = {
        id: uid("pv"), calendarItemId: item.id, portalId, platform: "gbp", connectionId: null, format: "image", caption: caption(project), hashtags: [], cta: project.campaign.cta || "", mediaIds: [],
        policyStatus: "unchecked", policyReasons: [], status: "drafted", externalPostId: null, permalink: null, error: "", publishedAt: null,
        extra: { gbpPostType: project.campaign.type === "event" ? "event" : "offer", altText: altOf(project), linkUrl: project.profile.website || undefined }, updatedAt: now,
      } as PostVariant;
      db.calendarItems.push(item); db.variants.push(pv); created = true;
    }
    pv.mediaIds = [mediaId as string]; pv.updatedAt = now;
    pushAudit(db, { portalId, actor: "user:owner", actorType: "user", action: "flyer.attached", entity: flyerId, after: { variant: vid, postVariantId: pv.id, mediaId, created }, now });
    return { postVariantId: pv.id, calendarItemId: pv.calendarItemId, created } as const;
  });
  if (!("postVariantId" in result) || !result.postVariantId) return fail(("error" in result && result.error) || "That Google Business post is gone.", "not_found", 404);
  changeFlyer(portalId, flyerId, null, (p) => { const v = p.variants.find((x) => x.id === vid); if (!v) return false; v.attachedTo = { postVariantId: result.postVariantId, mediaId: mediaId!, at: now }; }, undefined, now);
  return { ok: true, value: { ...result, mediaId: mediaId! } };
}

const caption = (p: FlyerProject): string => [p.campaign.title, p.campaign.mainOffer, p.campaign.discount, p.campaign.endDate ? `Until ${p.campaign.endDate}` : "", p.campaign.cta].filter((x, i, a) => x && a.indexOf(x) === i).join(". ").slice(0, 1500);

/** Every chosen variation, each at its own size, in one zip. */
export async function zipVariants(portalId: string, flyerId: string, ids: string[], format: ExportFormat = "png"): Promise<PublishResult<Uint8Array>> {
  const project = readFlyer(portalId, flyerId);
  if (!project) return fail("That flyer is gone.", "not_found", 404);
  const chosen = (ids.length ? ids.map((id) => project.variants.find((v) => v.id === id)) : project.variants).filter((v): v is FlyerVariant => !!v).slice(0, 8);
  if (!chosen.length) return fail("Pick at least one flyer.", "empty");
  try {
    const files = await Promise.all(chosen.map(async (v, i) => { const r = await renderFlyer(v.spec, nativeSize(v.spec), format); return { name: `${slug(project.name)}-${i + 1}-${v.spec.aspect}${ext(r.format)}`, data: new Uint8Array(r.bytes) }; }));
    return { ok: true, value: makeZip(files) };
  } catch { return fail("The files could not be made. Try again.", "render", 500); }
}
