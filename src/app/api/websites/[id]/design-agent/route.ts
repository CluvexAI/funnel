import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { migrateDoc } from "@/components/builder/model";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";
import { DesignUnavailable, MAX_MESSAGE, runDesignAgent } from "@/lib/websites/design-agent";
import { getSite } from "@/lib/websites/store";

type Ctx = { params: Promise<{ id: string }> };

// POST /api/websites/:id/design-agent: one message to the AI Design Agent. The editor sends the draft it is showing (it may not be saved
// yet); the reply is a list of section operations it applies itself. Nothing is saved or published here. Charged per answered message.
export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const site = getSite((await params).id);
  if (!site) return failure({ error: "Website not found.", code: "not_found", status: 404 });
  const message = str(r.body.message).trim();
  if (!message) return failure({ error: "Type a message first.", code: "invalid", status: 400 });
  if (message.length > MAX_MESSAGE) return failure({ error: `Keep the message under ${MAX_MESSAGE} characters.`, code: "invalid", status: 400 });
  if (JSON.stringify(r.body.doc ?? "").length > 6_000_000) return failure({ error: "This website is too large.", code: "too_large", status: 413 });
  const doc = migrateDoc(r.body.doc);
  const page = doc?.pages.find((p) => p.id === r.body.pageId);
  if (!doc || !page) return failure({ error: "That page could not be read.", code: "invalid", status: 400 });
  const history = (Array.isArray(r.body.history) ? r.body.history : []).slice(-6)
    .map((h) => h as { role?: unknown; text?: unknown })
    .filter((h) => typeof h?.text === "string")
    .map((h) => ({ role: h.role === "assistant" ? ("assistant" as const) : ("user" as const), text: String(h.text).slice(0, 600) }));

  try {
    const out = await metered(currentWorkspace(), "website-ai-edit", () =>
      runDesignAgent({
        siteName: site.name, pageName: page.name, tree: page.tree, global: doc.global, message, history,
        selectedId: typeof r.body.selectedId === "string" ? r.body.selectedId : null,
        language: str(r.body.language).slice(0, 20) || "English",
        mode: r.body.mode === "ask" ? "ask" : "agent",
        effort: r.body.effort === "low" || r.body.effort === "high" ? r.body.effort : "medium",
        reference: str(r.body.reference).slice(0, 6000),
      }));
    if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
    return done({ reply: out.value.reply, ops: out.value.ops });
  } catch (e) {
    if (e instanceof DesignUnavailable) return failure({ error: e.message, code: "unavailable", status: 503 });
    throw e;
  }
}, ["admin", "reseller"]);
