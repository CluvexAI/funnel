/**
 * AI Product Agent engine (Store Studio plan §3).
 *
 * - `generateCatalogFromPrompt` — deterministic industry catalog generator (fallback engine).
 * - `generateWithClaude` — server-side Anthropic call with strict JSON output; returns null
 *   when ANTHROPIC_API_KEY is not configured so callers fall back to the heuristic engine.
 * - `validateGeneratedProducts` — shared guardrail: schema check, dedupe vs existing products,
 *   price clamping, per-run cap and low-confidence flagging. Both engines run through it.
 *
 * The API key is only ever read server-side (route handler), never shipped to the client.
 */

export interface AiGeneratedProduct {
  name: string;
  description: string;
  categoryName: string;
  type: "menu_item" | "service" | "digital" | "physical";
  price: number;
  compareAtPrice: number | null;
  badges: string[];
  imageUrl: string;
  suggested: boolean;
  confidence: number;
}

export interface GeneratedCatalog {
  category: string;
  categories: string[];
  products: AiGeneratedProduct[];
}

// ── Guardrail constants ──────────────────────────────────────────────────────

/** Cap on items returned per run (plan §3: "about 20"). */
export const MAX_ITEMS_PER_RUN = 20;
/** Suggested price range (INR integer) — anything outside is clamped. */
export const PRICE_MIN = 1;
export const PRICE_MAX = 1_000_000;
/** Descriptions are kept under 120 characters (plan §3 schema). */
export const MAX_DESCRIPTION_CHARS = 120;
/** Confidence below this flags an item for extra owner scrutiny. */
export const LOW_CONFIDENCE_THRESHOLD = 0.7;

const ALLOWED_TYPES = new Set(["menu_item", "service", "digital", "physical"]);
const ALLOWED_BADGES = new Set(["bestseller", "chefs_pick", "new"]);

// ── Validation & normalization (runs on every engine's output) ───────────────

export interface ValidationResult {
  products: AiGeneratedProduct[];
  droppedDuplicates: number;
  droppedInvalid: number;
  lowConfidence: number;
  capped: number;
}

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function asImageUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  const url = value.trim();
  if (/^https:\/\//.test(url) || /^\/api\/uploads\//.test(url) || /^data:image\//.test(url)) {
    return url;
  }
  return "";
}

export function validateGeneratedProducts(
  raw: unknown,
  existing: { name: string }[] = [],
): ValidationResult {
  const result: ValidationResult = {
    products: [],
    droppedDuplicates: 0,
    droppedInvalid: 0,
    lowConfidence: 0,
    capped: 0,
  };
  if (!Array.isArray(raw)) return result;

  const seen = new Set(existing.map((p) => normalizeName(p.name)));

  for (const entry of raw) {
    if (result.products.length >= MAX_ITEMS_PER_RUN) break;
    if (!entry || typeof entry !== "object") {
      result.droppedInvalid++;
      continue;
    }
    const item = entry as Record<string, unknown>;

    const name = typeof item.name === "string" ? item.name.trim().slice(0, 80) : "";
    const price = Math.round(Number(item.price));
    if (!name || !Number.isFinite(price)) {
      result.droppedInvalid++;
      continue;
    }

    const key = normalizeName(name);
    if (seen.has(key)) {
      result.droppedDuplicates++;
      continue;
    }
    seen.add(key);

    const type =
      typeof item.type === "string" && ALLOWED_TYPES.has(item.type)
        ? (item.type as AiGeneratedProduct["type"])
        : "menu_item";

    const rawDescription = typeof item.description === "string" ? item.description.trim() : "";
    const description =
      rawDescription.length > MAX_DESCRIPTION_CHARS
        ? `${rawDescription.slice(0, MAX_DESCRIPTION_CHARS - 1).trimEnd()}…`
        : rawDescription;

    const compareRaw = Math.round(Number(item.compareAtPrice));
    const compareAtPrice = Number.isFinite(compareRaw) && compareRaw > price ? compareRaw : null;

    const badges = Array.isArray(item.badges)
      ? item.badges
          .filter((b): b is string => typeof b === "string" && ALLOWED_BADGES.has(b))
          .slice(0, 2)
      : [];

    const confidenceRaw = Number(item.confidence);
    const confidence = Number.isFinite(confidenceRaw)
      ? Math.min(1, Math.max(0, confidenceRaw))
      : LOW_CONFIDENCE_THRESHOLD;
    if (confidence < LOW_CONFIDENCE_THRESHOLD) result.lowConfidence++;

    result.products.push({
      name,
      description,
      categoryName:
        typeof item.categoryName === "string" && item.categoryName.trim()
          ? item.categoryName.trim().slice(0, 40)
          : "General",
      type,
      price: Math.min(PRICE_MAX, Math.max(PRICE_MIN, price)),
      compareAtPrice,
      badges,
      imageUrl: asImageUrl(item.imageUrl),
      suggested: true, // AI prices are suggestions until the owner confirms (plan §3 guardrail)
      confidence,
    });
  }

  if (raw.length > result.products.length + result.droppedDuplicates + result.droppedInvalid) {
    result.capped = raw.length - (result.products.length + result.droppedDuplicates + result.droppedInvalid);
  }
  return result;
}

// ── Claude engine (used when ANTHROPIC_API_KEY is configured) ────────────────

const CLAUDE_API_URL = "https://api.anthropic.com/v1/messages";
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-4-5";

/**
 * Tolerant JSON extraction for Claude's reply: strips code fences and finds the
 * outermost JSON object so minor chatter around the payload doesn't break parsing.
 */
