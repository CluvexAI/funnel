// Starter products for a new Online Store: categories and products with photos, prices and badges, prepared from what the shop sells.
// It is the Client Portal launch's own catalogue step (360° research first, then the AI catalogue, with the research filtering out anything
// the business does not offer), run on its own for a store. Nothing is written here; the caller seeds the result with createOnlineStore.

import { categoryById, classifyCategory } from "./categories";
import { researchBusiness, type BusinessProfile, type ResearchInput } from "./business-profile";
import { prepareCatalogue, type CatalogueOutcome, type GenerateFn } from "./catalogue";

export interface StoreCatalogueInput { storeName: string; sells: string; city: string }

export interface StoreCatalogueDeps {
  /** Tests inject the research and the generator instead of reaching Google and the AI. */
  research?: (i: ResearchInput) => Promise<BusinessProfile>;
  generate?: GenerateFn;
  timeoutMs?: number;
}

/** Researches the business, then prepares its catalogue. Never throws: with nothing usable it answers `prepared: null`. */
export async function prepareStoreCatalogue(input: StoreCatalogueInput, deps: StoreCatalogueDeps = {}): Promise<CatalogueOutcome> {
  const name = input.storeName.trim();
  const sells = input.sells.trim();
  const city = input.city.trim();
  if (!name) return { prepared: null, detail: "Skipped: no store name" };

  // The business type: what the seller said it sells, else the best guess from the name; the services profile when neither fits.
  const cat = categoryById(classifyCategory(sells, name)) ?? categoryById("agency");
  if (!cat) return { prepared: null, detail: "Skipped: no category" };
  const prompt = [sells || cat.label, name, city].filter(Boolean).join(" · ");

  let profile: BusinessProfile | null = null;
  try {
    profile = await (deps.research ?? researchBusiness)({ businessName: name, city, prompt, cat });
  } catch {
    profile = null; // research is a grounding step, not a gate: without it the generator still runs on the prompt alone
  }
  return prepareCatalogue({ prompt, businessName: name, cat, profile }, { generate: deps.generate, timeoutMs: deps.timeoutMs });
}
