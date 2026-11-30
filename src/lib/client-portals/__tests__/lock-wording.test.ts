// One wording for the account lock (B-4 / D-7, acceptance #8): the account is
// "locked" at the due limit and a portal is "frozen" for non-payment. "Pause" is
// only the manual lifecycle action — never the due-limit consequence.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ACCOUNT_LOCK_TERM, DUE_LOCK_THRESHOLD, accountLockSentence } from "../categories";

const ROOT = path.join(process.cwd(), "src", "lib", "client-portals");

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name !== "__tests__") sources(full, out);
    } else if (/\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

describe("account lock wording", () => {
  it("uses 'locked' and the shared threshold", () => {
    expect(ACCOUNT_LOCK_TERM).toBe("locked");
    expect(accountLockSentence()).toContain("locked");
    expect(accountLockSentence()).toContain("50,000");
    expect(accountLockSentence()).not.toMatch(/paus/i);
    expect(DUE_LOCK_THRESHOLD).toBe(-50_000);
  });

  it("no string in lib/client-portals uses 'pauses' / 'paused' for the non-payment lock", () => {
    // sentences where pausing is the consequence of a due balance or non-payment
    const bad = /(pauses?|paused)\b[^.\n"'`]{0,80}(non-?payment|until you pay|due balance|-\s?50,000|−\s?50,000)|(non-?payment|due balance|50,000)[^.\n"'`]{0,80}\b(pauses?|paused)\b/i;
    const hits: string[] = [];
    for (const file of sources(ROOT)) {
      readFileSync(file, "utf8")
        .split(/\r?\n/)
        .forEach((line, i) => {
          if (bad.test(line)) hits.push(`${path.relative(process.cwd(), file)}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(hits, hits.join("\n")).toEqual([]);
  });

  it("the frozen-portal email says frozen, not paused", () => {
    const src = readFileSync(path.join(ROOT, "billing.ts"), "utf8");
    expect(src).toContain("portal frozen for non-payment");
    expect(src).not.toContain("service paused for non-payment");
  });
});
