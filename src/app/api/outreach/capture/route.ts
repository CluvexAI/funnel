// POST /api/outreach/capture — the browser extension saves LinkedIn profiles the person is looking at. Bearer token only (made on the
// Outreach page, stored hashed, revocable). The extension sends the name, headline and link of what the person chose to save;
// nothing is fetched from LinkedIn here. Profiles go to the list chosen in Outreach with the reason for contact set there.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure, done } from "@/lib/auth/http";
import { captureProfiles, ownsCaptureToken } from "@/lib/outreach/extras";
import { captureToDatabase } from "@/lib/outreach/linkedin";
import { askLmStudio } from "@/lib/outreach/lmstudio";
import { enrichWithAgent, type SerpResultIn } from "@/lib/outreach/serp";
import { publicRoute } from "@/lib/workspace-guard";

const recent = new Map<string, number[]>();
const tokenOf = (request: NextRequest): string => (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();

export const POST = publicRoute(
  (request) => { const t = tokenOf(request); return () => ownsCaptureToken(t); },
  async (request: NextRequest) => {
    await connection();
    const token = tokenOf(request);
    if (!ownsCaptureToken(token)) return failure({ error: "Capture isn't set up or the token was revoked.", code: "forbidden", status: 401 });
    const now = Date.now();
    const hits = (recent.get(token) ?? []).filter((t) => now - t < 60_000);
    if (hits.length >= 30) return failure({ error: "Too many saves at once. Wait a minute.", code: "throttled", status: 429 });
    hits.push(now); recent.set(token, hits);
    if (recent.size > 500) recent.clear();
    const body = (await request.json().catch(() => null)) as { profiles?: unknown } | null;
    // Google results (title and description) are read by the LM Studio search agent first: it pulls out the full email, phone, place, job title and
    // company. If it is off or unsure, the built-in reader's values are used, so saving never depends on it.
    let profiles = body?.profiles;
    let readBy = 0;
    if (Array.isArray(profiles) && profiles.some((p) => p && typeof p === "object" && (p as { kind?: unknown }).kind === "serp")) {
      const e = await enrichWithAgent((profiles as SerpResultIn[]).slice(0, 50), (system, sentence, max, payload) => askLmStudio(system, sentence, max, payload));
      profiles = e.items; readBy = e.read;
    }
    const r = captureProfiles(profiles);
    if (!r.ok) return failure({ error: r.error, code: "invalid", status: r.status });
    // The list got the people; the LinkedIn database gets the full records (and shares company facts with the people who work there).
    const db = await captureToDatabase(r.records);
    const { records: _records, ...counts } = r;
    void _records;
    return done({ ...counts, readBy, stored: db.ok ? db.backend : null, warning: db.ok ? undefined : db.error });
  },
);
