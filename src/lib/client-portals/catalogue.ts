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
  specificImageForProduct,
  validateGeneratedProducts,
  type GeneratedCatalog,
} from "./ai-products";
import { generateWithClaude } from "./ai-products-server";
import type { CategoryDef } from "./categories";
import { groundingText, productAllowed, type BusinessProfile } from "./business-profile";

export const CATALOGUE_TIMEOUT_MS = 20_000;
export const MIN_PRODUCTS = 3;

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
}

export type GenerateFn = (ctx: GenerateContext) => Promise<{ catalog: GeneratedCatalog; engine: "claude" | "builtin" } | null>;

/** Categories whose own industry has a real built-in catalogue (the others need Claude or the template). */
const BUILTIN_OK = new Set(["restaurant", "retail", "salon", "fitness", "agency"]);

/** Claude when a key is configured; the built-in engine only where it has a genuine catalogue. */
export const defaultGenerate: GenerateFn = async ({ prompt, businessName, cat, profile }) => {
  const grounding = groundingText(profile);
  const claude = await generateWithClaude({ prompt: `${businessName}: ${prompt}${grounding ? `\n\n${grounding}` : ""}`, businessCategory: profile?.gmbCategory || cat.label });
  if (claude) return { catalog: claude, engine: "claude" };
  if (!BUILTIN_OK.has(cat.id)) return null;
  const explicitType = cat.industry === "restaurant" ? "menu_item" : cat.industry === "retail" ? "physical" : "service";
  return {
    catalog: generateCatalogFromPrompt({ prompt, portalNiche: cat.label, businessName, categoryHint: cat.label, explicitType }),
    engine: "builtin",
  };
};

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
  let generated: Awaited<ReturnType<GenerateFn>>;
  try {
    generated = await withTimeout((deps.generate ?? defaultGenerate)(ctx), deps.timeoutMs ?? CATALOGUE_TIMEOUT_MS);
  } catch (e) {
    return fallback(e instanceof Error ? e.message : "generation failed");
  }
  if (!generated) return fallback(`no AI engine available for ${ctx.cat.label}`);

  const validation = validateGeneratedProducts(generated.catalog.products, []);
  // Drop anything the research says the business does not offer.
  validation.products = validation.products.filter((p) => productAllowed(ctx.profile, p.name, p.description));
  if (validation.products.length < MIN_PRODUCTS) {
    return fallback(`AI returned only ${validation.products.length} valid product(s)`);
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
      // With research on file, only a photo that truly matches the item — never a generic/hallucinated one.
      imageUrl: researched ? (specificImageForProduct(p.name) ?? "") : p.imageUrl || imageForProduct(p.name, type),
      confidence: p.confidence,
      status: p.confidence < LOW_CONFIDENCE_THRESHOLD ? "draft" : "live",
    };
  });
  if (products.filter((p) => p.status === "live").length < MIN_PRODUCTS) {
    return fallback("fewer than 3 confident products");
  }
  const categories = [...new Set(products.map((p) => p.categoryName))];
  return { prepared: { source: "ai", engine: generated.engine, categories, products }, detail: "ai" };
}
