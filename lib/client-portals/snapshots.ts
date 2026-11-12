// Client Portals â€” Snapshots (CP-9, CP-11, Â§12). Versioned JSON portal configurations:
// system templates (curated, clonable only), "My Snapshots" (saved from a portal) and
// imported files. Imports are schema- and version-validated and scanned for unsafe
// content; exports never contain customer data, orders or secrets.

import { pushAudit } from "./audit";
import { coerceProductType, imageForProduct, inferProductType } from "./ai-products";
import type { PreparedCatalogue } from "./catalogue";
import { categoryForPortal } from "./defaults";
import { buildDefaultSettings } from "./defaults";
import { mutatePortalsDb, uid } from "./store";
import { buildTemplateRecords } from "./templates";
import type {
  ClientPortal,
  PortalsDb,
  SnapshotConfig,
  SnapshotRecord,
} from "./types";

export const SNAPSHOT_SCHEMA_VERSION = 1;
export const MAX_IMPORT_BYTES = 512 * 1024;

// â”€â”€â”€ Variable substitution (Â§12) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export function snapshotVariables(portal: Pick<ClientPortal, "businessName" | "phone" | "address">): Record<string, string> {
  return {
    business_name: portal.businessName,
    phone: portal.phone,
    address: portal.address,
  };
}

export function substituteVariables<T>(value: T, vars: Record<string, string>): T {
  if (typeof value === "string") {
    return value.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (m, key: string) => vars[key] ?? m) as unknown as T;
  }
  if (Array.isArray(value)) return value.map((v) => substituteVariables(v, vars)) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = substituteVariables(v, vars);
    return out as unknown as T;
  }
  return value;
}

// â”€â”€â”€ Validation + unsafe-content scan (CP-11) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type ValidationResult =
  | { ok: true; config: SnapshotConfig; warnings: string[] }
  | { ok: false; errors: string[] };

const UNSAFE_PATTERNS: { re: RegExp; label: string }[] = [
  { re: /<\s*script/i, label: "script tag" },
  { re: /javascript\s*:/i, label: "javascript: URL" },
  { re: /data\s*:\s*text\/html/i, label: "data: HTML URL" },
  { re: /\bon(error|load|click)\s*=/i, label: "inline event handler" },
  { re: /\.(exe|sh|bat|cmd|apk|msi|scr)(\?|"|'|\s|$)/i, label: "executable URL" },
  { re: /(vbscript|file)\s*:/i, label: "unsafe protocol" },
];

function scanStrings(value: unknown, path: string, errors: string[]): void {
  if (typeof value === "string") {
    for (const { re, label } of UNSAFE_PATTERNS) {
      if (re.test(value)) errors.push(`Unsafe content (${label}) at ${path}.`);
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => scanStrings(v, `${path}[${i}]`, errors));
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) scanStrings(v, `${path}.${k}`, errors);
  }
}

export function validateSnapshot(raw: unknown): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: ["Snapshot must be a JSON object."] };
  }
  const src = raw as Partial<SnapshotConfig> & Record<string, unknown>;

  if (typeof src.schemaVersion !== "number") errors.push("Missing schemaVersion.");
  else if (src.schemaVersion > SNAPSHOT_SCHEMA_VERSION) {
    errors.push(`Unsupported schemaVersion ${src.schemaVersion} (this platform reads up to ${SNAPSHOT_SCHEMA_VERSION}).`);
  } else if (src.schemaVersion < SNAPSHOT_SCHEMA_VERSION) {
    warnings.push(`schemaVersion ${src.schemaVersion} was migrated to ${SNAPSHOT_SCHEMA_VERSION}.`);
  }
  if (typeof src.name !== "string" || src.name.trim() === "") errors.push("Missing snapshot name.");
  if (typeof src.category !== "string" || src.category.trim() === "") errors.push("Missing snapshot category.");
  if (!src.shop || typeof src.shop !== "object") errors.push("Missing shop configuration.");
  if (!src.app || typeof src.app !== "object") errors.push("Missing app configuration.");
  if (!src.whatsapp || typeof src.whatsapp !== "object") errors.push("Missing whatsapp configuration.");

  scanStrings(raw, "$", errors);

  if (errors.length > 0) return { ok: false, errors };
  const config = migrateSnapshot(src as SnapshotConfig);
  return { ok: true, config, warnings };
}

