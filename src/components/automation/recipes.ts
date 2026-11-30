// Automation — recipes (plan §10): ready-made nurturing workflows. Each recipe
// wires every §7 scenario its channels can produce and scores 100 % against the
// coverage checker (§12.3 / AC3). Stage references are names resolved against
// the target pipeline at install time (§5.1 target = Pipeline CRM).

import type { WfCategory, WfEdge, WfNode, WfNodeConfig, WfNodeKind, WorkflowGraph } from "./types";
import { autoLayout, defaultGuards, estimateWorkflow } from "./graph";
import { migrateGraphV2 } from "./strings";
import { makeNode, outputsOf } from "./catalog";

export interface WfRecipe {
  key: string;
  name: string;
  category: WfCategory;
  description: string;
  /** Stage names referenced by the recipe (resolved to lane ids at install). */
  stages: string[];
  build: (stage: (name: string) => string) => WorkflowGraph;
}

// ─── Builder ────────────────────────────────────────────────────────────────

interface B {
  add(kind: WfNodeKind, label: string, config?: WfNodeConfig): string;
  link(from: string, port: string, to: string): void;
  /** Wires every output port of a node through a map (missing ports fall to `fallback`). */
  wire(key: string, map: Record<string, string>, fallback?: string): void;
}

function build(fn: (b: B) => void): WorkflowGraph {
  const nodes: WfNode[] = [];
  const edges: WfEdge[] = [];
  const seq = () => String(edges.length + nodes.length + 1);
  const b: B = {
    add(kind, label, config) {
      const n = makeNode(kind, 0, 0, label);
      n.key = `${kind}_${seq()}`;
      n.config = { ...n.config, ...(config ?? {}) };
      nodes.push(n);
      return n.key;
    },
    link(from, port, to) {
      edges.push({ id: `e_${seq()}_${port}`, from, port, to });
    },
    wire(key, map, fallback) {
      const node = nodes.find((n) => n.key === key);
      if (!node) return;
      for (const p of outputsOf(node)) {
        const target = map[p.id] ?? fallback;
        if (target) this.link(key, p.id, target);
      }
    },
  };
  fn(b);
  // Safety net (§22): no branch may end silently — every unconnected output port
  // of every non-terminal node lands in an explicit stop so validation stays clean
  // and leads never vanish.
  const terminal = new Set(nodes.filter((n) => n.kind === "stop" || n.kind === "goal_reached").map((n) => n.key));
  const healStop = (): string => {
    const existing = nodes.find((x) => x.label === "End of path")?.key;
    if (existing) return existing;
    const stop = makeNode("stop", 0, 0, "End of path");
    stop.key = `stop_${seq()}`;
    stop.config = { reason: "End of path" };
    nodes.push(stop);
    terminal.add(stop.key);
    return stop.key;
  };
  for (const n of [...nodes]) {
    if (terminal.has(n.key)) continue;
    for (const p of outputsOf(n)) {
      if (edges.some((e) => e.from === n.key && e.port === p.id)) continue;
      edges.push({ id: `e_heal_${seq()}`, from: n.key, port: p.id, to: healStop() });
    }
  }
  // §11 — recipes ship on graph schema v2 with polarity strings inferred and
  // converging detail strings collapsed into group strings where behaviour is equal.
  return migrateGraphV2(autoLayout({ nodes, edges, guards: defaultGuards() })).graph;
}

/** Shared outcome handlers every call branch routes into (§7.1 / §7.2). */
interface Sides {
  hot: string;
  ni: string;
  cb: string;
  dnc: string;
  human: string;
  verify: string;
  stopFail: string;
  retry: string;
  nextDay: string;
  fallback: string;
  infoWait: string;
}