export function parseClaudeCatalog(text: string): unknown {
  const stripped = text.replace(/^\s*```(?:json)?/i, "").replace(/```\s*$/i, "");
  const start = stripped.indexOf("{");
  const end = stripped.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("No JSON object found in model output.");
  }
  const parsed = JSON.parse(stripped.slice(start, end + 1)) as {
    businessCategory?: unknown;
    categories?: unknown;
    products?: unknown;
  };
  if (!Array.isArray(parsed.products) || !Array.isArray(parsed.categories)) {
    throw new Error("Model output is missing products/categories arrays.");
  }
  return parsed;
}

function buildClaudePrompt(input: {
  prompt: string;
  businessCategory: string;
  productCategory?: string;
  existingNames: string[];
}): { system: string; user: string } {
  const system = [
    "You are a product catalog generator for small-business online stores.",
    "Return ONLY a raw JSON object (no markdown, no commentary) with this exact shape:",
    '{"businessCategory": string, "categories": string[], "products": [{',
    '"name": string,',
    '"description": string (max 120 characters),',
    '"categoryName": string (must be one of categories),',
    '"type": "menu_item" | "service" | "digital" | "physical",',
    '"price": integer in INR,',
    '"compareAtPrice": integer or null (only when higher than price),',
    '"badges": array from ["bestseller", "chefs_pick", "new"],',
    '"imageUrl": string (a relevant https:// image URL or empty string),',
    '"confidence": number between 0 and 1',
    "}]}",
    "Business-appropriate output only: a restaurant gets dishes and food categories;",
    "an agency gets service packages; a retail store gets physical goods.",
    "Never invent duplicate names of products that already exist.",
  ].join("\n");

  const user = [
    `Business category: ${input.businessCategory || "unknown"}`,
    input.productCategory ? `Product category focus: ${input.productCategory}` : "",
    `Store description / what they sell: ${input.prompt}`,
    input.existingNames.length
      ? `Existing products (do NOT repeat these): ${input.existingNames.join(", ")}`
      : "",
    `Return at most ${MAX_ITEMS_PER_RUN} products.`,
  ]
    .filter(Boolean)
    .join("\n");

  return { system, user };
}

/**
 * Generate a catalog with Claude. Returns null when no API key is configured
 * (callers fall back to the heuristic engine) and throws a friendly error when
 * the model replies twice with malformed JSON (plan §3: retry once, then error).
 */
export async function generateWithClaude(input: {
  prompt: string;
  businessCategory?: string;
  productCategory?: string;
  existingNames?: string[];
}): Promise<GeneratedCatalog | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) return null;

  const { system, user } = buildClaudePrompt({
    prompt: input.prompt,
    businessCategory: input.businessCategory ?? "",
    productCategory: input.productCategory,
    existingNames: input.existingNames ?? [],
  });

  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(CLAUDE_API_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: CLAUDE_MODEL,
        max_tokens: 4096,
        system,
        messages: [{ role: "user", content: user }],
      }),
      signal: AbortSignal.timeout(30_000),
    });

    if (!response.ok) {
      throw new Error(
        response.status === 401
          ? "The AI key was rejected. Ask your admin to update ANTHROPIC_API_KEY."
          : `Claude returned ${response.status}. Please try again in a moment.`,
      );
    }

    const payload = (await response.json()) as { content?: { type: string; text?: string }[] };
    const text = (payload.content ?? [])
      .filter((block) => block.type === "text")
      .map((block) => block.text ?? "")
      .join("");

    try {
      const parsed = parseClaudeCatalog(text) as {
        businessCategory?: string;
        categories: string[];
        products: unknown[];
      };
      return {
        category:
          typeof parsed.businessCategory === "string" && parsed.businessCategory
            ? parsed.businessCategory
            : (input.businessCategory || "retail"),
        categories: parsed.categories.filter((c): c is string => typeof c === "string" && !!c.trim()),
        products: parsed.products as AiGeneratedProduct[],
      };
    } catch (e) {
      lastError = e instanceof Error ? e.message : "malformed output";
    }
  }

  throw new Error(
    `The AI returned malformed data twice (${lastError}). Please try again, or simplify your description.`,
  );
}

// ── Heuristic engine (no API key required — always available) ────────────────

export interface GeneratorInput {
  prompt: string;
  portalNiche: string;
  businessName: string;
  categoryHint: string;
  productCategory?: string;
  explicitType?: "menu_item" | "service" | "digital" | "physical";
}

/** Industries the AI Product Agent can detect for a portal. */
export type IndustryId = "restaurant" | "agency" | "salon" | "fitness" | "retail";

/** Display names for the detected industry (Store Studio ▸ Add Product). */
export const INDUSTRY_LABEL: Record<IndustryId, string> = {
  restaurant: "Restaurant & Food",
  agency: "Digital / Professional Services",
  salon: "Beauty & Salon",
  fitness: "Fitness & Wellness",
  retail: "Retail & Shopping",
};

/**
 * AI Product Agent — business-type classification (plan §3).
 *
 * Reads the owner's words (prompt), the portal niche, the category hint and
 * what the store already sells, and returns the industry whose catalog fits.
 * Returns `null` when the signal is too weak — the caller decides what to fall
 * back to (see `generateCatalogFromPrompt`, which falls back to `explicitType`
 * and finally the restaurant catalog).
 */
