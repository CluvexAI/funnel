// Does LangChain's createAgent run our agent tools? Uses LangChain's fake model: no network, no key.
import { describe, expect, it } from "vitest";
import { createAgent, fakeModel, HumanMessage } from "langchain";
import { toLangChainTools } from "../langchain-tools";

describe("createAgent from langchain", () => {
  it("loops over our tools: calls the tool, reads the answer, then replies", async () => {
    const ran: string[] = [];
    const tools = toLangChainTools(
      [{ name: "conv__convert", description: "Convert", inputSchema: { type: "object", properties: { value: { type: "number" } }, required: ["value"] } } as never],
      async (name, args) => { ran.push(`${name}:${JSON.stringify(args)}`); return { ok: true, text: "10 km = 6.2137 mi" }; },
    );
    const model = fakeModel().respondWithTools([{ name: "conv__convert", args: { value: 10 }, id: "c1" }]).respond(new (await import("langchain")).AIMessage("All done"));
    const agent = createAgent({ model, tools });
    const out = await agent.invoke({ messages: [new HumanMessage("convert")] });
    const last = out.messages.at(-1)!;
    expect(String(last.content)).toBe("All done");
    expect(ran).toEqual(['conv__convert:{"value":10}']);
    expect(out.messages.map((m: { type: string }) => m.type)).toEqual(["human", "ai", "tool", "ai"]);
  });
});
