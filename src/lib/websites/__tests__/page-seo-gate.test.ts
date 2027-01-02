import { describe, expect, it } from "vitest";
import { openAgentCall } from "@/lib/agents/use";
import { AGENT_SLUG, BUILTIN } from "../agent";

describe("Optimize with AI", () => {
  it("is an action the Website Builder agent may run without waiting for approval", () => {
    expect(openAgentCall(AGENT_SLUG, BUILTIN, { task: "t", action: "page_seo" })).toMatchObject({ stopped: false });
  });
});
