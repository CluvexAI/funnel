import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanLinks, cleanSources, dirJobName, directoryConfig, mapDirectoryRows, readDirectoryJob, startDirectoryJob, startLinkJob, DIRECTORY_SOURCES } from "../directories";

afterEach(() => vi.unstubAllGlobals());
const cfg = { url: "http://127.0.0.1:8090", apiKey: "k" };
const UUID = "123e4567-e89b-12d3-a456-426614174000";

describe("config and choices", () => {
  it("is off until DIRECTORY_ENGINE_URL is set, and only takes http(s)", () => {
    expect(directoryConfig({} as NodeJS.ProcessEnv)).toBeNull();
    expect(directoryConfig({ DIRECTORY_ENGINE_URL: "file:///etc/passwd" } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(directoryConfig({ DIRECTORY_ENGINE_URL: "http://127.0.0.1:8090/", DIRECTORY_ENGINE_API_KEY: " k " } as unknown as NodeJS.ProcessEnv)).toEqual({ url: "http://127.0.0.1:8090", apiKey: "k" });
  });
  it("tries the reader's local address in development only", () => {
    expect(directoryConfig({ NODE_ENV: "development" } as unknown as NodeJS.ProcessEnv)).toEqual({ url: "http://127.0.0.1:8090", apiKey: "" });
    expect(directoryConfig({ NODE_ENV: "production" } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(directoryConfig({ NODE_ENV: "development", DIRECTORY_ENGINE_URL: "http://127.0.0.1:9000" } as unknown as NodeJS.ProcessEnv)?.url).toBe("http://127.0.0.1:9000");
  });
  it("keeps only known directories, once each", () => {
    expect(cleanSources(["sulekha", "sulekha", "evil", 5, "tradeindia"])).toEqual(["sulekha", "tradeindia"]);
    expect(cleanSources("sulekha")).toEqual([]);
    for (const gone of ["justdial", "indiamart", "yell", "yellowpages", "bbb"]) expect(cleanSources([gone])).toEqual([]); // taken out: a plain, polite reader cannot read them
    expect(DIRECTORY_SOURCES.map((s) => s.id)).toEqual(["tradeindia", "sulekha", "ycombinator"]);
  });
});

describe("starting a search", () => {
  it("checks the input before calling the reader", async () => {
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    expect(await startDirectoryJob(cfg, { query: "x", location: "Leeds", sources: ["sulekha"], workspace: null })).toEqual({ error: "Enter what kind of business." });
    expect(await startDirectoryJob(cfg, { query: "plumbers", location: "Leeds", sources: ["nope"], workspace: null })).toEqual({ error: "Choose at least one directory." });
    expect(f).not.toHaveBeenCalled();
  });
  it("names the job for the workspace and sends only clean directories", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ id: UUID }), { status: 202 })); vi.stubGlobal("fetch", f);
    expect(await startDirectoryJob(cfg, { query: "plumbers", location: "Leeds, UK", sources: ["sulekha", "evil"], workspace: "ws1", count: 10 })).toEqual({ id: UUID });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://127.0.0.1:8090/api/v1/jobs");
    expect((init.headers as Record<string, string>)["x-api-key"]).toBe("k");
    expect(JSON.parse(String(init.body))).toMatchObject({ name: dirJobName("ws1", 10), query: "plumbers", location: "Leeds, UK", sources: ["sulekha"], count: 10, follow_websites: true });
  });
  it("reports a refusal from the reader", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Two searches are already running." }), { status: 429 })));
    expect(await startDirectoryJob(cfg, { query: "plumbers", location: "Leeds", sources: ["sulekha"], workspace: null })).toEqual({ error: "The directory reader rejected the search (Two searches are already running.)." });
  });
});