/** CRM/flow handlers + pacing waits only — message nodes are created per recipe. */
function sideCluster(b: B, stage: (name: string) => string): Sides {
  const hot = b.add("crm_move_stage", "Move: Hot", { laneId: stage("Hot"), reason: "Interested — workflow" });
  const taskOwner = b.add("crm_task", "Owner: close now", { title: "Hot lead — call now", type: "callback", dueHours: 1 });
  const goal = b.add("goal_reached", "Goal: verified", { reason: "Verified & interested" });
  b.link(hot, "done", taskOwner);
  b.link(taskOwner, "done", goal);

  const ni = b.add("crm_add_tag", "Tag: not interested", { tag: "not_interested" });
  const niStop = b.add("stop", "Stop — not interested", { reason: "Not interested — no further outreach" });
  b.link(ni, "done", niStop);

  const cb = b.add("crm_move_stage", "Move: Call Later", { laneId: stage("Call Later"), reason: "Callback requested" });

  const dnc = b.add("crm_set_dnc", "Opt out", { scope: "all" });
  const dncStop = b.add("stop", "Stop — opted out", { reason: "Lead asked not to be contacted" });
  b.link(dnc, "done", dncStop);

  const human = b.add("crm_task", "Urgent: human handoff", { title: "Urgent — lead asked for a human", type: "follow_up", dueHours: 1 });
  const humanStop = b.add("stop", "Stop — human takeover", { reason: "Handed to a human" });
  b.link(human, "done", humanStop);

  const verify = b.add("crm_task", "Verify contact details", { title: "Verify contact details", type: "follow_up", dueHours: 24 });
  const verifyStop = b.add("stop", "Stop — invalid contact", { reason: "Invalid contact details" });
  b.link(verify, "done", verifyStop);

  const stopFail = b.add("stop", "Stop — technical failure", { reason: "Provider failure — flagged for review" });
  const retry = b.add("wait_duration", "Wait 30 min", { durationMs: 30 * 60000 });
  const nextDay = b.add("wait_until", "Next day 10:00", { atLocalTime: "10:00", useVariable: false, maxWaitHours: 24 });
  const fallback = b.add("crm_move_stage", "Move: Cold", { laneId: stage("Cold"), reason: "No contact — nurture" });
  const infoWait = b.add("wait_duration", "Wait 2 days", { durationMs: 2 * 24 * 3600 * 1000 });

  return { hot, ni, cb, dnc, human, verify, stopFail, retry, nextDay, fallback, infoWait };
}

/** Creates an SMS node wired per §6.2 (delivered/replied/no_response/failed/blocked). */
function addSms(b: B, label: string, template: string, s: Sides, sw: string, delivered: string, noResponse: string): string {
  const key = b.add("channel_sms", label, { template, continueOnDelivery: true, replyWindowHours: 48 });
  b.wire(key, {
    delivered,
    replied: sw,
    clicked: sw,
    no_response: noResponse,
    failed: s.stopFail,
    blocked: s.nextDay,
    otherwise: noResponse,
  });
  return key;
}

/** Creates an email node wired per §6.2 (incl. bounce / unsubscribe / complaint). */
function addEmail(b: B, label: string, template: string, s: Sides, sw: string, delivered: string, noResponse: string): string {
  const key = b.add("channel_email", label, { template, continueOnDelivery: true, replyWindowHours: 72, tracking: true });
  const badEmail = b.add("crm_add_tag", "Tag: bad email", { tag: "email_invalid" });
  const badStop = b.add("stop", "Stop — email undeliverable", { reason: "Hard bounce — address suppressed" });
  b.link(badEmail, "done", badStop);
  b.wire(key, {
    delivered,
    replied: sw,
    clicked: sw,
    opened: delivered,
    bounced_hard: badEmail,
    bounced_soft: delivered,
    unsubscribed: s.dnc,
    complaint: s.dnc,
    no_response: noResponse,
    failed: s.stopFail,
    blocked: s.nextDay,
    otherwise: noResponse,
  });
  return key;
}

/** Wires a call node's outcomes; `full` adds the §7.1 side scenarios.
 *  `overrides` routes specific outcomes elsewhere (used to keep retry ladders acyclic). */
function wireCall(b: B, key: string, s: Sides, opts: { noAnswer: string; full?: boolean; fallback?: string; overrides?: Record<string, string> }): void {
  const fallback = opts.fallback ?? s.fallback;
  const map: Record<string, string> = {
    connected_interested: s.hot,
    connected_not_interested: s.ni,
    call_later: s.cb,
    send_info: s.infoWait,
    no_answer: opts.noAnswer,
    do_not_contact: s.dnc,
    blocked: s.nextDay,
    otherwise: fallback,
    ...(opts.overrides ?? {}),
  };
  if (opts.full) {
    Object.assign(map, {
      busy: s.retry,
      unreachable: s.retry,
      voicemail: s.retry,
      hung_up_early: s.nextDay,
      wrong_number: s.verify,
      invalid_number: s.verify,
      needs_human: s.human,
      failed: s.stopFail,
      task_overdue: s.nextDay,
      task_skipped: s.fallback,
    });
    // full ladders keep the overrides winning over the side scenarios
    Object.assign(map, opts.overrides ?? {});
  }
  b.wire(key, map, fallback);
}

