// Client Portals — the "describe the business → magic link" creation pipeline.
//
//  S1 analyze   parse the prompt (name, city, phone, owner)
//  S2 classify  category from the 11-category map (or ask the agency to pick)
//  S2b research 360° look at the business: Google (GMB) category, its website and the web →
//               what it really offers; grounds and filters the catalogue below
//  S5 catalogue AI products (Claude, else the built-in engine where it has a real
//               catalogue) with a 20 s timeout → category template on any failure
//  S3–S8        ONE atomic transaction: create the portal and provision every
//               module in the Parity Contract (writes only the validated catalogue)
//  S9 verify    the data parity gate — all 26 features must pass → "active"
//  S9b probe    live route probes right after activation; a failure → setup_incomplete
//  S10 notify   links are queued only after S9 and the probe pass
//
// Every step is recorded on a create job (`createJobs`) so the UI shows what
// really happened. `startMagicCreate` is synchronous (validates, persists the job
// and returns at once); `executeMagicJob` does the slow part, so the route can
// answer with a jobId immediately and the UI can poll `catalogue: running → done`.

import { categoryById, classifyCategory, snapshotIdForCategory, type CategoryDef } from "./categories";
import { takeAnalysis } from "./analysis-cache";
import { enrichCompanyDetails, researchBusiness, profileDetail, type BusinessProfile } from "./business-profile";
import { addGeneratedImages, prepareCatalogue, type GenerateFn, type ImageFn } from "./catalogue";
import { createPortal, type CreatePortalInput } from "./creation";
import { pushAudit } from "./audit";
import { queuePortalNotifications } from "./notifications";
import { PARITY_MANIFEST, type ParityReport } from "./parity";
import { runLiveProbe, type ProbeDeps } from "./parity-probe";
import { seedBrandProfile } from "./content-seed";
import { activePricing, getPortalsDb, mutatePortalsDb, originOf, uid } from "./store";
import type { CreateJob, CreateStage, PortalsDb } from "./types";

// ─── S1: analyze ────────────────────────────────────────────────────────────

export interface Analysis {
  businessName: string;
  city: string;
  phone: string;
  ownerName: string;
}

const PHONE_RE = /(\+?\d[\d\s-]{8,}\d)/;
const TRAILING_TYPE = /\s+(restaurant|cafe|café|bakery|boutique|shop|store|salon|spa|parlour|parlor|gym|studio|agency|clinic|academy|institute)\s*$/;

/** Pure parse of "Iconic restaurant in Mumbai, north indian & chinese, phone 98765 43210, owned by Aman". */
export function analyzePrompt(prompt: string): Analysis {
  let text = prompt.trim().replace(/\s+/g, " ");
  const phoneMatch = PHONE_RE.exec(text);
  const phone = phoneMatch ? phoneMatch[1].trim() : "";
  if (phoneMatch) text = text.replace(phoneMatch[0], " ").replace(/\b(phone|mobile|call|contact)\b\s*[:\-]?/gi, " ");
  const owner = /(?:owned by|owner|run by|by)\s+([A-Z][\p{L}'-]+(?:\s+[A-Z][\p{L}'-]+)?)/u.exec(text);
  const ownerName = owner ? owner[1] : "";

  let businessName = "";
  const called = /\bcalled\s+["“]?([^,."”]+)/i.exec(text);
  if (called) businessName = called[1].trim();
  const cityMatch = /\bin\s+([A-Z][\p{L}]+(?:\s+[A-Z][\p{L}]+)?)/u.exec(text);
  const city = cityMatch ? cityMatch[1] : "";
  if (!businessName) {
    const head = text.split(/\s+in\s+[A-Z]|,/)[0].trim();
    businessName = head.replace(TRAILING_TYPE, "").trim() || head;
  }
  const clean = (s: string) => s.replace(/\s+/g, " ").replace(/^[\s,.-]+|[\s,.-]+$/g, "");
  return { businessName: clean(businessName), city: clean(city), phone: clean(phone), ownerName: clean(ownerName) };
}

/** The Create Client Portal wizard's own form fields (used instead of parsing a free-text prompt). */
export interface WizardForm {
  snapshotId: string;
  firstName: string;
  lastName: string;
  businessName: string;
  niche: string;
  phone: string;
  website: string;
  timezone: string;
  address: string;
  city: string;
  state: string;
  country: string;
  zip: string;
  includeSampleData: boolean;
  accountType: string;
  slug?: string;
  codeDigits?: number;
  /** A reseller never draws the admin's Build Credits: the portal is created as Due. */
  dueOnly?: boolean;
}

