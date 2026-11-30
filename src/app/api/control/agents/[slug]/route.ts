// Agent Configuration Center — one agent's profile (admin accounts only).
//   GET   -> the whole profile: versions, files, guardrails, tiers, connectors, memory, schedules, tests, runs, performance, suggestions, reviews
//   POST {action, ...} — see the switch below. Edits save to a DRAFT version and go live only on "publish"; every action is audited.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { profilePayload } from "@/lib/agents/admin";
import { isValidCron } from "@/lib/agents/cron";
import { hasParamSchema, validateParams } from "@/lib/agents/params";
import { removeAgentKey, saveAgentKey, setAgentProvider } from "@/lib/agents/keys";
import { approveSuggestion, learnFromData, rejectSuggestion } from "@/lib/agents/improve";
import { runTestSuite } from "@/lib/agents/testing";
import {
  annotateRun, copyFiles, decideApproval, deleteFile, deleteSchedule, deleteTest, discardDraft, getAgent, publishDraft, rollbackTo, saveDraft, saveSchedule, saveTest, setAgentStatus,
  setAgentConnectors, setGuardrails, setMemory, setTiers, updateAgentSettings, upsertFile,
} from "@/lib/agents/store";
import { FILE_KINDS, type FileKind } from "@/lib/agents/types";

type Ctx = { params: Promise<{ slug: string }> };

export const GET = adminRoute(async (_request: NextRequest, _actor: Actor, ctx: Ctx) => {
  await connection();
  const { slug } = await ctx.params;
  const p = profilePayload(slug);
  if (!p) return failure({ error: "That agent doesn't exist.", code: "missing", status: 404 });
  return done(p, { headers: { "Cache-Control": "no-store" } });
});

