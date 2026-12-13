// Client Portals — AI catalogue for the magic create flow (plan §5.3 S5, F-07).
//
// Runs BEFORE the atomic create transaction (it is async and may take seconds);
// the transaction itself stays synchronous and only writes the validated result.
// Hard 20 s timeout. Any timeout, error or unusable output falls back to the
// category's template catalogue — and the reason is recorded, so the build is
// honest about which one the portal got.

import {
  LOW_CONFIDENCE_THRESHOLD,
  coerceProductType,
  generateCatalogFromPrompt,
  imageForProduct,
  validateGeneratedProducts,
  type GeneratedCatalog,
} from "./ai-products";
import { generateWithClaude } from "./ai-products-server";
import type { CategoryDef } from "./categories";
import { groundingText, productAllowed, type BusinessProfile } from "./business-profile";

export const CATALOGUE_TIMEOUT_MS = 20_000;
export const MIN_PRODUCTS = 3;
export const MIN_DESCRIPTION_CHARS = 20;

export interface PreparedProduct {
  name: string;
  description: string;
  categoryName: string;
  type: "menu_item" | "service" | "digital" | "physical";
  price: number;
  compareAtPrice: number | null;
  badges: string[];
  imageUrl: string;
  confidence: number;
  /** Low-confidence items are saved as drafts for the owner to review. */
  status: "live" | "draft";
}

export interface PreparedCatalogue {
  source: "ai";
  engine: "claude" | "builtin";
  categories: string[];
  products: PreparedProduct[];
}

export interface CatalogueOutcome {
  prepared: PreparedCatalogue | null;
  /** "ai" | "template-fallback: <reason>" — shown on the job's catalogue stage. */
  detail: string;
}

export interface GenerateContext {
  prompt: string;
  businessName: string;
  cat: CategoryDef;
  /** 360° research (GMB + website + web). Grounds the generator and filters its output. */
  profile?: BusinessProfile | null;
  /** Where the business is (city, state): local names, local prices. */
  location?: string;
}

/** Placeholder names a model sometimes returns instead of real items ("Product 1", "Service A", "Item"). */
const PLACEHOLDER_NAME = /^(product|item|service|menu item|dish|package|sample|test)\s*#?\s*[0-9a-z]?$/i;

/** A product good enough to show a customer: a real name and a real description (not empty, not the name again). */
export function isQualityProduct(p: { name: string; description: string }): boolean {
  const name = p.name.trim();
  const desc = p.description.trim();
  if (name.length < 3 || PLACEHOLDER_NAME.test(name)) return false;
  if (desc.length < MIN_DESCRIPTION_CHARS) return false;
  if (desc.toLowerCase() === name.toLowerCase()) return false;
  return true;
}

export type GenerateFn = (ctx: GenerateContext) => Promise<{ catalog: GeneratedCatalog; engine: "claude" | "builtin" } | null>;

/** Categories whose own industry has a real built-in catalogue (the others need Claude or the template). */
const BUILTIN_OK = new Set(["restaurant", "retail", "salon", "fitness", "agency"]);

/** Claude when a key is configured; the built-in engine only where it has a genuine catalogue. */
export const defaultGenerate: GenerateFn = async ({ prompt, businessName, cat, profile, location }) => {
  const grounding = groundingText(profile);
  const claude = await generateWithClaude({ prompt: `${businessName}: ${prompt}${location ? `\nLocation: ${location}` : ""}${grounding ? `\n\n${grounding}` : ""}`, businessCategory: profile?.gmbCategory || cat.label });
  if (claude) return { catalog: claude, engine: "claude" };
  if (!BUILTIN_OK.has(cat.id)) return null;
  const explicitType = cat.industry === "restaurant" ? "menu_item" : cat.industry === "retail" ? "physical" : "service";
  return {
    catalog: generateCatalogFromPrompt({ prompt, portalNiche: cat.label, businessName, categoryHint: cat.label, explicitType }),
    engine: "builtin",
  };
};

export type ImageFn = (opts: { name: string; type: string; businessName: string; niche: string; description?: string }) => Promise<string | null>;

/** The real picture generator: Gemini or OpenAI only. The designed placeholder art is never used as a product photo. */
export const defaultImage: ImageFn = async ({ name, type, businessName, niche, description }) => {
  const { generateStoreImage } = await import("./ai-content");
  // The picture must show THIS item, so the item's own description steers the scene: two services never get the same picture.
  const scene = `Show only this specific item: "${name}"${description ? ` — ${description.slice(0, 220)}` : ""}. A different, distinct subject from the business's other items; do not show a generic shop interior.`;
  const r = await generateStoreImage({ kind: "product", name, type, businessName, niche, scene });
  return r.engine === "art" ? null : r.url;
};