function analysisOf(input: { prompt: string; form?: WizardForm }): Analysis {
  const f = input.form;
  return f
    ? { businessName: f.businessName.trim(), city: f.city.trim(), phone: f.phone.trim(), ownerName: f.firstName.trim() }
    : analyzePrompt(input.prompt);
}

// ─── Entitlement (B-2) ──────────────────────────────────────────────────────

/** Plan limit comes from CLIENT_PORTALS_PLAN_LIMIT (unset = unlimited). Incomplete setups don't count. */
export function portalEntitlement(db: PortalsDb, agencyId: string): { limit: number | null; used: number; allowed: boolean } {
  const raw = Number(process.env.CLIENT_PORTALS_PLAN_LIMIT);
  const limit = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : null;
  const used = db.portals.filter((p) => p.agencyId === agencyId && p.status !== "deleted" && p.status !== "setup_incomplete").length;
  return { limit, used, allowed: limit === null || used < limit };
}

// ─── Jobs ───────────────────────────────────────────────────────────────────

function buildStages(cat: CategoryDef | null): CreateStage[] {
  const ids = (stage: string) => PARITY_MANIFEST.filter((f) => f.stage === stage).map((f) => f.id as string);
  const mk = (id: string, label: string, featureIds: string[] = []): CreateStage => ({ id, label, status: "pending", featureIds, at: null });
  const steps = cat?.steps ?? ["Building your page", "Adding your content", "Applying theme & branding", "Setting up ordering"];
  return [
    mk("analyze", "Analyzing your business"),
    mk("classify", "Understanding your business"),
    mk("research", "Researching your business online"),
    mk("core", "Creating your portal", ids("core")),
    mk("storefront", steps[0], ids("storefront")),
    mk("catalogue", steps[1], ids("catalogue")),
    mk("theme", steps[2], ids("theme")),
    mk("ordering", steps[3], ids("ordering")),
    mk("channels", "Connecting your tools", ids("channels")),
    mk("verify", "Finalizing & publishing", ids("verify")),
  ];
}

export function findJob(db: PortalsDb, id: string): CreateJob | null {
  return db.createJobs.find((j) => j.id === id) ?? null;
}

const stage = (job: CreateJob, id: string): CreateStage => job.stages.find((s) => s.id === id)!;

/** Fold a parity report into the job's stages: a stage is done only if every one of its features passed. */
export function applyParityToJob(job: CreateJob, parity: ParityReport, now: number): void {
  const bad = new Set(parity.failures.map((f) => f.id as string));
  for (const s of job.stages) {
    if (s.id === "analyze" || s.id === "classify" || s.id === "research") continue;
    const failed = s.featureIds.some((f) => bad.has(f));
    s.status = failed ? "failed" : "done";
    s.at = now;
  }
  job.parity = { total: parity.total, passed: parity.passed, failures: parity.failures };
}

function saveJob(db: PortalsDb, job: CreateJob): void {
  const i = db.createJobs.findIndex((j) => j.id === job.id);
  if (i >= 0) db.createJobs[i] = job;
  else db.createJobs.push(job);
}

/** Test mode only (E2E_TEST_MODE=1): hold a real stage open so Playwright can observe it. */
const testDelay = (): Promise<void> => {
  const ms = process.env.E2E_TEST_MODE === "1" ? Number(process.env.E2E_STAGE_DELAY_MS) || 0 : 0;
  return ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();
};

// ─── Public API ─────────────────────────────────────────────────────────────

export interface MagicInput {
  prompt: string;
  category?: string;
  idempotencyKey: string;
  agencyId: string;
  actorId: string;
  /** Client contact — required by portal validation; the modal asks when missing. */
  email?: string;
  firstName?: string;
  /** Wizard launch: explicit form fields (the prompt is then only a description for the catalogue). */
  form?: WizardForm;
  ip?: string;
  now?: number;
}

export interface MagicDeps extends ProbeDeps {
  /** Catalogue generator (tests inject one). Default: Claude, else the built-in engine. */
  generate?: GenerateFn;
  /** Product picture generator (tests inject one). Default: Kie AI, ElevenLabs, Gemini, then OpenAI; none when no key is set. */
  image?: ImageFn;
  /** Time allowed for all product pictures together, in ms (default 45 000). */
  imageBudgetMs?: number;
  /** Catalogue timeout in ms (default 20 000). */
  catalogueTimeoutMs?: number;
  /** Server origin for the live probe; omit to skip probing (no HTTP server available). */
  origin?: string;
  /** 360° research override (tests). Default: GMB + website + web. */
  research?: (i: { businessName: string; city: string; prompt: string; cat: CategoryDef }) => Promise<BusinessProfile>;
}

