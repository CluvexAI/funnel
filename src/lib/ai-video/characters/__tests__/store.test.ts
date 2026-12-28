import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

async function load() {
  vi.resetModules();
  process.env.AI_VIDEO_CHARACTERS_STORE_PATH = join(mkdtempSync(join(tmpdir(), "chars-")), "c.json");
  return import("../store");
}
beforeEach(() => { vi.resetModules(); });

describe("character store", () => {
  it("creates a character with a cleaned name and keeps only the public shape", async () => {
    const s = await load();
    const r = s.createCharacter({ name: "  Maya   <b>Rao</b> ", gender: "female", hairNote: " short  bob ", photoUpload: "/api/uploads/a.png" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.character).toMatchObject({ name: "Maya bRao/b", gender: "female", hairNote: "short bob", status: "draft", photoUpload: "/api/uploads/a.png" });
    expect(r.character.id).toMatch(/^ch_/);
    const pub = s.publicCharacter({ ...r.character, sheetJobId: "qj_secret" });
    expect(pub).not.toHaveProperty("sheetJobId");
  });

  it("keeps up to three extra photos next to the main one", async () => {
    const s = await load();
    const r = s.createCharacter({ name: "Maya", photoUpload: "/api/uploads/a.png", extraPhotos: ["/api/uploads/b.png", "/api/uploads/c.png", "/api/uploads/d.png", "/api/uploads/e.png"] });
    if (!r.ok) throw new Error("create");
    expect(r.character.extraPhotos).toEqual(["/api/uploads/b.png", "/api/uploads/c.png", "/api/uploads/d.png"]);
    expect(s.MAX_PHOTOS).toBe(4);
    const none = s.createCharacter({ name: "Dev", photoUpload: "/api/uploads/f.png", extraPhotos: [] });
    if (!none.ok) throw new Error("create 2");
    expect(none.character).not.toHaveProperty("extraPhotos");
  });

  it("refuses short names, duplicate names in any letter case, and more than the limit", async () => {
    const s = await load();
    expect(s.createCharacter({ name: "A", photoUpload: "/api/uploads/a.png" })).toMatchObject({ ok: false, status: 400 });
    expect(s.createCharacter({ name: "Maya", photoUpload: "/api/uploads/a.png" }).ok).toBe(true);
    expect(s.createCharacter({ name: "maya", photoUpload: "/api/uploads/b.png" })).toMatchObject({ ok: false, status: 409 });
    for (let i = 1; i < s.MAX_CHARACTERS; i++) expect(s.createCharacter({ name: `Person ${i}`, photoUpload: "/api/uploads/c.png" }).ok).toBe(true);
    expect(s.createCharacter({ name: "One too many", photoUpload: "/api/uploads/d.png" })).toMatchObject({ ok: false, status: 409 });
  });

  it("renames without clashing with another character, edits notes, and removes", async () => {
    const s = await load();
    const a = s.createCharacter({ name: "Maya", photoUpload: "/api/uploads/a.png" });
    const b = s.createCharacter({ name: "Dev", photoUpload: "/api/uploads/b.png" });
    if (!a.ok || !b.ok) throw new Error("create");
    expect(s.editCharacter(b.character.id, { name: "MAYA" })).toMatchObject({ ok: false, status: 409 });
    expect(s.editCharacter(b.character.id, { name: "Dev K", hairNote: "grey beard", gender: "male" })).toMatchObject({ ok: true, character: { name: "Dev K", hairNote: "grey beard", gender: "male" } });
    expect(s.editCharacter("ch_missing", { name: "Zed" })).toMatchObject({ ok: false, status: 404 });
    expect(s.removeCharacter(a.character.id)?.name).toBe("Maya");
    expect(s.getCharacter(a.character.id)).toBeNull();
    expect(s.listCharacters()).toHaveLength(1);
  });

  it("only knows its own ids (a made-up or non-string id finds nothing)", async () => {
    const s = await load();
    expect(s.getCharacter("ch_nope")).toBeNull();
    expect(s.getCharacter({ id: "x" })).toBeNull();
  });
});