/** Older schema versions are migrated automatically (Â§12). */
export function migrateSnapshot(config: SnapshotConfig): SnapshotConfig {
  return {
    ...config,
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    thumbnail: config.thumbnail ?? "",
    setupGuideUrl: config.setupGuideUrl ?? "",
    shop: {
      theme: config.shop?.theme ?? { primary: "#EC4899", background: "#0A0A0F", accent: "#F472B6", style: "standard" },
      pages: config.shop?.pages ?? ["home"],
      layout: config.shop?.layout ?? { hero: "standard", sections: ["menu"], showPrices: true },
    },
    app: {
      name: config.app?.name ?? "{{business_name}}",
      icon: config.app?.icon ?? "",
      theme: config.app?.theme ?? { primary: "#EC4899", background: "#0A0A0F" },
      home: config.app?.home ?? ["menu", "orders"],
    },
    whatsapp: {
      greeting: config.whatsapp?.greeting ?? "Hi! Welcome to {{business_name}}.",
      flow: config.whatsapp?.flow ?? ["menu", "cart", "address", "payment", "confirmation"],
      templates: config.whatsapp?.templates ?? [],
    },
    catalog: config.catalog,
    variables: config.variables ?? ["business_name", "phone", "address"],
  };
}

// â”€â”€â”€ System templates â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const BLANK_SNAPSHOT_ID = "snap_blank";
export const SYSTEM_SNAPSHOTS: SnapshotRecord[] = [
  {
    id: BLANK_SNAPSHOT_ID,
    name: "Blank Snapshot",
    category: "General",
    thumbnailUrl: "/snapshot-thumbs/blank.png",
    setupGuideUrl: "",
    type: "system",
    ownerId: null,
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    configJson: {
      schemaVersion: SNAPSHOT_SCHEMA_VERSION,
      name: "Blank Snapshot",
      category: "General",
      thumbnail: "",
      setupGuideUrl: "",
      shop: {
        theme: { primary: "#EC4899", background: "#0A0A0F", accent: "#F472B6", style: "standard" },
        pages: ["home"],
        layout: { hero: "standard", sections: ["menu"], showPrices: true },
      },
      app: {
        name: "{{business_name}}",
        icon: "ðŸª",
        theme: { primary: "#EC4899", background: "#0A0A0F" },
        home: ["menu", "orders"],
      },
      whatsapp: {
        greeting: "Hi! Welcome to {{business_name}}.",
        flow: ["greeting", "menu", "cart", "address", "payment", "confirmation"],
        templates: [],
      },
      variables: ["business_name", "phone", "address"],
    },
    isActive: true,
    createdAt: 0,
    updatedAt: 0,
  },
  ...buildTemplateRecords(SNAPSHOT_SCHEMA_VERSION),
];

export function allSnapshots(db: PortalsDb): SnapshotRecord[] {
  return [...SYSTEM_SNAPSHOTS, ...db.snapshots.filter((s) => s.isActive)];
}

export function findSnapshot(db: PortalsDb, id: string): SnapshotRecord | null {
  return allSnapshots(db).find((s) => s.id === id) ?? null;
}

// â”€â”€â”€ Apply on portal creation (CP-9 â€” clone, never link) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/**
 * Clones the snapshot config into the portal's own records: shop/app settings,
 * WhatsApp flow + templates and â€” when "Include sample data" is on â€” categories and
 * products. Later snapshot edits never touch existing portals.
 */
export function applySnapshot(
  db: PortalsDb,
  portal: ClientPortal,
  snapshot: SnapshotRecord,
  prepared: PreparedCatalogue | null = null,
): void {
  const vars = snapshotVariables(portal);
  const config = substituteVariables(snapshot.configJson, vars);

  // A COMPLETE settings record (checkout, content, inquiry, storefront, appearance …) —
  // never the partial one the studio used to fill in later (parity gap G-1).
  db.settings.push(buildDefaultSettings(portal, config));

  db.apps.push({
    portalId: portal.id,
    appName: config.app.name || portal.businessName,
    iconUrl: config.app.icon,
    themeJson: config.app.theme,
    manifestJson: null,
    installUrl: "",
    qrCodeUrl: "",
    posterUrl: "",
    publishedAt: null,
    version: 1,
  });

  for (const tpl of config.whatsapp.templates) {
    db.whatsappTemplates.push({
      id: uid("wpt"),
      portalId: portal.id,
      name: tpl.name,
      category: "utility",
      language: "en",
      body: tpl.body,
      status: "approved",
      rejectionReason: null,
    });
  }

  // An AI-prepared catalogue (magic create) replaces the template one; otherwise the template seeds.
  if (prepared) seedPreparedCatalogue(db, portal, prepared);
  else seedCatalog(db, portal, config);
}

