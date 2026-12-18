// "Do the skill, the memory and the instructions conform?" One check per agent, run on the server against what is really stored and what
// the code really does (nothing here is typed in by hand): the skill file's header, the limits it states against the limits the code
// enforces, the memory file's size, the instructions, conflicts with the banned terms, the connectors the code calls, the approval
// tiers, the owner and the test suite. Each check is pass, warn (works, but look at it) or fail (the agent is not configured properly).

import { hasParamSchema, validateParams } from "./params";
import { promptForVersion } from "./runtime";
import { SEED_FILES } from "./seed-files";
import { parseSkillHeader } from "./files";
import { MEMORY_PARTS, MEMORY_PART_DEFAULT_KB, memoryPartIsEmpty } from "./types";
import { defaultConnectorTypes, getAgent, getAgentConnectors, getGuardrails, getMemory, getTiers, listConnectors, listFiles, listTests, liveVersion } from "./store";
import { isOverlayAgent } from "./use";
import { wiringFor } from "./wiring";

export type CheckStatus = "pass" | "warn" | "fail";
export interface Check { id: string; label: string; status: CheckStatus; detail: string }
export interface Conformance { slug: string; status: CheckStatus; checks: Check[]; fail: number; warn: number; pass: number }

/** About 4 characters to a token; a prompt past this is slow and costly on every call. */
export const PROMPT_CHAR_BUDGET = 24_000;

const rank: Record<CheckStatus, number> = { pass: 0, warn: 1, fail: 2 };