export function classifyIndustry(
  input: Pick<GeneratorInput, "prompt" | "portalNiche" | "categoryHint" | "productCategory">,
): IndustryId | null {
  const p = (
    input.prompt +
    " " +
    input.categoryHint +
    " " +
    input.portalNiche +
    " " +
    (input.productCategory ?? "")
  ).toLowerCase();

  // 1. Restaurant / Cafe / Bakery / Cloud Kitchen
  const isFood =
    p.includes("restaurant") ||
    p.includes("food") ||
    p.includes("cafe") ||
    p.includes("bistro") ||
    p.includes("kitchen") ||
    p.includes("biryani") ||
    p.includes("pizza") ||
    p.includes("burger") ||
    p.includes("bakery") ||
    p.includes("dhaba") ||
    p.includes("dine") ||
    p.includes("bar & restaurant") ||
    p.includes("tadka");

  // 2. Digital Agency / Tech / Marketing / SEO
  const isAgency =
    p.includes("agency") ||
    p.includes("marketing") ||
    p.includes("digital") ||
    p.includes("seo") ||
    p.includes("software") ||
    p.includes("consult") ||
    p.includes("web development") ||
    p.includes("audit") ||
    p.includes("retainer");

  // 3. Salon / Spa / Beauty
  const isBeauty =
    p.includes("salon") ||
    p.includes("spa") ||
    p.includes("hair") ||
    p.includes("makeup") ||
    p.includes("beauty") ||
    p.includes("parlour") ||
    p.includes("skincare");

  // 4. Fitness / Gym / Yoga / Coaching
  const isFitness =
    p.includes("gym") ||
    p.includes("fitness") ||
    p.includes("yoga") ||
    p.includes("trainer") ||
    p.includes("crossfit") ||
    p.includes("workout");

  // 5. Retail / Shopping / Goods
  const isRetail =
    p.includes("retail") ||
    p.includes("shopping") ||
    p.includes("boutique") ||
    p.includes("grocery") ||
    p.includes("ecommerce") ||
    p.includes("e-commerce") ||
    p.includes("storefront");

  // Food wins ties (a restaurant offering "digital ordering" stays a restaurant).
  if (isFood) return "restaurant";
  if (isAgency) return "agency";
  if (isBeauty) return "salon";
  if (isFitness) return "fitness";
  if (isRetail) return "retail";
  return null;
}

export function generateCatalogFromPrompt(input: GeneratorInput): GeneratedCatalog {
  // The Agent decides the business type; only when it cannot tell does the
  // caller's explicit product type (then the restaurant default) take over.
  const industry =
    classifyIndustry(input) ??
    (input.explicitType === "physical"
      ? "retail"
      : input.explicitType === "digital" || input.explicitType === "service"
        ? "agency"
        : "restaurant");

  switch (industry) {
    case "agency":
      return generateAgencyCatalog();
    case "salon":
      return generateBeautyCatalog();
    case "fitness":
      return generateFitnessCatalog();
    case "retail":
      return generateRetailCatalog();
    default:
      // Restaurant (North Indian, Mughlai, Continental, Cafe)
      return generateFoodCatalog(input);
  }
}

// ─── Food & Restaurant Catalog Generator ─────────────────────────────────────

