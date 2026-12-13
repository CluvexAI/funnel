import { describe, expect, it } from "vitest";
import { buildProblems, failedBuildMessage, incompleteBuildNote } from "../build-problem";

const stage = (id: string, status: "pending" | "running" | "done" | "skipped" | "failed", detail = "") => ({ id, label: id[0].toUpperCase() + id.slice(1), status, detail });

describe("explaining a build that did not finish", () => {
  it("puts the job's own error first, then failed steps with their detail, then failed checks, with no repeats", () => {
    const job = { status: "failed" as const, error: "Creation failed.", stages: [stage("research", "done"), stage("catalogue", "failed", "Claude returned 404"), stage("verify", "failed")], parity: { total: 26, passed: 24, failures: [{ id: "F-01", reason: "Live check failed: /shop/x" }, { id: "F-02", reason: "Live check failed: /shop/x" }] } };
    expect(buildProblems(job)).toEqual(["Creation failed.", "Catalogue: Claude returned 404", "Verify did not finish", "Live check failed: /shop/x"]);
  });
  it("a failed build says nothing was charged and gives the reason", () => {
    expect(failedBuildMessage({ status: "failed", error: "Your plan allows 1 portal (1/1 used).", stages: [] })).toBe("The portal could not be built. Nothing was charged. Reason: Your plan allows 1 portal (1/1 used).");
  });
  it("never claims nothing was charged for a build that merely did not finish, and says when no reason was recorded", () => {
    const m = failedBuildMessage({ status: "setup_incomplete", error: null, stages: [] });
    expect(m).not.toMatch(/Nothing was charged/);
    expect(m).toMatch(/No reason was recorded/);
  });
  it("a created portal with failing checks says what passed and what did not, shortened to three reasons", () => {
    const failures = [1, 2, 3, 4, 5].map((n) => ({ id: `F-0${n}`, reason: `Live check failed: /shop/x/page${n} → timeout` }));
    const note = incompleteBuildNote({ status: "setup_incomplete", error: null, stages: [stage("verify", "failed", "12 live check(s) failed")], parity: { total: 26, passed: 14, failures } });
    expect(note).toMatch(/^Created, but not everything is ready yet\. 14 of 26 checks passed\./);
    expect(note).toContain("Verify: 12 live check(s) failed");
    expect(note).toMatch(/\(\+3 more\)$/);
  });
});
