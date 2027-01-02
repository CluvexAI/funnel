// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { migrateDoc } from "@/components/builder/model";
import { FilesView } from "../files/files-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ""; root = null; vi.unstubAllGlobals(); });

const doc = migrateDoc({ title: "Smile", pages: [{ id: "p1", name: "Home", slug: "home", tree: [{ id: "n1", type: "headline", props: { text: "Family dentist" }, styles: {} }] }] })!;
const base = { files: [{ id: "f_1", name: "prices.pdf", folder: "docs", url: "/api/uploads/1.pdf", size: 2048, type: "application/pdf", at: 1 }], folders: ["docs"], published: false, publicBase: "http://localhost:3000/site/smile", llms: null as string | null, crawl: { robots: "User-agent: *", sitemap: "<urlset/>", llmsSuggested: "# Smile" } };
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const button = (host: Element, label: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label)!;

describe("Files tab", () => {
  it("lists the pages, crawl files and folders, and creates llms.txt", async () => {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== "POST") return { ok: true, json: async () => base };
      const body = JSON.parse(String(init.body)); posts.push(body);
      return { ok: true, json: async () => ({ ...base, llms: body.content }) };
    }));
    const host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    act(() => root!.render(<FilesView siteId="s1" doc={doc} siteName="Smile" />));
    await flush();
    for (const name of ["index.html", "robots.txt", "sitemap.xml", "docs"]) expect(host.textContent).toContain(name);
    expect(host.textContent).not.toContain("prices.pdf");

    act(() => button(host, "Create llms.txt").click());
    expect((host.querySelector("textarea") as HTMLTextAreaElement).value).toBe("# Smile");
    act(() => button(host, "Save llms.txt").click());
    await flush();
    expect(posts).toEqual([{ action: "llms", content: "# Smile" }]);
    expect(host.querySelector('[aria-label="Actions for llms.txt"]')).not.toBeNull();

    act(() => [...host.querySelectorAll("button")].find((b) => b.textContent?.startsWith("docs"))!.click());
    expect(host.textContent).toContain("prices.pdf");
  });
});