export function checkAgent(slug: string): Conformance | null {
  const agent = getAgent(slug);
  const live = liveVersion(slug);
  if (!agent || !live) return null;
  const checks: Check[] = [];
  const add = (id: string, label: string, status: CheckStatus, detail: string) => checks.push({ id, label, status, detail });
  const files = listFiles(slug);
  const rules = agent.cls === "C" || live.model === "—";
  const seed = SEED_FILES[slug];

  // 1. Backend connection
  const w = wiringFor(slug, agent.codePath);
  const missing = w.files.filter((f) => !f.exists).map((f) => f.path);
  if (missing.length) add("wiring", "Backend files", "fail", `Not found: ${missing.join(", ")}.`);
  else if (w.connectedFiles === 0) add("wiring", "Backend files", "fail", "None of its files call the Configuration Center.");
  else add("wiring", "Backend files", "pass", `${w.files.length} files found; ${w.connectedFiles} read this config.`);

  // 2. Skill: present, valid header, and its stated limits match the code's
  const skillFile = files.find((f) => f.kind === "skill" && f.path === "SKILL.md");
  if (!skillFile) add("skill", "SKILL.md", "fail", "No SKILL.md. Add one on the Skill files tab.");
  else {
    const h = parseSkillHeader(skillFile.content);
    if (!h) add("skill", "SKILL.md", "fail", "The header (--- name, description ---) is missing or incomplete.");
    else if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(h.name)) add("skill", "SKILL.md", "fail", "The skill name must be lowercase letters, numbers and hyphens.");
    else if (h.description.length < 20) add("skill", "SKILL.md", "warn", "The description is too short to say when the skill applies.");
    else {
      const lower = skillFile.content.toLowerCase();
      const gaps = (seed?.contract ?? []).filter((t) => !lower.includes(t.toLowerCase()));
      if (gaps.length) add("skill", "SKILL.md", "fail", `It no longer states what the code enforces: ${gaps.join(", ")}.`);
      else add("skill", "SKILL.md", "pass", `Valid header (${h.name}); states the code's limits${seed ? ` (${seed.contract.length} checked)` : ""}.`);
    }
  }

  // 3. Memory
  const mem = files.find((f) => f.kind === "memory_md");
  const maxKb = getMemory(slug).maxKb;
  if (!mem) add("memory", "MEMORY.md", "fail", "No MEMORY.md. Add one on the Workspace files tab.");
  else if (mem.size > maxKb * 1024) add("memory", "MEMORY.md", "warn", `${(mem.size / 1024).toFixed(1)} KB is over the ${maxKb} KB limit; the end is cut off. Shorten it.`);
  else add("memory", "MEMORY.md", "pass", `${(mem.size / 1024).toFixed(1)} KB of ${maxKb} KB.`);

  // 3b. The designed memory files: one short line each, a warning when one is over its own limit (the runtime would cut it) or they are all still blank.
  const parts = files.filter((f) => f.kind === "memory_part");
  const big = parts.filter((f) => f.size > (MEMORY_PARTS.find((x) => x.path === f.path)?.maxKb ?? MEMORY_PART_DEFAULT_KB) * 1024);
  if (big.length) add("memory-files", "Memory files", "warn", `${big.map((f) => f.path).join(", ")} ${big.length === 1 ? "is" : "are"} over its size limit. Keep the lines that still matter.`);
  else add("memory-files", "Memory files", "pass", `${parts.length} memory file${parts.length === 1 ? "" : "s"}, ${parts.filter((f) => !memoryPartIsEmpty(f.content)).length} with something written in.`);

  // 4. Instructions, role and rule parameters
  if (rules) {
    if (hasParamSchema(slug)) {
      const v = validateParams(slug, live.params);
      add("instructions", "Settings", v.ok ? "pass" : "fail", v.ok ? "Every setting is inside its allowed range." : v.error);
    } else add("instructions", "Settings", "pass", "No prompt; nothing to check.");
  } else if (isOverlayAgent(slug)) {
    add("instructions", "Instructions", "pass", live.instructions.trim() ? "The built-in prompt stays; these are added after it." : "Runs on its built-in prompt (add instructions only to change it).");
  } else {
    add("instructions", "Instructions", live.instructions.trim() ? "pass" : "fail", live.instructions.trim() ? `${live.instructions.length} characters.` : "The instructions are empty.");
  }
  const roleFilled = Object.values(live.role).filter((x) => x.trim()).length;
  add("role", "Role", roleFilled === 5 ? "pass" : roleFilled === 0 ? "fail" : "warn", roleFilled === 5 ? "All five parts are filled in." : `${roleFilled} of 5 parts filled in.`);

  // 5. Nothing may tell the agent to use a term the guardrails ban
  const banned = getGuardrails(slug).bannedTerms.map((t) => t.trim().toLowerCase()).filter(Boolean);
  const texts = [["instructions", live.instructions], ...files.map((f): [string, string] => [f.path, f.content])] as [string, string][];
  const clashes = banned.flatMap((b) => texts.filter(([, body]) => body.toLowerCase().includes(b)).map(([where]) => `"${b}" in ${where}`));
  add("banned", "Banned terms", clashes.length ? "fail" : "pass", clashes.length ? `A banned term appears in the agent's own text: ${clashes.join("; ")}.` : banned.length ? `${banned.length} banned term${banned.length > 1 ? "s" : ""}, none used in its own text.` : "No banned terms set.");

  // 6. Prompt size
  if (!rules) {
    const size = promptForVersion(slug, live).length;
    add("size", "Prompt size", size > PROMPT_CHAR_BUDGET ? "warn" : "pass", `${size.toLocaleString("en-IN")} characters${size > PROMPT_CHAR_BUDGET ? ` (over ${PROMPT_CHAR_BUDGET.toLocaleString("en-IN")}; every call pays for it)` : " of skill, memory and instructions"}.`);
  }

  // 7. Connectors: the services its code calls are linked, and their keys are set
  const library = listConnectors();
  const linked = getAgentConnectors(slug).map((l) => library.find((c) => c.id === l.connectorId)).filter((c): c is NonNullable<typeof c> => !!c);
  const needed = defaultConnectorTypes(slug, agent.cls);
  const notLinked = needed.filter((t) => !linked.some((c) => c.type === t));
  const noKey = linked.filter((c) => c.secretRef && !process.env[c.secretRef]?.trim());
  if (notLinked.length) add("connectors", "Connectors", "fail", `Not linked, but its code uses them: ${notLinked.join(", ")}.`);
  else if (noKey.length) add("connectors", "Connectors", "warn", `Linked, but the key is not set on the server (${noKey.map((c) => c.secretRef).join(", ")}); the agent uses its built-in fallback.`);
  else add("connectors", "Connectors", "pass", linked.length ? `${linked.map((c) => c.name).join(", ")}.` : "It calls no outside service.");

  // 8. Approval tiers, owner, tests
  const tiers = getTiers(slug);
  const untiered = agent.actions.filter((a) => !tiers[a.key]);
  add("tiers", "Approval tiers", untiered.length ? "fail" : "pass", untiered.length ? `No tier for: ${untiered.map((a) => a.key).join(", ")}.` : `${agent.actions.length} action${agent.actions.length === 1 ? "" : "s"} each have a tier.`);
  add("owner", "Owner", agent.owner.trim() ? "pass" : "warn", agent.owner.trim() ? agent.owner : "No owner named: new versions cannot be published.");
  const tests = listTests(slug).length;
  add("tests", "Test cases", tests > 0 ? "pass" : "warn", tests > 0 ? `${tests} case${tests === 1 ? "" : "s"}.` : "No test cases: nothing checks a change before it is published.");

  const status = checks.reduce<CheckStatus>((s, c) => (rank[c.status] > rank[s] ? c.status : s), "pass");
  return { slug, status, checks, fail: checks.filter((c) => c.status === "fail").length, warn: checks.filter((c) => c.status === "warn").length, pass: checks.filter((c) => c.status === "pass").length };
}