export type MagicFailure = { ok: false; code: "needs_category" | "plan_limit" | "invalid" | "create_failed"; error: string; job: CreateJob | null; missing?: string[] };
export type MagicResult = { ok: true; job: CreateJob; portalId: string } | MagicFailure;
export type StartResult = { ok: true; job: CreateJob; replay: boolean } | MagicFailure;

/** A running job older than this is considered dead (e.g. the server restarted mid-build). */
const STALE_JOB_MS = 5 * 60_000;

/**
 * Synchronous front half: validates, classifies, checks the plan limit and
 * persists the job (running). Nothing slow, nothing charged. The same
 * idempotency key returns the first job — no second AI call, no second charge.
 */
export function startMagicCreate(input: MagicInput): StartResult {
  const now = input.now ?? Date.now();

  const prior = getPortalsDb().createJobs.find((j) => j.agencyId === input.agencyId && j.idempotencyKey === input.idempotencyKey && j.status !== "failed" && j.status !== "needs_category");
  if (prior) {
    const dead = prior.status === "running" && !prior.portalId && now - prior.createdAt > STALE_JOB_MS;
    if (!dead) return { ok: true, job: prior, replay: true };
    mutatePortalsDb((db) => {
      const j = findJob(db, prior.id);
      if (j) {
        j.status = "failed";
        j.error = "The build was interrupted. Please try again.";
      }
    });
  }

  const analysis = analysisOf(input);
  if (!analysis.businessName) {
    return { ok: false, code: "invalid", error: "Describe the business — at least its name, e.g. “Iconic restaurant in Mumbai”.", job: null };
  }
  const cat = categoryById(input.category) ?? categoryById(classifyCategory(input.prompt));

  const job: CreateJob = {
    id: uid("job"),
    agencyId: input.agencyId,
    idempotencyKey: input.idempotencyKey,
    prompt: input.prompt.slice(0, 500),
    category: cat?.id ?? null,
    status: "running",
    stages: buildStages(cat),
    portalId: null,
    parity: null,
    error: null,
    dueCredits: 0,
    createdAt: now,
    finishedAt: null,
  };
  stage(job, "analyze").status = "done";
  stage(job, "analyze").at = now;

  // S2 — can't tell the category → stop BEFORE any work or charge (the agency picks one).
  if (!cat) {
    job.status = "needs_category";
    mutatePortalsDb((db) => saveJob(db, job));
    return { ok: false, code: "needs_category", error: "We couldn't tell the category — please pick one.", job };
  }
  stage(job, "classify").status = "done";
  stage(job, "classify").at = now;

  if (!input.email?.trim()) {
    return { ok: false, code: "invalid", error: "Add the client's email so we can send the portal links.", job: null, missing: ["email"] };
  }

  // Entitlement before any work.
  const ent = portalEntitlement(getPortalsDb(), input.agencyId);
  if (!ent.allowed) {
    job.status = "failed";
    job.error = `Your plan allows ${ent.limit} portal${ent.limit === 1 ? "" : "s"} (${ent.used}/${ent.limit} used). Upgrade to add more clients.`;
    mutatePortalsDb((db) => saveJob(db, job));
    return { ok: false, code: "plan_limit", error: job.error, job };
  }

  mutatePortalsDb((db) => saveJob(db, job));
  return { ok: true, job, replay: false };
}

/** Back half: AI catalogue → atomic create + provisioning → data parity → live probe → notify. */
/**
 * Runs the build job. Anything that throws on the way (research, catalogue, pictures, the save) is written onto the job as its error and its unfinished
 * stages are marked failed, so the person creating the portal sees the real reason and not a job that never finishes.
 */
export async function executeMagicJob(jobId: string, input: MagicInput, deps: MagicDeps = {}): Promise<MagicResult> {
  try {
    return await runMagicJob(jobId, input, deps);
  } catch (e) {
    const message = e instanceof Error && e.message ? e.message.slice(0, 300) : "The build stopped unexpectedly.";
    console.error("[client-portals] build job failed:", jobId, e);
    try {
      mutatePortalsDb((db) => {
        const j = findJob(db, jobId);
        if (j && j.status === "running") {
          j.status = "failed";
          j.error = message;
          j.finishedAt = Date.now();
          for (const st of j.stages) if (st.status === "pending" || st.status === "running") st.status = "failed";
        }
      });
    } catch { /* the store is the problem: the console line above is all there is */ }
    return { ok: false, code: "create_failed", error: message, job: findJob(getPortalsDb(), jobId) };
  }
}