/** Reply router shared by message nodes (§8 intent taxonomy). */
function addReplySwitch(b: B, s: Sides): string {
  const sw = b.add("switch_outcome", "Reply intent", { variable: "{{intent}}", cases: "positive, call_later, stop" });
  b.wire(sw, { positive: s.hot, call_later: s.cb, stop: s.dnc }, s.human);
  return sw;
}

// ─── Recipes (§10) ──────────────────────────────────────────────────────────

const speedToLead = (stage: (n: string) => string): WorkflowGraph =>
  build((b) => {
    const t = b.add("trigger_lead_created", "Lead created");
    const s = sideCluster(b, stage);
    const sw = addReplySwitch(b, s);

    const smsConfirm = addSms(
      b,
      "Instant confirmation",
      "Hi {{lead.first_name}}, thanks for your enquiry — {{business_name}} will call you shortly.",
      s,
      sw,
      "", // wired below: delivery leads into the first call
      "",
    );
    b.link(t, "start", smsConfirm);
    const call1 = b.add("channel_call_ai", "Call attempt 1", { goal: "Verify the lead and book a short meeting." });
    b.link(smsConfirm, "delivered", call1);
    b.link(smsConfirm, "no_response", call1);
    b.link(smsConfirm, "otherwise", call1);
    wireCall(b, call1, s, { noAnswer: s.retry, full: true });

    // Second (and final) attempt — also the promised callback. Everything that is
    // not a conversation outcome settles into the nurture path (no retry loops).
    const call2 = b.add("channel_call_ai", "Call attempt 2 / promised callback", { goal: "Second attempt or the promised callback." });
    const nudge = addSms(
      b,
      "Tried to reach you",
      "Hi {{lead.first_name}}, {{business_name}} tried calling you. When is a good time?",
      s,
      sw,
      call2,
      call2,
    );
    b.link(s.retry, "done", nudge);

    // Callback path: confirm the requested time, wait for it, call again.
    const smsCb = addSms(
      b,
      "Confirm callback",
      "Thanks {{lead.first_name}} — {{business_name}} will call you on {{callback_at}}.",
      s,
      sw,
      "",
      "",
    );
    const waitCb = b.add("wait_until", "Wait until {{callback_at}}", { useVariable: true, atLocalTime: "17:30", maxWaitHours: 72 });
    b.link(s.cb, "done", smsCb);
    b.link(smsCb, "delivered", waitCb);
    b.link(smsCb, "no_response", waitCb);
    b.link(smsCb, "otherwise", waitCb);

    b.link(waitCb, "done", call2);
    b.link(s.nextDay, "done", call2);
    b.link(s.infoWait, "done", call2);
    wireCall(b, call2, s, {
      noAnswer: s.fallback,
      fallback: s.fallback,
      overrides: {
        call_later: s.fallback,
        send_info: s.fallback,
        blocked: s.fallback,
        hung_up_early: s.fallback,
        task_overdue: s.fallback,
        task_skipped: s.fallback,
      },
    });

    // Exhausted ladder continues into nurture.
    const emailFinal = addEmail(
      b,
      "Nurture email",
      "Hi {{lead.first_name}}, we couldn't reach you. {{business_name}} is here when you're ready.",
      s,
      sw,
      "",
      "",
    );
    b.link(s.fallback, "done", emailFinal);
    const stopCold = b.add("stop", "Stop — continue nurture", { reason: "Follow-up ladder exhausted" });
    b.link(emailFinal, "delivered", stopCold);
    b.link(emailFinal, "opened", stopCold);
    b.link(emailFinal, "no_response", stopCold);
    b.link(emailFinal, "otherwise", stopCold);
  });