/**
 * Gives every product that has no matching photo a generated one, a few at a time, inside a time limit. A picture that fails is simply left out
 * (the product shows without an image, never a wrong one). Changes the products in place and says what happened.
 */
export async function addGeneratedImages(
  prepared: PreparedCatalogue,
  ctx: { businessName: string; niche: string },
  deps: { image?: ImageFn; budgetMs?: number; concurrency?: number; max?: number } = {},
): Promise<{ wanted: number; generated: number }> {
  const image = deps.image ?? defaultImage;
  // One picture per item: a stock photo shared by two or more items is dropped, so each of them gets its own generated picture.
  const uses = new Map<string, number>();
  for (const p of prepared.products) if (p.imageUrl) uses.set(p.imageUrl, (uses.get(p.imageUrl) ?? 0) + 1);
  for (const p of prepared.products) if (p.imageUrl && (uses.get(p.imageUrl) ?? 0) > 1) p.imageUrl = "";
  const todo = prepared.products.filter((p) => !p.imageUrl).slice(0, deps.max ?? 12);
  if (!todo.length) return { wanted: 0, generated: 0 };
  const deadline = Date.now() + (deps.budgetMs ?? 150_000);
  let next = 0, generated = 0;
  const worker = async () => {
    while (next < todo.length && Date.now() < deadline) {
      const p = todo[next++];
      try {
        const url = await withTimeout(image({ name: p.name, type: p.type, businessName: ctx.businessName, niche: ctx.niche, description: p.description }), Math.max(1, deadline - Date.now()));
        if (url) { p.imageUrl = url; generated++; }
      } catch { /* this picture is left out */ }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(deps.concurrency ?? 4, todo.length)) }, worker));
  return { wanted: todo.length, generated };
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timed out after ${Math.round(ms / 1000)}s`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

export async function prepareCatalogue(ctx: GenerateContext, deps: { generate?: GenerateFn; timeoutMs?: number } = {}): Promise<CatalogueOutcome> {
  const fallback = (reason: string): CatalogueOutcome => ({ prepared: null, detail: `template-fallback: ${reason}` });
  // One try, and one more when too few usable products come back; the whole thing still has to finish inside the time limit.
  const budget = deps.timeoutMs ?? CATALOGUE_TIMEOUT_MS;
  const t0 = Date.now();
  let generated: Awaited<ReturnType<GenerateFn>> = null;
  let usable: ReturnType<typeof validateGeneratedProducts>["products"] = [];
  let dropped = 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    const left = budget - (Date.now() - t0);
    if (attempt > 0 && left < budget * 0.3) break;
    try {
      generated = await withTimeout((deps.generate ?? defaultGenerate)(ctx), Math.max(1, left));
    } catch (e) {
      const msg = e instanceof Error ? e.message : "generation failed";
      if (attempt === 0 && !/timed out/.test(msg) && budget - (Date.now() - t0) >= budget * 0.3) continue;
      return fallback(msg);
    }
    if (!generated) return fallback(`no AI engine available for ${ctx.cat.label}`);
    const validation = validateGeneratedProducts(generated.catalog.products, []);
    // Drop anything the research says the business does not offer, and anything not good enough to show a customer.
    const allowed = validation.products.filter((p) => productAllowed(ctx.profile, p.name, p.description));
    usable = allowed.filter(isQualityProduct);
    dropped = validation.products.length - usable.length;
    if (usable.length >= MIN_PRODUCTS) break;
  }
  const validation = { products: usable };
  if (!generated || validation.products.length < MIN_PRODUCTS) {
    return fallback(`AI returned only ${validation.products.length} usable product(s)`);
  }

  const researched = Boolean(ctx.profile && ctx.profile.confidence > 0);
  const products: PreparedProduct[] = validation.products.map((p) => {
    const type = coerceProductType(ctx.cat.industry, p.type);
    return {
      name: p.name,
      description: p.description,
      categoryName: p.categoryName,
      type,
      price: p.price,
      compareAtPrice: p.compareAtPrice,
      badges: p.badges,
      // With research on file no stock photo is used: each item gets its own generated picture (a shared stock photo made unrelated items look identical).
      imageUrl: researched ? "" : p.imageUrl || imageForProduct(p.name, type),
      confidence: p.confidence,
      status: p.confidence < LOW_CONFIDENCE_THRESHOLD ? "draft" : "live",
    };
  });
  if (products.filter((p) => p.status === "live").length < MIN_PRODUCTS) {
    return fallback("fewer than 3 confident products");
  }
  const categories = [...new Set(products.map((p) => p.categoryName))];
  const photos = products.filter((p) => p.imageUrl).length;
  return {
    prepared: { source: "ai", engine: generated.engine, categories, products },
    detail: `ai · ${products.length} products in ${categories.length} categories · ${photos} with a matching photo${dropped ? ` · ${dropped} weak item(s) left out` : ""}`,
  };
}
