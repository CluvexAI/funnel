import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "uo-test-"));
process.env.UPLOAD_OWNERS_PATH = path.join(dir, "owners.json");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const { mayDeleteUpload, recordUploadOwner, uploadOwner } = await import("../owners");

describe("upload ownership", () => {
  it("only the owning workspace may delete a file; older files count as the agency's", () => {
    recordUploadOwner("a.png", "rs-a");
    recordUploadOwner("agency.png", null);
    expect(uploadOwner("a.png")).toBe("rs-a");
    expect(mayDeleteUpload("a.png", "rs-a")).toBe(true);
    expect(mayDeleteUpload("a.png", "rs-b")).toBe(false);
    expect(mayDeleteUpload("a.png", null)).toBe(false);
    expect(mayDeleteUpload("agency.png", null)).toBe(true);
    expect(mayDeleteUpload("agency.png", "rs-a")).toBe(false);
    expect(mayDeleteUpload("old-unknown.png", null)).toBe(true);
    expect(mayDeleteUpload("old-unknown.png", "rs-a")).toBe(false);
  });
});