const noAnswerLadder = (stage: (n: string) => string): WorkflowGraph =>
  build((b) => {
    const t = b.add("trigger_stage_enter", "Enters stage", { laneId: stage("Contacted") });
    const s = sideCluster(b, stage);
    const sw = addReplySwitch(b, s);

    const call1 = b.add("channel_call_ai", "Call attempt 1", { goal: "Reach the lead and qualify." });
    b.link(t, "start", call1);
    wireCall(b, call1, s, { noAnswer: s.retry, full: true });

    const nudge = addSms(
      b,
      "Tried to reach you",
      "Hi {{lead.first_name}}, {{business_name}} tried calling you. When is a good time?",
      s,
      sw,
      "",
      "",
    );
    b.link(s.retry, "done", nudge);

    const call2 = b.add("channel_call_ai", "Call attempt 2", { goal: "Second attempt." });
    b.link(nudge, "delivered", call2);
    b.link(nudge, "no_response", call2);
    b.link(nudge, "otherwise", call2);
    wireCall(b, call2, s, { noAnswer: s.nextDay, fallback: s.fallback });

    const wait4h = b.add("wait_duration", "Wait 4 hours", { durationMs: 4 * 3600 * 1000 });
    b.link(s.nextDay, "done", wait4h);
    const call3 = b.add("channel_call_ai", "Call attempt 3", { goal: "Final attempt." });
    b.link(wait4h, "done", call3);
    wireCall(b, call3, s, {
      noAnswer: s.fallback,
      fallback: s.fallback,
      overrides: { call_later: s.fallback, send_info: s.fallback, blocked: s.fallback, hung_up_early: s.fallback, task_overdue: s.fallback },
    });
    // callback / info asks from earlier attempts land on the final attempt
    b.link(s.cb, "done", call3);
    b.link(s.infoWait, "done", call3);

    // Exhausted → messaging fallback → cold nurture.
    const smsFinal = addSms(
      b,
      "Final SMS",
      "Hi {{lead.first_name}}, we couldn't reach you. Reply any time — {{business_name}}.",
      s,
      sw,
      "",
      "",
    );
    b.link(s.fallback, "done", smsFinal);
    const emailFinal = addEmail(
      b,
      "Nurture email",
      "Hi {{lead.first_name}}, here's what {{business_name}} can do for you. Reply if you'd like a call.",
      s,
      sw,
      "",
      "",
    );
    b.link(smsFinal, "delivered", emailFinal);
    b.link(smsFinal, "no_response", emailFinal);
    b.link(smsFinal, "otherwise", emailFinal);
    const stopCold = b.add("stop", "Stop — cold nurture", { reason: "Ladder exhausted — continue nurture" });
    b.link(emailFinal, "delivered", stopCold);
    b.link(emailFinal, "opened", stopCold);
    b.link(emailFinal, "no_response", stopCold);
    b.link(emailFinal, "otherwise", stopCold);
  });

const callbackHandler = (stage: (n: string) => string): WorkflowGraph =>
  build((b) => {
    const t = b.add("trigger_manual", "Enroll (callback requested)");
    const s = sideCluster(b, stage);
    const sw = addReplySwitch(b, s);

    const call1 = b.add("channel_call_task", "Owner call", {
      assignee: "owner",
      dueHours: 2,
      script: "Confirm the callback time the lead asked for.",
    });
    b.link(t, "start", call1);
    wireCall(b, call1, s, { noAnswer: s.retry, full: true });

    // call_later → confirm the promised time, wait for it, remind the owner, call.
    const smsConfirm = addSms(
      b,
      "Confirm callback",
      "Thanks {{lead.first_name}} — {{business_name}} will call you on {{callback_at}}.",
      s,
      sw,
      "",
      "",
    );
    b.link(s.cb, "done", smsConfirm);
    const waitCb = b.add("wait_until", "Wait until {{callback_at}}", { useVariable: true, atLocalTime: "17:30", maxWaitHours: 72 });
    b.link(smsConfirm, "delivered", waitCb);
    b.link(smsConfirm, "no_response", waitCb);
    b.link(smsConfirm, "otherwise", waitCb);
    const reminder = b.add("crm_task", "Reminder: callback due", { title: "Callback due — {{callback_at}}", type: "callback", dueHours: 1 });
    b.link(waitCb, "done", reminder);

    const call2 = b.add("channel_call_ai", "Callback call", { goal: "The callback the lead asked for." });
    b.link(reminder, "done", call2);
    wireCall(b, call2, s, {
      noAnswer: s.fallback,
      fallback: s.fallback,
      overrides: { call_later: s.fallback, send_info: s.fallback, blocked: s.fallback, hung_up_early: s.fallback, task_overdue: s.fallback },
    });

    // Missed callback → apologise once, ask for a new time, then one rescheduled attempt.
    const smsApology = addSms(
      b,
      "Missed you — new time?",
      "Sorry we missed you, {{lead.first_name}}. When should {{business_name}} call?",
      s,
      sw,
      s.nextDay,
      s.nextDay,
    );
    b.link(s.retry, "done", smsApology);
    b.link(s.nextDay, "done", call2);
  });