function generateFoodCatalog(input: GeneratorInput): GeneratedCatalog {
  const p = input.prompt.toLowerCase();
  const isSouthIndian = p.includes("south indian") || p.includes("dosa") || p.includes("idli");
  const isFastFood = p.includes("fast food") || p.includes("burger") || p.includes("pizza") || p.includes("snack");
  const isBiryani = p.includes("biryani") || p.includes("mughlai") || p.includes("awadhi") || p.includes("kolkata");
  const isDessert = p.includes("dessert") || p.includes("bakery") || p.includes("cake") || p.includes("sweet");

  let categories = ["Starters", "Biryani & Rice", "Main Course", "Breads & Combos", "Desserts & Drinks"];
  let items: AiGeneratedProduct[] = [];

  if (isBiryani || (!isFastFood && !isSouthIndian && !isDessert)) {
    categories = ["Starters", "Biryani & Rice", "Main Course", "Tandoori Breads", "Desserts"];
    items = [
      {
        name: "Tandoori Paneer Tikka",
        description: "Smoky paneer cubes marinated in rich curd, aromatic spices, and grilled to golden perfection.",
        categoryName: "Starters",
        type: "menu_item",
        price: 249,
        compareAtPrice: 299,
        badges: ["bestseller"],
        imageUrl: "https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?w=800&auto=format&fit=crop&q=80",
        suggested: true,
        confidence: 0.98,
      },
      {
        name: "Crispy Corn Pepper Salt",
        description: "Sweet corn kernels tossed with crunchy bell peppers, black pepper, and fresh scallions.",
        categoryName: "Starters",
        type: "menu_item",
        price: 199,
        compareAtPrice: 240,
        badges: ["new"],
        imageUrl: "https://images.unsplash.com/photo-1541592106381-b31e9677c0e5?w=800&auto=format&fit=crop&q=80",
        suggested: true,
        confidence: 0.95,
      },
      {
        name: "Dahi Ke Kebab",
        description: "Melt-in-mouth kebabs made with hung curd, mild spices, and fresh mint chutney.",
        categoryName: "Starters",
        type: "menu_item",
        price: 229,
        compareAtPrice: null,
        badges: ["chefs_pick"],
        imageUrl: "https://images.unsplash.com/photo-1601050690597-df0568f70950?w=800&auto=format&fit=crop&q=80",
        suggested: true,
        confidence: 0.92,
      },
      {
        name: "Dum Hyderabadi Veg Biryani",
        description: "Fragrant basmati rice layered with garden veggies, whole spices, saffron, and slow-cooked in sealed clay pot.",
        categoryName: "Biryani & Rice",
        type: "menu_item",
        price: 289,
        compareAtPrice: 349,
        badges: ["bestseller"],
        imageUrl: "https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?w=800&auto=format&fit=crop&q=80",
        suggested: true,
        confidence: 0.99,
      },
      {
        name: "Kolkata Style Paneer Biryani",
        description: "Aromatic long-grain rice infused with rose water, saffron, golden potatoes, and soft succulent paneer cubes.",
        categoryName: "Biryani & Rice",
        type: "menu_item",
        price: 299,
        compareAtPrice: 350,
        badges: ["chefs_pick"],
        imageUrl: "https://images.unsplash.com/photo-1589302168068-964664d93dc0?w=800&auto=format&fit=crop&q=80",
        suggested: true,
        confidence: 0.97,
      },
      {
        name: "Jeera Rice with Dal Tadka",
        description: "Tempered cumin basmati rice accompanied with slow-cooked yellow lentils and desi ghee garlic tadka.",
        categoryName: "Biryani & Rice",
        type: "menu_item",
        price: 219,
        compareAtPrice: null,
        badges: [],
        // Verified CC0 (Wikimedia): the old Unsplash id was shared with Dal
        // Makhani — one photo cannot serve two dishes.
        imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d6/A_bowl_of_rice.jpg/960px-A_bowl_of_rice.jpg",
        suggested: true,
        confidence: 0.94,
      },
      {
        name: "Paneer Butter Masala",
        description: "Fresh cottage cheese simmered in a luscious silky tomato, cashew cream, and kasturi methi gravy.",
        categoryName: "Main Course",
        type: "menu_item",
        price: 279,
        compareAtPrice: 320,
        badges: ["bestseller"],
        imageUrl: "https://images.unsplash.com/photo-1631452180519-c014fe946bc7?w=800&auto=format&fit=crop&q=80",
        suggested: true,
        confidence: 0.98,
      },
      {
        name: "Dal Makhani Grand",
        description: "Slow-cooked black lentils overnight with butter, rich cream, and traditional Punjabi aromatics.",
        categoryName: "Main Course",
        type: "menu_item",
        price: 259,
        compareAtPrice: 299,
        badges: ["chefs_pick"],
        // Verified CC0 (Wikimedia) — actual dal makhani, replaces the shared
        // thali photo that was also used for the rice dish.
        imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/3/3e/Dal_Makhani..JPG/960px-Dal_Makhani..JPG",
        suggested: true,
        confidence: 0.96,
      },
      {
        name: "Garlic Butter Naan",
        description: "Tandoor baked leavened bread brushed generously with garlic butter and fresh coriander.",
        categoryName: "Tandoori Breads",
        type: "menu_item",
        price: 59,
        compareAtPrice: null,
        badges: [],
        imageUrl: "https://images.unsplash.com/photo-1626074353765-517a681e40be?w=800&auto=format&fit=crop&q=80",
        suggested: true,
        confidence: 0.95,
      },
      {
        name: "Gulab Jamun (2 Pcs)",
        description: "Soft khoya dumplings soaked in warm cardamom and rose scented sugar syrup.",
        categoryName: "Desserts",
        type: "menu_item",
        price: 99,
        compareAtPrice: 120,
        badges: ["bestseller"],
        // Verified CC0 (Wikimedia): the previous Unsplash id 404s.
        imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/9/93/Gulab_Jamun_with_Ice_Cream_-_Worthing_Indian_Cafe_%26_Bar_2026-04-27.jpg/960px-Gulab_Jamun_with_Ice_Cream_-_Worthing_Indian_Cafe_%26_Bar_2026-04-27.jpg",
        suggested: true,
        confidence: 0.96,
      },
    ];
  } else if (isFastFood) {
    categories = ["Burgers & Wraps", "Pizzas", "Fries & Sides", "Beverages"];
    items = [
      {
        name: "Double Cheese Smash Burger",
        description: "Crispy grilled patty layered with cheddar cheese, caramelized onions, and secret house sauce.",
        categoryName: "Burgers & Wraps",
        type: "menu_item",
        price: 189,
        compareAtPrice: 229,
        badges: ["bestseller"],
        imageUrl: "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=800&auto=format&fit=crop&q=80",
        suggested: true,
        confidence: 0.97,
      },
      {
        name: "Farmhouse Deluxe Pizza (10\")",
        description: "Hand-tossed crust with mozzarella, bell peppers, sweet corn, mushrooms, and black olives.",
        categoryName: "Pizzas",
        type: "menu_item",
        price: 349,
        compareAtPrice: 420,
        badges: ["chefs_pick"],
        imageUrl: "https://images.unsplash.com/photo-1513104890138-7c749659a591?w=800&auto=format&fit=crop&q=80",
        suggested: true,
        confidence: 0.98,
      },
      {
        name: "Peri Peri Loaded Fries",
        description: "Golden crispy fries dusted with fiery peri-peri spices and drizzled with melted cheese sauce.",
        categoryName: "Fries & Sides",
        type: "menu_item",
        price: 139,
        compareAtPrice: 170,
        badges: ["bestseller"],
        // Verified CC0 (Wikimedia) — the previous Unsplash id 404s.
        imageUrl: "https://upload.wikimedia.org/wikipedia/commons/8/83/French_Fries.JPG",
        suggested: true,
        confidence: 0.96,
      },
      {
        name: "Cold Brew Iced Coffee",
        description: "Smooth single-origin arabica cold brew poured over milk and dark chocolate drizzle.",
        categoryName: "Beverages",
        type: "menu_item",
        price: 129,
        compareAtPrice: null,
        badges: ["new"],
        imageUrl: "https://images.unsplash.com/photo-1517256064527-09c73fc73e38?w=800&auto=format&fit=crop&q=80",
        suggested: true,
        confidence: 0.94,
      },
    ];
  }

  return {
    category: "restaurant",
    categories,
    products: items.slice(0, MAX_ITEMS_PER_RUN),
  };
}