describe("reading a search", () => {
  const raw = (over: Record<string, unknown> = {}) => ({
    id: UUID, name: dirJobName("ws1", 2), status: "working", percent: 40, places: 3, error: "",
    sources: [{ id: "sulekha", label: "Sulekha", status: "ok", pages: 3, found: 3, message: "" }, { id: "ycombinator", label: "Y Combinator", status: "robots", pages: 0, found: 0, message: "robots.txt says no." }, { id: "x", label: "X", status: "weird", pages: "n", found: 1, message: "<b>hi</b>" }],
    results: [
      { name: "Aqua Fix Ltd", category: "Plumber", phone: "+441134960000", email: "hello@aquafix.example.co.uk", website: "https://aquafix.example.co.uk", address: "1 High St, Leeds", city: "Leeds", state: "West Yorkshire", pin_code: "LS1 1AA", rating: 4.6, reviews: 31, source: "sulekha", source_label: "Sulekha", source_url: "https://www.yell.com/biz/aqua-fix-123/" },
      { name: "Pipe & Co", phone: "0113 496 0001", source: "sulekha", source_label: "Sulekha", source_url: "https://www.yell.com/biz/pipe-co-456" },
      { name: "Third Plumbing", source: "sulekha", source_url: "https://www.yell.com/biz/third" },
    ], ...over,
  });
  const stub = (body: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

  it("returns the businesses (cut to what was asked for) with each directory's outcome", async () => {
    stub(raw());
    const out = await readDirectoryJob(cfg, UUID, "ws1");
    expect(out?.job).toMatchObject({ id: UUID, status: "working", percent: 40, places: 3 });
    expect(out?.job.sources.map((s) => [s.id, s.status])).toEqual([["sulekha", "ok"], ["ycombinator", "robots"], ["x", "pending"]]); // an unknown status becomes "pending"
    expect(out?.job.sources[2]).toMatchObject({ pages: 0, found: 1 });
    expect(out?.businesses).toHaveLength(2); // the job asked for 2
  });
  it("answers not found for another workspace's job, a bad id or a missing job", async () => {
    stub(raw());
    expect(await readDirectoryJob(cfg, UUID, "ws2")).toBeNull();
    expect(await readDirectoryJob(cfg, UUID, null)).toBeNull();
    expect(await readDirectoryJob(cfg, "../../x", "ws1")).toBeNull();
    stub({ error: "Not found." }, 404);
    expect(await readDirectoryJob(cfg, UUID, "ws1")).toBeNull();
  });
  it("a finished job is 100 percent", async () => {
    stub(raw({ status: "ok", percent: 95 }));
    expect((await readDirectoryJob(cfg, UUID, "ws1"))?.job.percent).toBe(100);
  });
});

describe("mapping rows to leads", () => {
  it("keeps the listing link apart from the Google Maps link, and says which directory it came from", () => {
    const [b] = mapDirectoryRows([{ name: "Aqua Fix Ltd", category: "Plumber", phone: "+441134960000", email: "hello@aquafix.example.co.uk", website: "https://aquafix.example.co.uk", city: "Leeds", state: "West Yorkshire", pin_code: "LS1 1AA", rating: 4.6, reviews: 31, source: "sulekha", source_label: "Sulekha", source_url: "https://www.yell.com/biz/aqua-fix-123/" }]);
    expect(b).toMatchObject({ name: "Aqua Fix Ltd", category: "Plumber", phone: "+441134960000", email: "hello@aquafix.example.co.uk", website: "https://aquafix.example.co.uk", city: "Leeds", state: "West Yorkshire", pinCode: "LS1 1AA", mapsUrl: "", listingUrl: "https://www.yell.com/biz/aqua-fix-123/", source: { id: "sulekha", label: "Sulekha" } });
    expect(b.placeId.startsWith("dir:sulekha:")).toBe(true); // not a Google place id: AI Audit looks the business up on Maps by name and city instead
    expect(/^ChIJ/.test(b.placeId)).toBe(false);
  });
  it("drops unknown directories, rows without a name, repeats, unsafe links and bad emails", () => {
    const rows = mapDirectoryRows([
      { name: "Good", source: "tradeindia", source_url: "https://www.bbb.org/us/x/y/profile/z/good-1" },
      { name: "Good", source: "tradeindia", source_url: "https://www.bbb.org/us/x/y/profile/z/good-1" },
      { name: "", source: "tradeindia" }, { name: "Stranger", source: "evil" },
      { name: "Linky", source: "sulekha", website: "javascript:alert(1)", source_url: "data:text/html,x", email: "not an email" },
    ]);
    expect(rows.map((r) => r.name).sort()).toEqual(["Good", "Linky"]);
    const linky = rows.find((r) => r.name === "Linky")!;
    expect(linky.website).toBe("");
    expect(linky.listingUrl).toBeUndefined();
    expect(linky.email).toBeUndefined();
  });
});

describe("pasted links", () => {
  it("cleans what people paste: one per line, bare domains get https, only http(s), no passwords, no fragments, once each, at most five", () => {
    expect(cleanLinks("https://a.example.com/x#top\nwww.b.example.in, https://a.example.com/x")).toEqual(["https://a.example.com/x", "https://www.b.example.in/"]);
    expect(cleanLinks(["ftp://x.example.com", "javascript:alert(1)", "mailto:a@b.co", "https://user:pw@c.example.com/", "localhost", "not a link", 5, null])).toEqual([]);
    expect(cleanLinks(Array.from({ length: 9 }, (_, i) => `https://s${i}.example.com/`))).toHaveLength(5);
    expect(cleanLinks("")).toEqual([]);
    expect(cleanLinks(undefined)).toEqual([]);
  });
  it("starts a link job with no keyword, and refuses when there is no usable link", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: UUID }), { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);
    const cfg = { url: "http://127.0.0.1:8090", apiKey: "" };
    expect(await startLinkJob(cfg, { urls: "https://shop.example.in\nftp://bad.example.com", workspace: "ws1", count: 10, followLinks: false })).toEqual({ id: UUID });
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(JSON.parse(String(init.body))).toEqual({ name: dirJobName("ws1", 10), urls: ["https://shop.example.in/"], count: 10, follow_websites: true, follow_links: false });
    expect(await startLinkJob(cfg, { urls: "ftp://bad.example.com", workspace: null })).toEqual({ error: "Paste a link that starts with http:// or https://." });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("shows a WhatsApp number only when it is a real number, and labels the business as read from the link", () => {
    const rows = mapDirectoryRows([
      { name: "Sharma Plumbing", phone: "+919876543210", whatsapp: "+919876543210", email: "hello@shop.example.in", website: "https://shop.example.in", source: "link", source_label: "Your link", source_url: "https://shop.example.in" },
      { name: "Odd Co", whatsapp: "call me", phone: "020 1234 5678", source: "link", source_url: "https://odd.example.com" },
    ]);
    expect(rows.find((b) => b.name === "Sharma Plumbing")).toMatchObject({ whatsapp: "+919876543210", email: "hello@shop.example.in", source: { id: "link", label: "Your link" } });
    expect(rows.find((b) => b.name === "Odd Co")?.whatsapp).toBeUndefined();
  });
});
