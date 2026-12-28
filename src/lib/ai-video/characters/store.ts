// AI Video Creation > Characters: a reusable Character ID of this reseller workspace (ambientDoc). A character is one photo plus a generated character sheet; both
// are kept as workspace uploads, so they outlive Kie AI's 24 hour file expiry (reference.ts copies them to Kie again when a job starts).

import { randomBytes } from "node:crypto";
import { ambientDoc } from "@/lib/workspace-context";

export const MAX_CHARACTERS = 30;
export const MAX_NAME = 60;
export const MAX_HAIR_NOTE = 120;
export const MAX_PHOTOS = 4;
export type Gender = "male" | "female" | "other";
export type CharacterStatus = "draft" | "making" | "ready" | "failed";

export interface Character {
  id: string;
  name: string;
  gender?: Gender;
  /** /api/uploads/<name>: the original photo. */
  photoUpload: string;
  /** More photos of the same person (up to 3), sent to the image model as extra references. */
  extraPhotos?: string[];
  /** /api/uploads/<name>: the finished character sheet. */
  sheetUpload?: string;
  sheetJobId?: string;
  status: CharacterStatus;
  /** What the person said about the hair ("short fade, black"); added to every prompt so the look stays the same. */
  hairNote?: string;
  error?: string;
  createdAt: number;
  updatedAt: number;
}
interface Db { version: 1; characters: Character[] }
const io = ambientDoc("ai-video-characters", "AI_VIDEO_CHARACTERS_STORE_PATH", "ai-video-characters-store.json");

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, characters: Array.isArray(raw?.characters) ? (raw!.characters as Character[]) : [] };
};
const save = (db: Db) => io.write(db);

export const newCharacterId = (): string => `ch_${randomBytes(7).toString("base64url").replace(/[^a-zA-Z0-9]/g, "x")}`;
export const cleanName = (v: unknown): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, MAX_NAME) : "");
export const cleanHairNote = (v: unknown): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, MAX_HAIR_NOTE) : "");
export const cleanGender = (v: unknown): Gender | undefined => (v === "male" || v === "female" || v === "other" ? v : undefined);

export const listCharacters = (): Character[] => load().characters.slice().sort((a, b) => b.createdAt - a.createdAt);
export const getCharacter = (id: unknown): Character | null => (typeof id === "string" ? load().characters.find((c) => c.id === id) ?? null : null);

export type CreateResult = { ok: true; character: Character } | { ok: false; error: string; status: 400 | 409 };

export function createCharacter(i: { name: unknown; gender?: unknown; hairNote?: unknown; photoUpload: string; extraPhotos?: string[] }, now = Date.now()): CreateResult {
  const name = cleanName(i.name);
  if (name.length < 2) return { ok: false, error: "Give the character a name (at least 2 letters).", status: 400 };
  const db = load();
  if (db.characters.length >= MAX_CHARACTERS) return { ok: false, error: `You can keep ${MAX_CHARACTERS} characters. Delete one to add another.`, status: 409 };
  if (db.characters.some((c) => c.name.toLowerCase() === name.toLowerCase())) return { ok: false, error: "You already have a character with that name.", status: 409 };
  const hair = cleanHairNote(i.hairNote);
  const gender = cleanGender(i.gender);
  const c: Character = { id: newCharacterId(), name, ...(gender ? { gender } : {}), photoUpload: i.photoUpload, ...(i.extraPhotos?.length ? { extraPhotos: i.extraPhotos.slice(0, MAX_PHOTOS - 1) } : {}), status: "draft", ...(hair ? { hairNote: hair } : {}), createdAt: now, updatedAt: now };
  db.characters.push(c);
  save(db);
  return { ok: true, character: c };
}

export function updateCharacter(id: string, patch: Partial<Omit<Character, "id" | "createdAt">>, now = Date.now()): Character | null {
  const db = load();
  const c = db.characters.find((x) => x.id === id);
  if (!c) return null;
  Object.assign(c, patch, { updatedAt: now });
  save(db);
  return c;
}

/** Rename or change the notes. Returns an error text, or the character. */
export function editCharacter(id: string, i: { name?: unknown; gender?: unknown; hairNote?: unknown }): { ok: true; character: Character } | { ok: false; error: string; status: 400 | 404 | 409 } {
  const c = getCharacter(id);
  if (!c) return { ok: false, error: "Character not found.", status: 404 };
  const patch: Partial<Character> = {};
  if (i.name !== undefined) {
    const name = cleanName(i.name);
    if (name.length < 2) return { ok: false, error: "Give the character a name (at least 2 letters).", status: 400 };
    if (listCharacters().some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) return { ok: false, error: "You already have a character with that name.", status: 409 };
    patch.name = name;
  }
  if (i.gender !== undefined) patch.gender = cleanGender(i.gender);
  if (i.hairNote !== undefined) patch.hairNote = cleanHairNote(i.hairNote) || undefined;
  return { ok: true, character: updateCharacter(id, patch)! };
}

export function removeCharacter(id: string): Character | null {
  const db = load();
  const c = db.characters.find((x) => x.id === id);
  if (!c) return null;
  db.characters = db.characters.filter((x) => x.id !== id);
  save(db);
  return c;
}

/** What the browser may see: the public upload addresses only, no job ids. */
export type PublicCharacter = Omit<Character, "sheetJobId">;
export const publicCharacter = ({ sheetJobId: _j, ...rest }: Character): PublicCharacter => rest;
