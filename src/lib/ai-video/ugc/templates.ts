// UGC ad templates: the scene recipe (order, kind, length hint, what the shot shows) and the script guidance of each style. Pure data, no server imports, so the
// screen and the tests can use it too. Rules in every recipe: the hook is first, one claim per clip, the last spoken clip is the call to action, the end card is last.

export type UgcKind = "talk" | "broll" | "cta";
export type UgcRole = "hook" | "body" | "cta" | "broll" | "endcard";

export interface RecipeItem {
  kind: UgcKind;
  role: UgcRole;
  /** A talk clip is as long as its line needs; this is the line budget and the b-roll length. */
  seconds: number;
  /** What the shot shows (b-roll) or what the line is for (talk). */
  hint: string;
  /** Kept in a 15 second ad. */
  short?: boolean;
  /** b-roll only: "product" animates the product photo; "scene" is a made-up shot from words only (no product photo needed). */
  from?: "product" | "scene";
}
export interface UgcTemplate {
  key: string;
  label: string;
  feel: string;
  /** The creator picture shows the creator holding the product. */
  productInHand?: boolean;
  /** Needs a product photo (otherwise b-roll comes from words only). */
  needsProduct: boolean;
  recipe: RecipeItem[];
  /** Added (in this order) for 45 and 60 second ads. */
  more: RecipeItem[];
}

const hook: RecipeItem = { kind: "talk", role: "hook", seconds: 5, hint: "A hook in the first sentence that makes a scroller stop", short: true };
const cta: RecipeItem = { kind: "talk", role: "cta", seconds: 5, hint: "One clear call to action", short: true };
const end: RecipeItem = { kind: "cta", role: "endcard", seconds: 2, hint: "End card with the call to action text", short: true };
const body = (hint: string, short = false): RecipeItem => ({ kind: "talk", role: "body", seconds: 6, hint, short });
const broll = (hint: string, from: "product" | "scene" = "product", short = false): RecipeItem => ({ kind: "broll", role: "broll", seconds: 4, hint, short, from });

export const UGC_TEMPLATES: UgcTemplate[] = [
  { key: "testimonial", label: "Creator demo", feel: "I tried this and here is what I noticed", needsProduct: true,
    recipe: [hook, body("The problem it solves"), broll("Slow push-in on the product, handheld feel", "product", true), body("What I noticed after using it"), cta, end],
    more: [body("Another thing I liked"), broll("A different angle of the product in use")] },
  { key: "problem-solution", label: "Problem and solution", feel: "Tired of X? Here is what I use", needsProduct: true,
    recipe: [hook, body("The pain, in the viewer's words"), broll("Product reveal, hands placing it on a counter", "product", true), body("How it works, in one sentence"), cta, end],
    more: [body("A second reason it works"), broll("Close-up detail of the product")] },
  { key: "unboxing", label: "Unboxing", feel: "Product in hand, first reaction", needsProduct: true, productInHand: true,
    recipe: [hook, body("First reaction to holding it"), broll("Detail shot of the product, turning it in the light", "product", true), body("The verdict"), cta, end],
    more: [body("One more thing I noticed"), broll("The product next to everyday things")] },
  { key: "before-after", label: "Before and after", feel: "Two states, one reason", needsProduct: false,
    recipe: [broll("The problem, a real-looking everyday scene with no product", "scene", true), hook, broll("The same scene improved, calm and tidy", "scene", true), body("What changed"), cta, end],
    more: [body("Why it made the difference"), broll("A detail of the improved scene", "scene")] },
  { key: "service-pitch", label: "Service pitch", feel: "For local and service businesses", needsProduct: false,
    recipe: [hook, body("Who it is for"), body("What you get"), body("Why people choose it"), cta, end],
    more: [body("How it works, step by step"), body("What to do next")] },
];

export const UGC_LENGTHS = [15, 30, 45, 60] as const;
export const UGC_CAPTIONS = ["bold", "clean", "none"] as const;
export type UgcCaptions = (typeof UGC_CAPTIONS)[number];
export const getTemplate = (key: unknown): UgcTemplate | undefined => UGC_TEMPLATES.find((t) => t.key === key);

/** The recipe for a length: the base recipe (30 s), cut to its short scenes for 15 s, or with extra body/b-roll pairs added for 45 and 60 s. */
export function recipeFor(t: UgcTemplate, seconds: number): RecipeItem[] {
  if (seconds <= 15) return t.recipe.filter((r) => r.short);
  if (seconds <= 30) return t.recipe;
  const pairs = seconds >= 60 ? 2 : 1;
  const extra = t.more.length >= 2 ? [t.more[0], t.more[1]] : t.more;
  const at = t.recipe.length - 2; // before the closing call to action and the end card
  const out = t.recipe.slice(0, at);
  for (let i = 0; i < pairs; i++) out.push(...extra);
  return [...out, ...t.recipe.slice(at)];
}