export const POST = adminRoute(async (request: NextRequest, actor: Actor, ctx: Ctx) => {
  await connection();
  const { slug } = await ctx.params;
  if (!getAgent(slug)) return failure({ error: "That agent doesn't exist.", code: "missing", status: 404 });
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const b = r.body;
  const refuse = (out: { ok: false; error: string; status: number }) => failure({ error: out.error, code: "refused", status: out.status });
  const ok = (out: { ok: true } | { ok: false; error: string; status: number }, extra: object = {}) => (out.ok ? done(extra) : refuse(out));

  switch (str(b.action)) {
    // ── Role & Instructions (draft) ──
    case "save-draft": {
      // Rules-based agents: out-of-range or non-numeric parameters are refused here, before they can reach a draft.
      let params: unknown = b.params;
      if (hasParamSchema(slug) && b.params && typeof b.params === "object") {
        const checked = validateParams(slug, b.params as Record<string, unknown>);
        if (!checked.ok) return failure({ error: checked.error, code: "invalid", status: 400 });
        params = checked.params;
      }
      return ok(saveDraft(slug, { role: b.role as object, instructions: b.instructions, model: b.model, maxTokens: b.maxTokens, params, note: b.note }, actor));
    }
    // ── API key (stored encrypted; never returned) ──
    case "save-key": return ok(saveAgentKey(slug, b.apiKey, actor));
    case "clear-key": return ok(removeAgentKey(slug, actor));
    case "set-provider": return ok(setAgentProvider(slug, b.provider, actor));
    case "discard-draft": return ok(discardDraft(slug, actor));
    case "publish": {
      const out = publishDraft(slug, actor, str(b.note));
      return out.ok ? done({ version: out.version.n }) : refuse(out);
    }
    case "rollback": {
      const out = rollbackTo(slug, Number(b.n), actor);
      return out.ok ? done({ version: out.version.n }) : refuse(out);
    }
    case "settings": return ok(updateAgentSettings(slug, { owner: b.owner, passThreshold: b.passThreshold, monthlyCapUsd: b.monthlyCapUsd, summary: b.summary }, actor));
    case "status": {
      const status = str(b.status);
      if (status !== "active" && status !== "paused") return failure({ error: "Unknown status.", code: "invalid", status: 400 });
      return ok(setAgentStatus(slug, status, actor));
    }

    // ── Files (skills and workspace files) ──
    case "save-file": {
      const out = upsertFile(slug, b.kind, b.path, b.content, actor);
      return out.ok ? done({ file: out.file }) : refuse(out);
    }
    case "delete-file": return ok(deleteFile(slug, str(b.id), actor));
    case "copy-files": {
      const kinds = (Array.isArray(b.kinds) ? b.kinds : []).filter((k): k is FileKind => FILE_KINDS.includes(k as FileKind));
      const out = copyFiles(str(b.from), slug, kinds.length ? kinds : ["skill"], actor);
      return out.ok ? done({ copied: out.copied }) : refuse(out);
    }

    // ── Guardrails, tiers, connectors, memory ──
    case "save-guardrails": return ok(setGuardrails(slug, { brandVoice: b.brandVoice as string, bannedTerms: b.bannedTerms as string[], neverDo: b.neverDo as string[], confirmBeforeDelete: b.confirmBeforeDelete as boolean }, actor));
    case "save-tiers": return ok(setTiers(slug, b.tiers, actor));
    case "save-connectors": return ok(setAgentConnectors(slug, b.connectors, actor));
    case "save-memory": return ok(setMemory(slug, { pastChatSearch: b.pastChatSearch as boolean, memoryGeneration: b.memoryGeneration as boolean, maxKb: b.maxKb as number, retentionDays: b.retentionDays as number }, actor));

    // ── Scheduling ──
    case "save-schedule": {
      const out = saveSchedule(slug, { id: b.id, cron: b.cron, task: b.task, label: b.label, enabled: b.enabled }, actor, isValidCron);
      return out.ok ? done({ schedule: out.schedule }) : refuse(out);
    }
    case "delete-schedule": return ok(deleteSchedule(slug, str(b.id), actor));

    // ── Testing ──
    case "save-test": {
      const out = saveTest(slug, { id: b.id, type: b.type, name: b.name, input: b.input, expectContains: b.expectContains, expectNotContains: b.expectNotContains, expectDecline: b.expectDecline }, actor);
      return out.ok ? done({ test: out.test }) : refuse(out);
    }
    case "delete-test": return ok(deleteTest(slug, str(b.id), actor));
    case "run-tests": {
      const out = await runTestSuite(slug, { which: b.which === "live" ? "live" : "draft" });
      return out.ok ? done({ run: out.run }) : refuse(out);
    }

    // ── Learn from data · improve skills · review ──
    case "learn": {
      const out = await learnFromData(slug);
      return out.ok ? done({ created: out.created, message: out.message }) : refuse(out);
    }
    case "approve-suggestion": {
      const out = approveSuggestion(str(b.id), actor, str(b.note));
      if (!out.ok) return refuse(out);
      // Approval makes a DRAFT; run the suite on it straight away so the result is waiting at Publish.
      const tested = await runTestSuite(slug, { which: "draft" });
      return done({ draft: out.draftN, tests: tested.ok ? { passed: tested.run.passed, total: tested.run.total, mode: tested.run.mode } : null });
    }
    case "reject-suggestion": {
      const out = rejectSuggestion(str(b.id), actor, str(b.note));
      return out.ok ? done({}) : refuse(out);
    }
    case "decide-approval": {
      const decision = str(b.decision);
      if (decision !== "approved" && decision !== "rejected") return failure({ error: "Unknown decision.", code: "invalid", status: 400 });
      const out = decideApproval(str(b.id), decision, actor, str(b.note));
      return out.ok ? done({ item: out.item }) : refuse(out);
    }
    case "rate-run": return ok(annotateRun(str(b.id), { rating: b.rating, edited: b.edited, outcome: b.outcome }));

    default:
      return failure({ error: "Unknown action.", code: "action", status: 400 });
  }
});