/**
 * Seeds the snapshot's sample catalogue (categories + products) when the portal
 * wants sample data. Skips when the portal already has products, so repairs and
 * backfills never duplicate or overwrite an owner's catalogue.
 */
export function seedCatalog(db: PortalsDb, portal: ClientPortal, config: SnapshotConfig): void {
  if (portal.includeSampleData === false || !config.catalog) return;
  if (db.products.some((p) => p.portalId === portal.id)) return;
  // Types follow the portal's category industry — a clinic or agency never seeds menu items (P-12).
  const seedIndustry = categoryForPortal(portal).industry;
  config.catalog.categories.forEach((cat, ci) => {
    const category = { id: uid("cat"), portalId: portal.id, name: cat.name, position: ci };
    db.categories.push(category);
    cat.items.forEach((item, ii) => {
      // Template items carry no type/image — infer both so a services template
      // never seeds products the studio renders as food.
      const type = coerceProductType(seedIndustry, inferProductType(item.name, seedIndustry));
      db.products.push({
        id: uid("prd"),
        portalId: portal.id,
        categoryId: category.id,
        name: item.name,
        description: item.description,
        price: item.price,
        currency: "INR",
        type,
        imageUrl: item.image ?? imageForProduct(item.name, type),
        tags: item.tags ?? [],
        variants: [],
        stock: null,
        isAvailable: true,
        position: ii,
        source: "template",
      });
    });
  });
}

/** Writes a validated AI catalogue (low-confidence items as drafts). Skips if the portal already has products. */
export function seedPreparedCatalogue(db: PortalsDb, portal: ClientPortal, prepared: PreparedCatalogue): void {
  if (db.products.some((p) => p.portalId === portal.id)) return;
  const ids = new Map<string, string>();
  prepared.categories.forEach((name, i) => {
    const category = { id: uid("cat"), portalId: portal.id, name, position: i };
    db.categories.push(category);
    ids.set(name, category.id);
  });
  const position = new Map<string, number>();
  for (const p of prepared.products) {
    const n = position.get(p.categoryName) ?? 0;
    position.set(p.categoryName, n + 1);
    db.products.push({
      id: uid("prd"),
      portalId: portal.id,
      categoryId: ids.get(p.categoryName) ?? null,
      name: p.name,
      description: p.description,
      price: p.price,
      compareAtPrice: p.compareAtPrice,
      currency: "INR",
      type: p.type,
      badges: p.badges,
      imageUrl: p.imageUrl,
      tags: [],
      variants: [],
      stock: null,
      isAvailable: p.status === "live",
      position: n,
      source: "ai",
      status: p.status,
      aiConfidence: p.confidence,
    });
  }
}

// â”€â”€â”€ Import / export (CP-11) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type ImportResult =
  | { ok: true; snapshot: SnapshotRecord; warnings: string[] }
  | { ok: false; errors: string[] };

export function importSnapshot(
  db: PortalsDb,
  rawText: string,
  input: { agencyId: string; actorId: string; now: number },
): ImportResult {
  const errors: string[] = [];
  if (rawText.length > MAX_IMPORT_BYTES) {
    return { ok: false, errors: [`Snapshot file exceeds ${Math.round(MAX_IMPORT_BYTES / 1024)} KB.`] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, errors: ["Snapshot file is not valid JSON."] };
  }
  const result = validateSnapshot(parsed);
  if (!result.ok) return result;

  const record: SnapshotRecord = {
    id: uid("snap"),
    name: result.config.name,
    category: result.config.category,
    thumbnailUrl: result.config.thumbnail,
    setupGuideUrl: result.config.setupGuideUrl,
    type: "imported",
    ownerId: input.agencyId,
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    configJson: result.config,
    isActive: true,
    createdAt: input.now,
    updatedAt: input.now,
  };
  db.snapshots.push(record);
  pushAudit(db, {
    portalId: null,
    agencyId: input.agencyId,
    actorType: "agency",
    actorId: input.actorId,
    action: "snapshot.imported",
    details: { snapshotId: record.id, name: record.name, warnings: result.warnings },
    now: input.now,
  });
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, snapshot: record, warnings: result.warnings };
}

