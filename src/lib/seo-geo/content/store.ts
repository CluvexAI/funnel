// Saved content drafts, per reseller workspace (ambientDoc). Capped, so the document stays small.

import { randomBytes } from "node:crypto";
import { ambientDoc } from "@/lib/workspace-context";
import type { ContentDraft, ContentInput, SavedContent } from "./types";

interface Db { version: 1; items: SavedContent[] }
const io = ambientDoc("seo-geo-content", "SEO_GEO_CONTENT_PATH", "seo-geo-content.json");
const MAX_ITEMS = 40;

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, items: Array.isArray(raw?.items) ? raw!.items : [] };
};

export const listContent = (): SavedContent[] => load().items.slice().sort((a, b) => b.updatedAt - a.updatedAt);
export const getContent = (id: string): SavedContent | undefined => load().items.find((x) => x.id === id);

export function createContent(input: ContentInput, draft: ContentDraft, engine: SavedContent["engine"], now = Date.now()): SavedContent {
  const item: SavedContent = { id: `ct_${randomBytes(9).toString("base64url")}`, createdAt: now, updatedAt: now, input, draft, engine };
  const db = load();
  db.items = [item, ...db.items].slice(0, MAX_ITEMS);
  io.write(db);
  return item;
}

export function updateContent(id: string, patch: { draft?: ContentDraft; input?: ContentInput }, now = Date.now()): SavedContent | undefined {
  const db = load();
  const it = db.items.find((x) => x.id === id);
  if (!it) return undefined;
  if (patch.draft) it.draft = patch.draft;
  if (patch.input) it.input = patch.input;
  it.updatedAt = now;
  io.write(db);
  return it;
}

export function deleteContent(id: string): boolean {
  const db = load();
  const before = db.items.length;
  db.items = db.items.filter((x) => x.id !== id);
  if (db.items.length === before) return false;
  io.write(db);
  return true;
}