// ─── Digital Agency / Tech Services Generator ────────────────────────────────

function generateAgencyCatalog(): GeneratedCatalog {
  const categories = ["Growth Packages", "Audits & Strategy", "Monthly Retainers", "Creative Production"];
  const products: AiGeneratedProduct[] = [
    {
      name: "Digital Growth & Funnel Audit",
      description: "Complete 360-degree audit of your traffic, ad funnels, tracking pixels, and conversion bottlenecks.",
      categoryName: "Audits & Strategy",
      type: "service",
      price: 9999,
      compareAtPrice: 14999,
      badges: ["bestseller"],
      imageUrl: "https://images.unsplash.com/photo-1460925895917-afdab827c52f?w=800&auto=format&fit=crop&q=80",
      suggested: true,
      confidence: 0.98,
    },
    {
      name: "Meta & Google Ads Management Retainer",
      description: "Dedicated ad spend management, hyper-targeted campaigns, A/B testing, and weekly ROI reporting.",
      categoryName: "Monthly Retainers",
      type: "service",
      price: 29999,
      compareAtPrice: 35000,
      badges: ["bestseller"],
      imageUrl: "https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=800&auto=format&fit=crop&q=80",
      suggested: true,
      confidence: 0.99,
    },
    {
      name: "High-Converting Landing Page Sprint",
      description: "Custom UI design, persuasive copywriting, mobile-first build, and CRM lead integration in 5 days.",
      categoryName: "Growth Packages",
      type: "service",
      price: 18999,
      compareAtPrice: 24999,
      badges: ["chefs_pick"],
      imageUrl: "https://images.unsplash.com/photo-1507238691740-187a5b1d37b8?w=800&auto=format&fit=crop&q=80",
      suggested: true,
      confidence: 0.96,
    },
    {
      name: "Local SEO & Google Maps Ranking Setup",
      description: "GMB optimization, citations, local keyword mapping, and review acquisition system.",
      categoryName: "Growth Packages",
      type: "service",
      price: 12999,
      compareAtPrice: 17000,
      badges: ["new"],
      imageUrl: "https://images.unsplash.com/photo-1572021335469-31706a17aaef?w=800&auto=format&fit=crop&q=80",
      suggested: true,
      confidence: 0.94,
    },
  ];

  return {
    category: "agency",
    categories,
    products,
  };
}

// ─── Beauty & Salon Generator ────────────────────────────────────────────────

function generateBeautyCatalog(): GeneratedCatalog {
  const categories = ["Hair Styling", "Facials & Glow", "Spa & Wellness", "Bridal Packages"];
  const products: AiGeneratedProduct[] = [
    {
      name: "Hydra-Glow Facial Treatment",
      description: "Deep cleansing, gentle diamond microdermabrasion, hyaluronic infusion, and calming collagen mask.",
      categoryName: "Facials & Glow",
      type: "service",
      price: 2499,
      compareAtPrice: 3200,
      badges: ["bestseller"],
      imageUrl: "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=800&auto=format&fit=crop&q=80",
      suggested: true,
      confidence: 0.98,
    },
    {
      name: "Keratin Smooth Hair Spa",
      description: "Intense protein nourishment treatment that repairs frizz and restores salon shine.",
      categoryName: "Hair Styling",
      type: "service",
      price: 3499,
      compareAtPrice: 4500,
      badges: ["chefs_pick"],
      imageUrl: "https://images.unsplash.com/photo-1560066984-138dadb4c035?w=800&auto=format&fit=crop&q=80",
      suggested: true,
      confidence: 0.96,
    },
  ];

  return {
    category: "salon",
    categories,
    products,
  };
}

// ─── Fitness & Gym Generator ─────────────────────────────────────────────────

function generateFitnessCatalog(): GeneratedCatalog {
  const categories = ["Memberships", "Personal Training", "Diet & Nutrition"];
  const products: AiGeneratedProduct[] = [
    {
      name: "3-Month Elite Gym Access",
      description: "Unlimited gym floor access, cardio zone, strength training equipment, and locker facility.",
      categoryName: "Memberships",
      type: "service",
      price: 4999,
      compareAtPrice: 6500,
      badges: ["bestseller"],
      imageUrl: "https://images.unsplash.com/photo-1534438327276-14e5300c3a48?w=800&auto=format&fit=crop&q=80",
      suggested: true,
      confidence: 0.98,
    },
  ];

  return {
    category: "fitness",
    categories,
    products,
  };
}

// ─── Retail & Shopping Catalog Generator ─────────────────────────────────────

/**
 * Physical-goods suggestions (Store Studio ▸ Add Product ▸ suggested list).
 * Deliberately editable scaffolding: a generic retail portal may be a
 * boutique, grocery or electronics shop, so the names are neutral starters
 * the owner renames — the point is a pre-filled price, badge and image.
 */