/** Export never includes customer data, orders or secrets (CP-11). */
export function exportSnapshot(db: PortalsDb, id: string): { ok: true; json: string } | { ok: false; error: string } {
  const snapshot = findSnapshot(db, id);
  if (!snapshot) return { ok: false, error: "Snapshot not found." };
  return {
    ok: true,
    json: JSON.stringify({ ...snapshot.configJson, exported_at: new Date().toISOString() }, null, 2),
  };
}

/** "Save portal as snapshot" â€” configuration only (Â§12). */
export function savePortalAsSnapshot(
  db: PortalsDb,
  portalId: string,
  input: { agencyId: string; actorId: string; now: number },
): ImportResult {
  const portal = db.portals.find((p) => p.id === portalId);
  if (!portal) return { ok: false, errors: ["Portal not found."] };
  const settings = db.settings.find((s) => s.portalId === portalId);
  const app = db.apps.find((a) => a.portalId === portalId);
  const wapp = db.whatsappStores.find((w) => w.portalId === portalId);
  const categories = db.categories.filter((c) => c.portalId === portalId);
  const products = db.products.filter((p) => p.portalId === portalId);
  const templates = db.whatsappTemplates.filter((t) => t.portalId === portalId);

  const config: SnapshotConfig = {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    name: `${portal.businessName} — snapshot`,
    category: portal.niche || "General",
    thumbnail: "/snapshot-thumbs/blank.png",
    setupGuideUrl: "",
    shop: {
      theme: {
        primary: settings?.branding.primary ?? "#EC4899",
        background: "#0A0A0F",
        accent: "#F472B6",
        style: "standard",
      },
      pages: ["home", "menu"],
      layout: { hero: "standard", sections: ["hero", "categories"], showPrices: true },
    },
    app: {
      name: app?.appName ?? portal.businessName,
      icon: app?.iconUrl ?? "ðŸª",
      theme: app?.themeJson ?? { primary: "#EC4899", background: "#0A0A0F" },
      home: ["menu", "orders"],
    },
    whatsapp: {
      greeting: wapp?.configJson.greeting ?? `Hi! Welcome to ${portal.businessName}.`,
      flow: wapp?.configJson.flow ?? ["greeting", "menu", "cart", "address", "payment", "confirmation"],
      templates: templates.map((t) => ({ name: t.name, body: t.body })),
    },
    catalog: {
      categories: categories.map((c) => ({
        name: c.name,
        items: products
          .filter((p) => p.categoryId === c.id)
          .map((p) => ({ name: p.name, description: p.description, price: p.price, tags: p.tags })),
      })),
    },
    variables: ["business_name", "phone", "address", "hours"],
  };

  const record: SnapshotRecord = {
    id: uid("snap"),
    name: config.name,
    category: config.category,
    thumbnailUrl: "",
    setupGuideUrl: "",
    type: "mine",
    ownerId: input.agencyId,
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    configJson: config,
    isActive: true,
    createdAt: input.now,
    updatedAt: input.now,
  };
  db.snapshots.push(record);
  pushAudit(db, {
    portalId,
    agencyId: input.agencyId,
    actorType: "agency",
    actorId: input.actorId,
    action: "snapshot.saved_from_portal",
    details: { snapshotId: record.id },
    now: input.now,
  });
  return { ok: true, snapshot: record, warnings: [] };
}

/** Standalone variant for route handlers. */
export function importSnapshotStandalone(
  rawText: string,
  input: { agencyId: string; actorId: string; now: number },
): ImportResult {
  let result!: ImportResult;
  mutatePortalsDb((db) => {
    result = importSnapshot(db, rawText, input);
  });
  return result;
}
