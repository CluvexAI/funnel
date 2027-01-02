import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { migrateDoc } from "@/components/builder/model";
import { recordUploadOwner } from "@/lib/uploads/owners";
import { applyFileAction, cleanFolder, cleanName, filesOf, uploadName } from "../files";
import { filesPayload } from "../files-view";
import { createSite, getSite } from "../store";

let id = "";
beforeAll(() => {
  const dir = mkdtempSync(path.join(tmpdir(), "site-files-"));
  process.env.WEBSITES_STORE_PATH = path.join(dir, "websites.json");
  process.env.UPLOAD_OWNERS_PATH = path.join(dir, "owners.json");
  recordUploadOwner("123-abc.pdf", null);
  recordUploadOwner("999-other.pdf", "ws_other");
  id = createSite({ name: "Files test", doc: migrateDoc({ title: "Files test", pages: [{ id: "p1", name: "Home", slug: "home", tree: [] }] })!, source: "blank" }).id;
});

describe("website files", () => {
  it("keeps names and folders free of path tricks", () => {
    expect(cleanName("..\\..//a<b>.pdf")).toBe("ab.pdf");
    expect(cleanFolder("../docs//2027/./x")).toBe("docs/2027/x");
    expect(uploadName("/api/uploads/dp-secret.pdf")).toBeNull();
    expect(uploadName("https://evil.example/a.pdf")).toBeNull();
  });

  it("adds only this account's uploads, in folders, and renames and removes them", () => {
    expect(applyFileAction(id, { action: "add", url: "/api/uploads/999-other.pdf", name: "x.pdf" })).toMatch(/not be found/);
    expect(applyFileAction(id, { action: "add", url: "/api/uploads/123-abc.pdf", name: "Price list.pdf", folder: "docs/2027", size: 10 })).toBeNull();
    const { files, folders } = filesOf(getSite(id)!);
    expect(folders).toEqual(["docs", "docs/2027"]);
    expect(applyFileAction(id, { action: "deleteFolder", path: "docs" })).toMatch(/Empty the folder/);
    expect(applyFileAction(id, { action: "rename", fileId: files[0].id, name: "Prices.pdf" })).toBeNull();
    expect(filesOf(getSite(id)!).files[0].name).toBe("Prices.pdf");
    expect(applyFileAction(id, { action: "delete", fileId: files[0].id })).toBeNull();
    expect(applyFileAction(id, { action: "deleteFolder", path: "docs/2027" })).toBeNull();
  });

  it("keeps the owner's llms.txt and offers a suggested one from the pages", () => {
    const data = () => filesPayload(getSite(id)!, { host: "localhost:3000", proto: "http" });
    expect(data().llms).toBeNull();
    expect(data().crawl.llmsSuggested).toContain("# Files test");
    expect(data().crawl.robots).toContain("User-agent");
    expect(applyFileAction(id, { action: "llms", content: "  " })).toMatch(/empty/);
    expect(applyFileAction(id, { action: "llms", content: "# Mine\r\n" })).toBeNull();
    expect(data().llms).toBe("# Mine\n");
    applyFileAction(id, { action: "llms-delete" });
    expect(data().llms).toBeNull();
  });
});