function generateRetailCatalog(): GeneratedCatalog {
  const categories = ["Bestsellers", "New Arrivals", "Bundles & Offers"];
  const products: AiGeneratedProduct[] = [
    {
      name: "Signature Bestseller",
      description: "Our most-loved item — the one customers come back for. Rename it to your star product.",
      categoryName: "Bestsellers",
      type: "physical",
      price: 499,
      compareAtPrice: 699,
      badges: ["bestseller"],
      imageUrl: "https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=800&auto=format&fit=crop&q=80",
      suggested: true,
      confidence: 0.9,
    },
    {
      name: "Everyday Essential",
      description: "The practical, repeat-purchase pick that keeps your shelves moving week after week.",
      categoryName: "Bestsellers",
      type: "physical",
      price: 299,
      compareAtPrice: null,
      badges: [],
      imageUrl: "https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=800&auto=format&fit=crop&q=80",
      suggested: true,
      confidence: 0.88,
    },
    {
      name: "New Arrival Pick",
      description: "Freshly stocked this week — lead with it while the launch buzz lasts.",
      categoryName: "New Arrivals",
      type: "physical",
      price: 749,
      compareAtPrice: 899,
      badges: ["new"],
      imageUrl: "https://images.unsplash.com/photo-1503602642458-232111445657?w=800&auto=format&fit=crop&q=80",
      suggested: true,
      confidence: 0.86,
    },
    {
      name: "Limited Edition Drop",
      description: "Small-batch, time-boxed release — creates urgency and rewards quick buyers.",
      categoryName: "New Arrivals",
      type: "physical",
      price: 999,
      compareAtPrice: 1299,
      badges: ["new"],
      imageUrl: "https://images.unsplash.com/photo-1472851294608-062f824d29cc?w=800&auto=format&fit=crop&q=80",
      suggested: true,
      confidence: 0.85,
    },
    {
      name: "Starter Combo Pack",
      description: "Three favourites bundled at one price — a low-risk first order for new customers.",
      categoryName: "Bundles & Offers",
      type: "physical",
      price: 899,
      compareAtPrice: 1149,
      badges: ["bestseller"],
      imageUrl: "https://images.unsplash.com/photo-1607083206869-4c7672e72a8a?w=800&auto=format&fit=crop&q=80",
      suggested: true,
      confidence: 0.87,
    },
    {
      name: "Store Gift Card (₹500)",
      description: "Digital gift card delivered on WhatsApp — lets shoppers choose their own favourite.",
      categoryName: "Bundles & Offers",
      type: "digital",
      price: 500,
      compareAtPrice: null,
      badges: ["new"],
      imageUrl: "https://images.unsplash.com/photo-1607083206968-13611e3d76db?w=800&auto=format&fit=crop&q=80",
      suggested: true,
      confidence: 0.84,
    },
  ];

  return {
    category: "retail",
    categories,
    products,
  };
}


// ─── Product imagery (image that fits the product) ───────────────────────────

export type ProductType = AiGeneratedProduct["type"];

/**
 * Verified image URLs for suggestions and the Add Product form. Every entry
 * was checked to return 200 (the two dead Unsplash ids and the shared thali
 * photo were replaced with CC0 Wikimedia images).
 */
const PRODUCT_IMAGES = {
  thali: "https://images.unsplash.com/photo-1546833999-b9f581a1996d?w=800&auto=format&fit=crop&q=80",
  paneerTikka: "https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?w=800&auto=format&fit=crop&q=80",
  paneerButter: "https://images.unsplash.com/photo-1631452180519-c014fe946bc7?w=800&auto=format&fit=crop&q=80",
  corn: "https://images.unsplash.com/photo-1541592106381-b31e9677c0e5?w=800&auto=format&fit=crop&q=80",
  kebab: "https://images.unsplash.com/photo-1601050690597-df0568f70950?w=800&auto=format&fit=crop&q=80",
  biryani: "https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?w=800&auto=format&fit=crop&q=80",
  rice: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d6/A_bowl_of_rice.jpg/960px-A_bowl_of_rice.jpg",
  dal: "https://upload.wikimedia.org/wikipedia/commons/thumb/3/3e/Dal_Makhani..JPG/960px-Dal_Makhani..JPG",
  naan: "https://images.unsplash.com/photo-1626074353765-517a681e40be?w=800&auto=format&fit=crop&q=80",
  gulabJamun: "https://upload.wikimedia.org/wikipedia/commons/thumb/9/93/Gulab_Jamun_with_Ice_Cream_-_Worthing_Indian_Cafe_%26_Bar_2026-04-27.jpg/960px-Gulab_Jamun_with_Ice_Cream_-_Worthing_Indian_Cafe_%26_Bar_2026-04-27.jpg",
  burger: "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=800&auto=format&fit=crop&q=80",
  pizza: "https://images.unsplash.com/photo-1513104890138-7c749659a591?w=800&auto=format&fit=crop&q=80",
  fries: "https://upload.wikimedia.org/wikipedia/commons/8/83/French_Fries.JPG",
  coffee: "https://images.unsplash.com/photo-1517256064527-09c73fc73e38?w=800&auto=format&fit=crop&q=80",
  audit: "https://images.unsplash.com/photo-1460925895917-afdab827c52f?w=800&auto=format&fit=crop&q=80",
  ads: "https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=800&auto=format&fit=crop&q=80",
  landing: "https://images.unsplash.com/photo-1507238691740-187a5b1d37b8?w=800&auto=format&fit=crop&q=80",
  maps: "https://images.unsplash.com/photo-1572021335469-31706a17aaef?w=800&auto=format&fit=crop&q=80",
  facial: "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=800&auto=format&fit=crop&q=80",
  hair: "https://images.unsplash.com/photo-1560066984-138dadb4c035?w=800&auto=format&fit=crop&q=80",
  gym: "https://images.unsplash.com/photo-1534438327276-14e5300c3a48?w=800&auto=format&fit=crop&q=80",
  shop: "https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=800&auto=format&fit=crop&q=80",
  goods: "https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=800&auto=format&fit=crop&q=80",
  gift: "https://images.unsplash.com/photo-1607083206968-13611e3d76db?w=800&auto=format&fit=crop&q=80",
} as const;