async function runMagicJob(jobId: string, input: MagicInput, deps: MagicDeps = {}): Promise<MagicResult> {
  const now = input.now ?? Date.now();
  const job0 = findJob(getPortalsDb(), jobId);
  if (!job0) return { ok: false, code: "create_failed", error: "Job not found.", job: null };
  const cat = categoryById(job0.category);
  if (!cat) return { ok: false, code: "needs_category", error: "No category on this job.", job: job0 };
  const analysis = analysisOf(input);

  const patchJob = (fn: (j: CreateJob) => void) =>
    mutatePortalsDb((db) => {
      const j = findJob(db, jobId);
      if (j) fn(j);
    });

  // S2b — 360° research: what does this business REALLY offer? (Google category + website + web)
  patchJob((j) => {
    const s = stage(j, "research");
    s.status = "running";
    s.detail = "Checking your Google listing, website and the web…";
    s.at = now;
  });
  const researchInput = { businessName: analysis.businessName, city: analysis.city, prompt: input.prompt, cat };
  // The wizard already ran (and showed) this analysis — reuse it instead of researching twice.
  const profile = deps.research
    ? await deps.research(researchInput)
    : (takeAnalysis(input.idempotencyKey) ?? (await researchBusiness(researchInput)));
  patchJob((j) => {
    const s = stage(j, "research");
    s.status = "done";
    s.detail =
      profileDetail(profile) +
      (profile.gmbCategoryId && profile.gmbCategoryId !== cat.id ? ` · note: Google lists this as ${profile.gmbCategory}` : "");
    s.at = Date.now();
  });

  // S5 — the AI catalogue runs BEFORE the transaction; the UI sees `catalogue: running` first.
  patchJob((j) => {
    const s = stage(j, "catalogue");
    s.status = "running";
    s.detail = "Generating your catalogue…";
    s.at = now;
  });
  await testDelay();
  const outcome =
    input.form && !input.form.includeSampleData
      ? { prepared: null, detail: "Skipped — no sample data requested" }
      : await prepareCatalogue(
          { prompt: input.prompt, businessName: analysis.businessName, cat, profile, location: [input.form?.city || analysis.city, input.form?.state, input.form?.country].filter(Boolean).join(", ") },
          { generate: deps.generate, timeoutMs: deps.catalogueTimeoutMs },
        );
  // Pictures: every product without a matching photo gets a generated one (Kie AI first, then ElevenLabs, Gemini, OpenAI) inside a time limit. Skipped in tests unless one is injected.
  let imageNote = "";
  if (outcome.prepared && (deps.image || process.env.NODE_ENV !== "test")) {
    patchJob((j) => { stage(j, "catalogue").detail = "Creating product pictures…"; });
    try {
      const made = await addGeneratedImages(outcome.prepared, { businessName: analysis.businessName, niche: cat.label }, { image: deps.image, budgetMs: deps.imageBudgetMs });
      if (made.wanted) imageNote = ` · ${made.generated} of ${made.wanted} pictures generated`;
    } catch { /* pictures are optional polish */ }
  }
  patchJob((j) => {
    const s = stage(j, "catalogue");
    s.status = "done";
    s.detail = outcome.detail + imageNote;
    s.at = Date.now();
  });

  const create: CreatePortalInput = {
    snapshotId: snapshotIdForCategory(cat.id),
    category: cat.id,
    firstName: (input.firstName || analysis.ownerName || "Owner").split(/\s+/)[0],
    lastName: (input.firstName || analysis.ownerName || "").split(/\s+/).slice(1).join(" "),
    email: input.email!.trim(),
    businessName: analysis.businessName,
    niche: cat.label,
    ...enrichCompanyDetails({ phone: analysis.phone, website: "", address: "", city: analysis.city, state: "", zip: "" }, profile),
    timezone: "Asia/Kolkata",
    country: "India",
    includeSampleData: true,
    accountType: "business",
    idempotencyKey: `magic:${input.idempotencyKey}`,
    agencyId: input.agencyId,
    actorId: input.actorId,
    ip: input.ip,
    now,
    preparedCatalogue: outcome.prepared,
    deferNotifications: true,
  };

  if (input.form) {
    const f = input.form;
    Object.assign(create, {
      snapshotId: f.snapshotId || create.snapshotId,
      firstName: f.firstName.trim() || create.firstName,
      lastName: f.lastName.trim(),
      niche: f.niche || create.niche,
      phone: f.phone.trim(),
      website: f.website.trim(),
      timezone: f.timezone || create.timezone,
      address: f.address,
      city: f.city,
      state: f.state,
      country: f.country || create.country,
      zip: f.zip,
      includeSampleData: f.includeSampleData,
      accountType: f.accountType || create.accountType,
      slug: f.slug,
      codeDigits: f.codeDigits,
      dueOnly: f.dueOnly,
    });
    // Fill any company field left empty from the analysis (never overwrites what was typed).
    Object.assign(create, enrichCompanyDetails(create, profile));
  }

  // S3–S9 in ONE synchronous transaction. Anything that throws rolls it all back.
  let portalId = "";
  try {
    const committed = mutatePortalsDb((db): MagicResult => {
      const j = findJob(db, jobId)!;
      const r = createPortal(db, create);
      if (!r.ok) {
        j.status = "failed";
        j.error = r.errors.join(" ");
        return { ok: false, code: "create_failed", error: j.error, job: j };
      }
      // Content Studio brand profile (own store; part of the same all-or-nothing step).
      seedBrandProfile(r.portal, now);
      const detail = stage(j, "catalogue").detail;
      applyParityToJob(j, r.parity, now);
      stage(j, "catalogue").detail = detail;
      j.portalId = r.portal.id;
      j.dueCredits = activePricing(db, now).credits;
      const probing = r.parity.ready && Boolean(deps.origin);
      if (probing) {
        // The data gate passed; the live route probes are still to run — say so, honestly.
        stage(j, "verify").status = "running";
        stage(j, "verify").detail = "Running live checks on every page…";
      }
      j.status = r.parity.ready ? (probing ? "running" : "done") : "setup_incomplete";
      j.finishedAt = probing ? null : now;
      return { ok: true, job: j, portalId: r.portal.id };
    });
    if (!committed.ok) return committed;
    portalId = committed.portalId;
  } catch (e) {
    // The transaction never committed: nothing was charged or created. Keep the reason.
    patchJob((j) => {
      j.status = "failed";
      j.error = e instanceof Error ? e.message : "Creation failed.";
      for (const s of j.stages) if (s.status === "pending" || s.status === "running") s.status = "failed";
    });
    return { ok: false, code: "create_failed", error: e instanceof Error ? e.message : "Creation failed.", job: findJob(getPortalsDb(), jobId) };
  }

  // S9b — live probe right after activation (when a server origin is available).
  const afterCommit = findJob(getPortalsDb(), jobId)!;
  let live: Awaited<ReturnType<typeof runLiveProbe>> | null = null;
  if (afterCommit.status === "running" && deps.origin) {
    await testDelay();
    live = await runLiveProbe(deps.origin, portalId, deps);
  }

  const final = mutatePortalsDb((db) => {
    const j = findJob(db, jobId)!;
    const portal = db.portals.find((p) => p.id === portalId)!;
    if (live) {
      j.probe = live.results;
      j.status = "done";
      j.finishedAt = Date.now();
      stage(j, "verify").status = "done";
      const unverified = live.results.filter((r) => r.unverified).length;
      stage(j, "verify").detail = `${live.results.length - unverified} live checks passed${unverified ? ` · ${unverified} could not be checked in time (the server was busy)` : ""}`;
      if (live.failures.length > 0) {
        portal.status = "setup_incomplete";
        j.status = "setup_incomplete";
        j.parity = { total: j.parity?.total ?? 26, passed: (j.parity?.total ?? 26) - live.failures.length, failures: [...(j.parity?.failures ?? []), ...live.failures] };
        const bad = new Set(live.failures.map((f) => f.id));
        for (const s of j.stages) if (s.featureIds.some((f) => bad.has(f))) s.status = "failed";
        stage(j, "verify").detail = `${live.failures.length} live check(s) failed`;
        pushAudit(db, { portalId, agencyId: portal.agencyId, actorType: "system", actorId: "parity", action: "portal.setup_incomplete", details: { live: live.failures }, now: Date.now() });
      }
    }
    // S10 — links go out only when everything (data + live) passed.
    if (j.status === "done" && !db.notifications.some((n) => n.portalId === portalId && n.template === "portal_ready_links")) {
      queuePortalNotifications(db, portal, Date.now(), originOf());
    }
    return j;
  });

  return { ok: true, job: final, portalId };
}

/** Start + execute and wait for the result (API clients that pass ?wait=1, and tests). */
export async function runMagicCreate(input: MagicInput, deps: MagicDeps = {}): Promise<MagicResult> {
  const started = startMagicCreate(input);
  if (!started.ok) return started;
  if (started.replay) {
    return started.job.portalId ? { ok: true, job: started.job, portalId: started.job.portalId } : { ok: true, job: started.job, portalId: "" };
  }
  return executeMagicJob(started.job.id, input, deps);
}