const coldNurture = (stage: (n: string) => string): WorkflowGraph =>
  build((b) => {
    const t = b.add("trigger_stage_enter", "Enters Cold", { laneId: stage("Cold") });
    const s = sideCluster(b, stage);
    const sw = addReplySwitch(b, s);

    const email1 = addEmail(
      b,
      "Day 0 · intro email",
      "Hi {{lead.first_name}}, here's how {{business_name}} helps. Reply with questions any time.",
      s,
      sw,
      "",
      "",
    );
    b.link(t, "start", email1);
    const wait3a = b.add("wait_duration", "Wait 3 days", { durationMs: 3 * 24 * 3600 * 1000 });
    b.link(email1, "delivered", wait3a);
    b.link(email1, "opened", wait3a);
    b.link(email1, "no_response", wait3a);
    b.link(email1, "otherwise", wait3a);

    const sms1 = addSms(
      b,
      "Day 3 · SMS check-in",
      "Hi {{lead.first_name}}, still happy to help — {{business_name}}.",
      s,
      sw,
      "",
      "",
    );
    b.link(wait3a, "done", sms1);
    const wait3b = b.add("wait_duration", "Wait 3 days", { durationMs: 3 * 24 * 3600 * 1000 });
    b.link(sms1, "delivered", wait3b);
    b.link(sms1, "no_response", wait3b);
    b.link(sms1, "otherwise", wait3b);

    const email2 = addEmail(
      b,
      "Day 6 · FAQ email",
      "Hi {{lead.first_name}}, the most common questions about {{offer}}, answered.",
      s,
      sw,
      "",
      "",
    );
    b.link(wait3b, "done", email2);
    const wait4 = b.add("wait_duration", "Wait 4 days", { durationMs: 4 * 24 * 3600 * 1000 });
    b.link(email2, "delivered", wait4);
    b.link(email2, "opened", wait4);
    b.link(email2, "no_response", wait4);
    b.link(email2, "otherwise", wait4);

    const engaged = b.add("condition", "Engaged?", { left: "{{intent}}", op: "equals", right: "positive" });
    b.link(wait4, "done", engaged);
    b.link(engaged, "true", s.hot);

    const emailFinal = addEmail(
      b,
      "Day 10 · closing email",
      "Hi {{lead.first_name}}, we'll stop here unless you'd like us to keep in touch — {{business_name}}.",
      s,
      sw,
      "",
      "",
    );
    b.link(engaged, "false", emailFinal);
    const tagDone = b.add("crm_add_tag", "Tag: nurture completed", { tag: "nurture_completed" });
    const stopDone = b.add("stop", "Stop — nurture completed", { reason: "14-day nurture completed" });
    b.link(tagDone, "done", stopDone);
    b.link(emailFinal, "delivered", tagDone);
    b.link(emailFinal, "opened", tagDone);
    b.link(emailFinal, "no_response", tagDone);
    b.link(emailFinal, "otherwise", tagDone);
  });

export const WF_RECIPES: WfRecipe[] = [
  {
    key: "speed_to_lead",
    name: "Speed to lead",
    category: "speed_to_lead",
    description: "Instant confirmation, call attempt with every outcome handled, callback + info paths, clean exits.",
    stages: ["Hot", "Cold", "Call Later"],
    build: speedToLead,
  },
  {
    key: "no_answer_ladder",
    name: "No-answer ladder",
    category: "nurture",
    description: "Three attempts at different times with nudges, then messaging fallback and cold nurture.",
    stages: ["Contacted", "Hot", "Cold", "Call Later"],
    build: noAnswerLadder,
  },
  {
    key: "callback_handler",
    name: "Callback handler",
    category: "callback",
    description: "Captures the callback time, confirms it, reminds the owner, calls at the right moment, reschedules once.",
    stages: ["Hot", "Cold", "Call Later"],
    build: callbackHandler,
  },
  {
    key: "cold_nurture_14d",
    name: "Cold nurture · 14 days",
    category: "nurture",
    description: "Email → SMS → FAQ email → engaged check → closing email with nurture_completed tag.",
    stages: ["Hot", "Cold", "Call Later"],
    build: coldNurture,
  },
];

export function recipeByKey(key: string): WfRecipe | null {
  return WF_RECIPES.find((r) => r.key === key) ?? null;
}

/** Install helper: builds a recipe graph with stage names resolved to lane ids. */
export function buildRecipeGraph(key: string, resolveStage: (name: string) => string): WorkflowGraph | null {
  const recipe = recipeByKey(key);
  return recipe ? recipe.build(resolveStage) : null;
}

/** Recipe preview metrics for the gallery (§10 volume/cost preview). */
export function recipePreview(graph: WorkflowGraph): { nodes: number; costPerLead: number } {
  return { nodes: graph.nodes.length, costPerLead: estimateWorkflow(graph).costPerLead };
}