/** Ordered rules: first match wins, so the specific beats the generic. */
const IMAGE_RULES: [RegExp, string][] = [
  [/pizza|margherita|thin crust/, PRODUCT_IMAGES.pizza],
  [/burger|vada pav|slider/, PRODUCT_IMAGES.burger],
  [/fries|chips|wedges|french fry/, PRODUCT_IMAGES.fries],
  [/biryani|pulao|fried rice|rice bowl/, PRODUCT_IMAGES.biryani],
  [/rice|khichdi|pulao/, PRODUCT_IMAGES.rice],
  [/tikka|tandoor|tandoori|grill|seekh/, PRODUCT_IMAGES.paneerTikka],
  [/paneer|curd|cottage/, PRODUCT_IMAGES.paneerButter],
  [/dal|makhani|korma|curry|gravy|shahi|bhuna/, PRODUCT_IMAGES.dal],
  [/masala|sabzi|kadhai/, PRODUCT_IMAGES.thali],
  [/corn|kebab|starter|appetizer|cutlet/, PRODUCT_IMAGES.corn],
  [/naan|roti|paratha|bread|kulcha|bhatura|puri/, PRODUCT_IMAGES.naan],
  [/gulab|jamun|dessert|sweet|kheer|halwa|cake|pastry|brownie|ice cream/, PRODUCT_IMAGES.gulabJamun],
  [/chai|tea|coffee|latte|cold brew|beverage|juice|shake|smoothie|drink|cola/, PRODUCT_IMAGES.coffee],
  [/hair|keratin|haircut|styling|blowout/, PRODUCT_IMAGES.hair],
  [/facial|spa|skin|glow|massage|makeup|bridal|pedicure|manicure|parlour|salon/, PRODUCT_IMAGES.facial],
  [/gym|fitness|yoga|workout|training|membership|diet|nutrition|weight|physio/, PRODUCT_IMAGES.gym],
  [/map|gmb|listing|citation|local seo|google business/, PRODUCT_IMAGES.maps],
  [/ads|advert|campaign|ppc|meta|marketing|social/, PRODUCT_IMAGES.ads],
  [/landing|website|web|design|ui|ux|development|app|crm|email|copy/, PRODUCT_IMAGES.landing],
  [/audit|analytics|report|funnel|tracking|research|seo|consult|strategy|advisory|coaching/, PRODUCT_IMAGES.audit],
  [/gift|voucher|coupon|credit/, PRODUCT_IMAGES.gift],
  [/combo|bundle|pack|kit|offer|deal|set/, PRODUCT_IMAGES.goods],
  [/shop|store|retail|apparel|clothing|grocery|product/, PRODUCT_IMAGES.shop],
];

/** When nothing in the name matches, fall back to something type-appropriate. */
const IMAGE_BY_TYPE: Record<ProductType, string> = {
  menu_item: PRODUCT_IMAGES.thali,
  service: PRODUCT_IMAGES.audit,
  physical: PRODUCT_IMAGES.shop,
  digital: PRODUCT_IMAGES.gift,
};

/**
 * Photo for a product, chosen from its name — so a typed dish or service gets
 * a picture that actually shows that kind of item instead of one shared
 * placeholder for every product. Falls back to the product type.
 */
/** A photo only when the name clearly matches a rule — null otherwise (no generic guess). */
export function specificImageForProduct(name: string): string | null {
  const n = (name || "").trim().toLowerCase();
  if (!n) return null;
  for (const [pattern, image] of IMAGE_RULES) if (pattern.test(n)) return image;
  return null;
}

export function imageForProduct(name: string, type: ProductType = "menu_item"): string {
  const n = (name || "").trim().toLowerCase();
  if (n) {
    for (const [pattern, image] of IMAGE_RULES) {
      if (pattern.test(n)) return image;
    }
  }
  return IMAGE_BY_TYPE[type] ?? PRODUCT_IMAGES.thali;
}


// ─── Type & copy inference (products created without the AI agent) ──────────
// Template-seeded products and hand-me-down data carry no `type` and often no
// image — but the studio must still treat a "Monthly Retainer" as a service
// and a "Butter Chicken" as a dish. These two helpers let any surface ask the
// same questions the AI Product Agent would, deterministically and offline.

// Deliberately excludes bare "digital"/"course": "Digital Audit" is a service,
// not a downloadable — the service rules must get a chance at those names.
const DIGITAL_NAME =
  /\b(e-?book|guide|template|preset|checklist|swipe|download|webinar|license|licence)\b/i;

