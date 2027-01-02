// Agent Configuration Center — one agent's profile (admin accounts only).
//   GET   -> the whole profile: versions, files, guardrails, tiers, connectors, memory, schedules, tests, runs, performance, suggestions, reviews
//   POST {action, ...} — see the switch below. Edits save to a DRAFT version and go live only on "publish"; every action is audited.

import { importSkillPack } from "@/lib/agents/skill-packs";
import { saveAgentNotify } from "@/lib/agents/notify/store";
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { profilePayload } from "@/lib/agents/admin";
import { isValidCron } from "@/lib/agents/cron";
import { hasParamSchema, validateParams } from "@/lib/agents/params";
import { clearCooldowns } from "@/lib/agents/decision";
import { setDecision } from "@/lib/agents/store";
import { removeAgentKey, saveAgentKey, saveConnectorWithKey, setAgentProvider } from "@/lib/agents/keys";
import { findPlugin } from "@/lib/agents/plugins";
import { hostAllowed, sanitizeToolConfig } from "@/lib/agents/tool-config";
import { assertPublicUrl, runApprovedTool, STDIO_UNAVAILABLE, testToolConnector } from "@/lib/agents/tools";
import { approveSuggestion, learnFromData, rejectSuggestion } from "@/lib/agents/improve";
import { reviewAgentMemory } from "@/lib/agents/memory-review";
import { syncIndex } from "@/lib/agents/memory-index";
import { controlTask, createTask, getTask } from "@/lib/agents/long-tasks/store";
import { startInBackground } from "@/lib/agents/long-tasks/worker";
import { poolRunning } from "@/lib/agents/long-tasks/pool";
import { recordAudit } from "@/lib/admin/audit";
import { saveConfig } from "@/lib/agents/proactivity/store";
import { wakeNow } from "@/lib/agents/proactivity/wake";
import { calendarSignals } from "@/lib/agents/proactivity/signals";
import { runTestSuite } from "@/lib/agents/testing";
import { askAgent } from "@/lib/agents/ask";
import { clearOutputs, deleteOutput, saveRunOutput } from "@/lib/agents/output-store";
import { OUTPUT_FORMATS, type OutputFormat } from "@/lib/agents/outputs";
import { listRuns } from "@/lib/agents/store";
import {
  setTaskAccess, annotateRun, copyFiles, decideApproval, setApprovalResult, deleteFile, deleteSkill, saveSkill, setAgentSkills, deleteSchedule, deleteTest, discardDraft, getAgent, publishDraft, rollbackTo, saveDraft, saveSchedule, saveTest, setAgentStatus,
  getAgentConnectors, getOutputSpec, setOutputSpec, resetDuties, resetPolicy, listConnectors, setAgentTools, setConnectorTools, setAgentConnectors, setDuties, setGuardrails, setMemory, setPolicy, setTiers, updateAgentSettings, upsertFile,
} from "@/lib/agents/store";
import { FILE_KINDS, isToolType, type FileKind } from "@/lib/agents/types";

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
    case "set-decision": return ok(setDecision(slug, { enabled: b.enabled, mode: b.mode, steps: b.steps, cooldownMin: b.cooldownMin }, actor));
    case "clear-cooldowns": { const cleared = clearCooldowns(); recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "agent.clear-resting-models", targetType: "agent", targetId: slug, reason: `Cleared ${cleared} resting model${cleared === 1 ? "" : "s"}`, details: { cleared } }); return done({ cleared }); }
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
    // ── This agent's rules: security, confidentiality, permissions, task integrity, communication, approvals ──
    case "save-rules": { const out = setPolicy(slug, b.policy, actor); return ok(out, out.ok ? { policy: out.policy } : {}); }
    // ── Output: save each run as a file ──
    case "save-output": { const out = setOutputSpec(slug, b.output, actor); return ok(out, out.ok ? { output: out.output } : {}); }
    case "export-run": {
      // Make a file from one past run now, in the chosen format (the run log keeps the first 2,000 characters of an answer).
      const run = listRuns(slug, 500).find((x) => x.id === str(b.runId));
      if (!run) return failure({ error: "That run was not found.", code: "missing", status: 404 });
      const format = str(b.format) as OutputFormat;
      if (!(OUTPUT_FORMATS as readonly string[]).includes(format)) return failure({ error: "Choose a file type.", code: "invalid", status: 400 });
      const spec = getOutputSpec(slug);
      const saved = saveRunOutput({ ...spec, format, keep: spec.keep }, { slug, agentName: getAgent(slug)?.name ?? slug, runId: run.id, at: run.at, input: run.input, output: run.output });
      return saved ? done({ file: saved }) : failure({ error: format === "media" ? "That answer has no image, audio or video link." : "That run has no answer to save.", code: "empty", status: 400 });
    }
    case "delete-output": return deleteOutput(slug, str(b.id)) ? done({}) : failure({ error: "That file was not found.", code: "missing", status: 404 });
    case "clear-outputs": return done({ removed: clearOutputs(slug) });
    case "save-duties": { const out = setDuties(slug, b.duties, actor); return ok(out, out.ok ? { duties: out.duties } : {}); }
    case "reset-duties": { const out = resetDuties(slug, actor); return ok(out, out.ok ? { duties: out.duties } : {}); }
    case "save-tool": {
      // Creates a tool (and gives it to this agent) or edits one. The whole configuration is checked here; the secret is encrypted on the way in.
      const kind = str(b.kind);
      if (!isToolType(kind)) return failure({ error: "Choose what kind of tool this is.", code: "refused", status: 400 });
      const id = str(b.connectorId);
      const existing = id ? listConnectors().find((c) => c.id === id) : undefined;
      if (id && (!existing || existing.type !== kind)) return failure({ error: "That tool doesn't exist.", code: "missing", status: 404 });
      const cfg = sanitizeToolConfig(kind, b.config);
      const bad = (error: string) => failure({ error, code: "refused", status: 400 });
      const target = str(b.target);
      let url = "";
      if (kind === "agent") {
        if (!target || target === slug || !getAgent(target)) return bad("Choose another AI agent.");
        if (getAgent(target)?.cls === "C") return bad("That agent runs on rules and cannot answer questions.");
      } else if (kind === "plugin") {
        const plugin = findPlugin(cfg.pluginId ?? "");
        if (!plugin) return bad("Choose an installed plugin.");
        if (cfg.pluginFunction && !plugin.functions.some((f) => f.name === cfg.pluginFunction)) return bad("That function is not in the plugin.");
      } else {
        if (kind === "mcp" && cfg.transport === "stdio") return bad(STDIO_UNAVAILABLE);
        url = str(b.baseUrl);
        let host = "";
        try { host = (await assertPublicUrl(url)).hostname; } catch (e) { return bad(e instanceof Error ? e.message : "That address is not allowed."); }
        if (cfg.allowedHosts?.length && !hostAllowed(host, cfg.allowedHosts)) return bad("The allowed hosts must include " + host + ", or be left empty.");
        if (cfg.authType === "oauth2" && (!cfg.oauthTokenUrl || !cfg.oauthClientId)) return bad("OAuth2 needs the token address and the client id.");
        if (cfg.authType === "basic" && !cfg.authUser) return bad("Basic sign-in needs a user name.");
        if (kind === "app" && cfg.path && !cfg.path.startsWith("/")) return bad("The path must start with /.");
      }
      const saved = saveConnectorWithKey({ id: existing?.id, type: kind, name: b.name, secretRef: b.secretRef ?? existing?.secretRef ?? "", notes: b.description, baseUrl: url, target: kind === "agent" ? target : "", config: cfg, apiKey: b.apiKey, clearKey: b.clearKey === true }, actor);
      if (!saved.ok) return refuse(saved);
      const mine = getAgentConnectors(slug);
      if (!mine.some((g) => g.connectorId === saved.connector.id)) {
        const access = b.access === "write" ? "write" : "read";
        const tools = mine.filter((g) => isToolType(listConnectors().find((c) => c.id === g.connectorId)?.type ?? ""));
        const out = setAgentTools(slug, [...tools, { connectorId: saved.connector.id, access, scope: b.scope, approval: access === "write" ? "human" : "auto" }], actor);
        if (!out.ok) return refuse(out);
      }
      return done({ connectorId: saved.connector.id });
    }
    case "save-tools": { const out = setAgentTools(slug, b.tools, actor); return ok(out); }
    case "discover-tool": {
      const c = listConnectors().find((x) => x.id === str(b.connectorId));
      if (!c || c.type !== "mcp") return failure({ error: "Choose an MCP server.", code: "refused", status: 400 });
      const t = await testToolConnector(c);
      if (!t.ok || !t.tools) return failure({ error: t.message, code: "refused", status: 502 });
      const out = setConnectorTools(c.id, t.tools, actor);
      return ok(out, { message: t.message });
    }
    case "test-tool": {
      const c = listConnectors().find((x) => x.id === str(b.connectorId));
      if (!c || !isToolType(c.type)) return failure({ error: "Choose a tool.", code: "refused", status: 400 });
      const t = await testToolConnector(c);
      return t.ok ? done({ message: t.message }) : failure({ error: t.message, code: "refused", status: 502 });
    }
    case "reset-rules": { const out = resetPolicy(slug, actor); return ok(out, out.ok ? { policy: out.policy } : {}); }
    case "save-tiers": return ok(setTiers(slug, b.tiers, actor));
    case "save-connectors": return ok(setAgentConnectors(slug, b.connectors, actor));
    case "save-memory": return ok(setMemory(slug, { pastChatSearch: b.pastChatSearch as boolean, memoryGeneration: b.memoryGeneration as boolean, maxKb: b.maxKb as number, retentionDays: b.retentionDays as number, agentWrites: b.agentWrites as boolean, dailyLog: b.dailyLog as boolean, semanticSearch: b.semanticSearch as boolean }, actor));

    case "review-memory": {
      // Reads the agent's changed daily files now (without waiting for the next scheduled review) and keeps what is worth keeping.
      const out = await reviewAgentMemory(slug, { force: true });
      return out.ok ? done({ message: out.message, promoted: out.promoted }) : refuse({ ok: false, error: out.message, status: 500 });
    }

    // ── The shared skill library ──
    case "save-skill": {
      const out = saveSkill({ name: b.name, description: b.description, instructions: b.instructions, files: b.files }, actor);
      return out.ok ? done({ skill: out.skill }) : refuse(out);
    }
    case "delete-skill": return ok(deleteSkill(str(b.name), actor));
    case "import-skill-pack": {
      // A ready-made pack from the code's own list (never a path or address from the request), optionally switched on for this agent.
      const out = importSkillPack(str(b.pack), actor, b.enable === true ? slug : undefined);
      return out.ok ? done({ added: out.added, enabledFor: out.enabledFor }) : failure({ error: out.error, code: out.status === 404 ? "missing" : "invalid", status: out.status });
    }
    case "set-agent-skills": return ok(setAgentSkills(slug, b.skills, actor));

    case "rebuild-memory-index": {
      // Embeds every memory line again (a new embedding model, or a fresh start), up to 200 lines per press; press again if some are still to do.
      const out = await syncIndex(slug, { rebuild: true });
      return out.ok ? done({ message: out.message }) : refuse({ ok: false, error: out.message, status: 502 });
    }

    // ── Long tasks (runs for minutes or days; saved step by step and resumed after a stop) ──
    case "start-long-task": {
      const a = getAgent(slug)!;
      if (a.cls === "C") return failure({ error: "This agent runs on rules and has no model, so it cannot work on a long task.", code: "refused", status: 400 });
      const hours = Number(b.timeoutHours);
      const out = createTask(slug, { title: str(b.title), goal: str(b.goal) }, actor.email, Date.now(), {
        source: "admin", priority: b.priority === "high" ? 1 : 0, idempotencyKey: str(b.idempotencyKey), ...(Number.isFinite(hours) && hours > 0 ? { timeoutMs: Math.round(hours * 3_600_000) } : {}),
      });
      if (!out.ok) return failure({ error: out.error, code: "invalid", status: 400 });
      if (out.duplicate) return done({ id: out.task.id, duplicate: true });
      recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "agent.start-long-task", targetType: "agent", targetId: slug, reason: out.task.title, details: { taskId: out.task.id } });
      if (!poolRunning()) startInBackground(out.task.id); // with workers running, one of them takes it from the queue
      return done({ id: out.task.id });
    }
    // ── Proactivity: when the agent wakes up on its own, and what it looks at ──
    case "save-proactivity": {
      const out = saveConfig(slug, { enabled: b.enabled, standing: b.standing, heartbeat: b.heartbeat as never, events: b.events as never }, actor);
      return ok(out);
    }
    case "save-notify": return ok(saveAgentNotify(slug, { enabled: b.enabled, minPriority: b.minPriority }));
    case "wake-now": {
      const w = await wakeNow(slug);
      return done({ wake: w });
    }
    case "preview-signals": return done({ signals: calendarSignals(Date.now()) });
    case "set-task-access": return ok(setTaskAccess(slug, b.on === true, actor));
    case "control-long-task": {
      const t = getTask(str(b.id));
      if (!t || t.agent !== slug) return failure({ error: "That task does not exist for this agent.", code: "missing", status: 404 });
      const action = str(b.control);
      if (action !== "pause" && action !== "resume" && action !== "cancel" && action !== "retry") return failure({ error: "Unknown task action.", code: "invalid", status: 400 });
      const out = controlTask(t.id, action, Date.now());
      if (!out.ok) return failure({ error: out.error, code: "refused", status: 400 });
      recordAudit({ actorId: actor.id, actorEmail: actor.email, action: `agent.${action}-long-task`, targetType: "agent", targetId: slug, reason: t.title, details: { taskId: t.id } });
      if ((action === "resume" || action === "retry") && !poolRunning()) startInBackground(t.id);
      return done({});
    }

    // ── Scheduling ──
    case "save-schedule": {
      const out = saveSchedule(slug, { id: b.id, cron: b.cron, task: b.task, label: b.label, enabled: b.enabled, goal: b.goal }, actor, isValidCron);
      return out.ok ? done({ schedule: out.schedule }) : refuse(out);
    }
    case "delete-schedule": return ok(deleteSchedule(slug, str(b.id), actor));

    // ── Testing ──
    case "save-test": {
      const out = saveTest(slug, { id: b.id, type: b.type, name: b.name, input: b.input, expectContains: b.expectContains, expectNotContains: b.expectNotContains, expectDecline: b.expectDecline }, actor);
      return out.ok ? done({ test: out.test }) : refuse(out);
    }
    case "delete-test": return ok(deleteTest(slug, str(b.id), actor));
    // ── Ask the agent one message and read its reply ──
    case "ask": {
      const out = await askAgent(slug, { message: str(b.message), which: b.which === "live" ? "live" : "draft" });
      return out.ok ? done({ result: out.result }) : refuse(out);
    }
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
      if (!out.ok) return refuse(out);
      // An approved tool call that was waiting is made now, in the workspace it was asked in, and what came of it is written on the item.
      if (decision === "approved" && out.item.run && !out.item.run.ranAt) {
        const made = await runApprovedTool(out.item);
        return done({ item: setApprovalResult(out.item.id, made.ok ? `Done: ${made.text}` : `Not done: ${made.text}`) ?? out.item });
      }
      return done({ item: out.item });
    }
    case "rate-run": return ok(annotateRun(str(b.id), { rating: b.rating, edited: b.edited, outcome: b.outcome }));

    default:
      return failure({ error: "Unknown action.", code: "action", status: 400 });
  }
});
