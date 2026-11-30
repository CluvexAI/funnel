// Creating a client portal tells the Sales Pipeline the business converted. A route cannot run outside a request, so the hook is checked
// on the source: it sits in createPortal after the idempotent-replay early return, so a replayed creation never queues a second event.

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const src = readFileSync(path.resolve(__dirname, "../creation.ts"), "utf8");

describe("portal creation -> Sales Pipeline Won", () => {
  it("queues the won event once, after the creation is recorded, and never fails the creation", () => {
    const replayReturn = src.indexOf("replay: true,");
    const recorded = src.indexOf("db.idempotency[input.idempotencyKey] =");
    const queued = src.indexOf("queuePortalWon(");
    expect(replayReturn).toBeGreaterThan(0);
    expect(recorded).toBeGreaterThan(replayReturn);
    expect(queued).toBeGreaterThan(recorded);
    expect(src.match(/queuePortalWon\(/g)?.length).toBe(1); // exactly one call // the import line and the single call
    expect(src).toContain("catch { /* the portal is created either way */ }");
  });
});