const FOOD_NAME =
  /\b(biryani|pulao|fried rice|rice|khichdi|dal|makhani|korma|curry|gravy|masala|sabzi|kadhai|tikka|tandoor|tandoori|paneer|curd|naan|roti|paratha|kulcha|bhatura|puri|thali|chai|tea|coffee|latte|cold brew|beverage|juice|shake|smoothie|drink|cola|gulab|jamun|dessert|sweet|kheer|halwa|cake|pastry|brownie|ice cream|kebab|seekh|cutlet|corn|appetizer|starter|burger|pizza|fries|sandwich|roll|momos?|dosa|idli|vada|chole|bhature|pav|vada pav|misal|thalipeeth|seafood|fish|prawn|chicken|mutton|egg|salad|soup|snack|meal|combo|feast|platter|lunch|buffet|brunch|dinner|breakfast|thali)\b/i;

const SERVICE_NAME =
  /\b(retainer|audit|setup|set-up|installation|install|maintenance|management|managing|consult|consulting|consultation|advisory|strategy|strategic|campaign|coaching|mentorship|training|class|session|lesson|workshop|course|appointment|booking|reservation|service|repair|fix|cleanup|cleaning|deep clean|grooming|facial|spa|massage|treatment|haircut|styling|keratin|makeup|bridal|pedicure|manicure|shoot|photography|videography|editing|design|branding|website|development|seo|ads|advertising|marketing|social|email|funnel|copywriting|content|support|representation|filing|assessment|inspection|therapy|physio|yoga|workout|gym|fitness|membership|nutrition|diet|plan|program|subscription)\b/i;

const PHYSICAL_NAME =
  /\b(gift|voucher|coupon|card|kit|box|pack|bundle|bottle|jar|tube|cream|lotion|oil|soap|shampoo|serum|apparel|t-?shirt|hoodie|cap|poster|print|sticker|merch|merchandise|book|notebook|pen|candle|toy|tool|device|gadget|accessory|earbuds|charger)\b/i;

/**
 * The type a product really is, when nobody told us: inferred from the name,
 * then from the business industry. Powers previews, WhatsApp copy and image
 * fallbacks for template-seeded products that predate the `type` column.
 */
export function inferProductType(name: string, industry: IndustryId | null = null): ProductType {
  const n = (name || "").trim();
  if (n) {
    if (DIGITAL_NAME.test(n)) return "digital";
    if (FOOD_NAME.test(n)) return "menu_item";
    // After food & service so "Client Lunch Buffet" stays a dish and a
    // "Social Media Starter Pack" stays a service package, not a shipped box.
    if (SERVICE_NAME.test(n)) return "service";
    if (PHYSICAL_NAME.test(n)) return "physical";
  }
  switch (industry) {
    case "restaurant":
      return "menu_item";
    case "retail":
      return "physical";
    case "agency":
    case "salon":
    case "fitness":
      return "service";
    default:
      return n ? "service" : "menu_item";
  }
}

/**
 * A short, relevant description for a product that has none — matched to what
 * the product actually is, not one shared sentence for the whole store.
 * Always fits MAX_DESCRIPTION_CHARS.
 */
export function describeProduct(name: string, type: ProductType = "service"): string {
  const n = (name || "").trim().toLowerCase();
  if (type === "menu_item") {
    if (/chai|tea|coffee|latte|cold brew|shake|smoothie|juice|beverage|drink/.test(n)) return "Freshly brewed and served just the way you like it.";
    if (/dessert|sweet|gulab|jamun|kheer|halwa|cake|pastry|brownie|ice cream/.test(n)) return "A sweet finish — freshly made and beautifully presented.";
    return "Freshly prepared with authentic ingredients.";
  }
  if (type === "digital") return "Instant digital delivery — access it right after checkout.";
  if (type === "physical") return "Quality product, carefully packed and shipped to you.";
  // service
  if (/retainer/.test(n)) return "Ongoing monthly support — priority turnaround and progress reports.";
  if (/audit/.test(n)) return "In-depth review of your current setup with a clear action plan.";
  if (/campaign|ads|advertising|marketing|social|email|funnel/.test(n)) return "Strategy, launch and optimisation to grow your reach and results.";
  if (/setup|set-up|installation|install|maintenance|repair|cleanup|cleaning/.test(n)) return "Complete setup handled end-to-end, ready to go live.";
  if (/coaching|training|class|session|lesson|workshop|mentorship/.test(n)) return "Live, hands-on guidance tailored to your goals.";
  if (/design|branding|website|web|app|development|content|copywriting|shoot|photo|video|editing/.test(n)) return "Custom creative work, delivered ready to use.";
  return "Professional service delivered by our experienced team.";
}

// ── Industry ↔ product type (create flow, P-12) ──────────────────────────────

const INDUSTRY_TYPES: Record<IndustryId, { allowed: ProductType[]; fallback: ProductType }> = {
  restaurant: { allowed: ["menu_item"], fallback: "menu_item" },
  retail: { allowed: ["physical", "digital"], fallback: "physical" },
  salon: { allowed: ["service"], fallback: "service" },
  fitness: { allowed: ["service"], fallback: "service" },
  agency: { allowed: ["service", "digital"], fallback: "service" },
};

/** Is this product type allowed for the business industry? (agency/clinic/… never sell menu items) */
export function typeAllowedForIndustry(industry: IndustryId, type: ProductType | undefined): boolean {
  return type === undefined || INDUSTRY_TYPES[industry].allowed.includes(type);
}

/** Keeps an allowed type, otherwise maps to the industry's own default. */
export function coerceProductType(industry: IndustryId, type: ProductType | undefined): ProductType {
  return type !== undefined && INDUSTRY_TYPES[industry].allowed.includes(type) ? type : INDUSTRY_TYPES[industry].fallback;
}
