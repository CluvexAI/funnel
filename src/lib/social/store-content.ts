// Social Media app, phase 2+: the workspace store for approvals, templates, recurring posts, bulk upload, audience profiles, the first-run wizard and invite links.
// Same rules as store.ts: everything runs inside the signed-in account's workspace, except the public invite functions, which find the workspace that owns the link.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { findWorkspace, runInWorkspace } from "@/lib/workspace-context";
import { newId } from "@/lib/webinars/shared";
import {
  LIMITS2, checkImport, cleanIcp, cleanRecurring, cleanTemplate, expandRecurrence,
  type AudienceProfile, type ImportRow, type InviteLink, type PostTemplate, type RecurringRule,
} from "./content";
import { isPlatform, type SocialAccount, type SocialPost } from "./shared";
import { connectSandbox, mutateDb, readDb, type Db, type Result } from "./store";

const DAY = 86_400_000;
const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const fail = (error: string, status: 400 | 404 | 409 = 400): { ok: false; error: string; status: 400 | 404 | 409 } => ({ ok: false, error, status });
const brandExists = (db: Db, id: string) => db.brands.some((b) => b.id === id);
const ownAccounts = (db: Db, brandId: string) => db.accounts.filter((a) => a.brandId === brandId);

// ─── Approval ───────────────────────────────────────────────────────────────

/** Approving a post that waits for review puts it in the queue (when it has accounts and a date) or back to a draft to finish. */
export function approvePost(brandId: string, id: string, now = Date.now()): Result<SocialPost> {
  return mutateDb((db) => {
    const p = db.posts.find((x) => x.id === id && x.brandId === brandId);
    if (!p) return fail("Post not found.", 404);
    if (p.status !== "pending_approval") return fail("This post is not waiting for approval.", 409);
    p.status = p.accountIds.length && p.scheduledAt !== null ? "scheduled" : "draft";
    p.error = ""; p.updatedAt = now;
    return { ok: true as const, value: copy(p) };
  });
}

/** Rejecting sends it back to a draft with the reviewer's note, so the author sees what to change. */
export function rejectPost(brandId: string, id: string, note: unknown, now = Date.now()): Result<SocialPost> {
  return mutateDb((db) => {
    const p = db.posts.find((x) => x.id === id && x.brandId === brandId);
    if (!p) return fail("Post not found.", 404);
    if (p.status !== "pending_approval") return fail("This post is not waiting for approval.", 409);
    const n = typeof note === "string" ? note.trim().slice(0, 300) : "";
    p.status = "draft"; p.error = n ? `Changes requested: ${n}` : "Changes requested."; p.updatedAt = now;
    return { ok: true as const, value: copy(p) };
  });
}

// ─── Templates ──────────────────────────────────────────────────────────────

export const listTemplates = (brandId: string): PostTemplate[] => copy(readDb().templates.filter((t) => t.brandId === brandId)).sort((a, b) => b.createdAt - a.createdAt);

export function createTemplate(brandId: string, input: unknown, now = Date.now()): Result<PostTemplate> {
  const c = cleanTemplate(input);
  if (!c.ok) return fail(c.error);
  return mutateDb((db) => {
    if (!brandExists(db, brandId)) return fail("Brand not found.", 404);
    if (db.templates.length >= LIMITS2.templates) return fail(`You can save up to ${LIMITS2.templates} templates.`, 409);
    const t: PostTemplate = { id: newId("st"), brandId, createdAt: now, ...c.value };
    db.templates.push(t);
    return { ok: true as const, value: copy(t) };
  });
}

export function deleteTemplate(brandId: string, id: string): Result<true> {
  return mutateDb((db) => {
    if (!db.templates.some((t) => t.id === id && t.brandId === brandId)) return fail("Template not found.", 404);
    db.templates = db.templates.filter((t) => t.id !== id);
    return { ok: true as const, value: true as const };
  });
}

// ─── Recurring posts ────────────────────────────────────────────────────────

export const listRecurring = (brandId: string): RecurringRule[] => copy(readDb().recurring.filter((r) => r.brandId === brandId)).sort((a, b) => b.createdAt - a.createdAt);

export function createRecurring(brandId: string, input: unknown, now = Date.now()): Result<RecurringRule> {
  return mutateDb((db) => {
    if (!brandExists(db, brandId)) return fail("Brand not found.", 404);
    if (db.recurring.length >= LIMITS2.recurring) return fail(`You can have up to ${LIMITS2.recurring} recurring rules.`, 409);
    const c = cleanRecurring(input, ownAccounts(db, brandId));
    if (!c.ok) return fail(c.error);
    const rule: RecurringRule = { id: newId("sr"), brandId, ...c.value, status: "active", postsCount: 0, madeUntil: now, createdAt: now };
    db.recurring.push(rule);
    makeDue(db, rule, now);
    return { ok: true as const, value: copy(rule) };
  });
}

export function setRecurringStatus(brandId: string, id: string, status: "active" | "paused", now = Date.now()): Result<RecurringRule> {
  return mutateDb((db) => {
    const r = db.recurring.find((x) => x.id === id && x.brandId === brandId);
    if (!r) return fail("Rule not found.", 404);
    r.status = status;
    if (status === "active") { r.madeUntil = Math.max(r.madeUntil, now); makeDue(db, r, now); } // resuming never floods the past
    return { ok: true as const, value: copy(r) };
  });
}

/** Deletes the rule. Posts it already made stay (they are ordinary scheduled posts), unless `withPosts` also cancels the ones still waiting. */
export function deleteRecurring(brandId: string, id: string, withPosts: boolean): Result<true> {
  return mutateDb((db) => {
    if (!db.recurring.some((x) => x.id === id && x.brandId === brandId)) return fail("Rule not found.", 404);
    db.recurring = db.recurring.filter((x) => x.id !== id);
    if (withPosts) db.posts = db.posts.filter((p) => !(p.batchId === id && p.status === "scheduled"));
    return { ok: true as const, value: true as const };
  });
}

/** Makes the posts of a rule from where it left off up to two weeks ahead. A rule whose accounts are all gone is paused. */
function makeDue(db: Db, r: RecurringRule, now: number): number {
  if (r.status !== "active") return 0;
  const live = new Set(ownAccounts(db, r.brandId).map((a) => a.id));
  const ids = r.accountIds.filter((x) => live.has(x));
  if (!ids.length) { r.status = "paused"; return 0; }
  const horizon = now + LIMITS2.horizonDays * DAY;
  const times = expandRecurrence(r, r.madeUntil + 1, horizon).filter((t) => t > now);
  for (const t of times) {
    db.posts.push({ id: newId("sp"), brandId: r.brandId, caption: r.caption, link: r.link, mediaUrls: [...r.mediaUrls], type: r.type, status: "scheduled", accountIds: ids, scheduledAt: t, publishedAt: null, source: "recurring", batchId: r.id, error: "", createdAt: now, updatedAt: now });
  }
  r.madeUntil = horizon;
  r.postsCount += times.length;
  return times.length;
}

/** The cron pass: every active rule of this workspace is topped up to two weeks ahead. */
export function runRecurring(now = Date.now()): { made: number } {
  return mutateDb((db) => ({ made: db.recurring.reduce((n, r) => n + makeDue(db, r, now), 0) }));
}

// ─── Bulk upload ────────────────────────────────────────────────────────────

/** Checks a file without saving anything: every row with its problem, if any. */
export function previewImport(brandId: string, csv: string, accountIds: string[], now = Date.now()): Result<{ rows: ImportRow[]; valid: number; errors: number }> {
  const db = readDb();
  if (!brandExists(db, brandId)) return fail("Brand not found.", 404);
  const accounts = ownAccounts(db, brandId);
  if (!accountIds.length) return fail("Choose at least one account.");
  if (accountIds.some((id) => !accounts.some((a) => a.id === id))) return fail("One of the selected accounts is not part of this brand.");
  const r = checkImport(csv, accounts, accountIds, now);
  if (r.error) return fail(r.error);
  const valid = r.rows.filter((x) => x.ok).length;
  return { ok: true, value: { rows: r.rows, valid, errors: r.rows.length - valid } };
}

/** Schedules every valid row as one batch (rows with errors are skipped and reported). The batch can be undone. */
export function commitImport(brandId: string, csv: string, accountIds: string[], now = Date.now()): Result<{ batchId: string; created: number; skipped: number }> {
  const prev = previewImport(brandId, csv, accountIds, now);
  if (!prev.ok) return prev;
  if (prev.value.valid === 0) return fail("No row can be imported. Fix the errors and try again.");
  return mutateDb((db) => {
    const batchId = newId("ib");
    let created = 0;
    for (const row of prev.value.rows) {
      if (!row.ok || !row.value) continue;
      db.posts.push({ id: newId("sp"), brandId, caption: row.value.caption, link: row.value.link, mediaUrls: row.value.mediaUrls, type: "native", status: "scheduled", accountIds: [...accountIds], scheduledAt: row.value.scheduledAt, publishedAt: null, source: "csv", batchId, error: "", createdAt: now, updatedAt: now });
      created++;
    }
    return { ok: true as const, value: { batchId, created, skipped: prev.value.errors } };
  });
}

/** Removes the posts of an import that have not gone out yet. */
export function undoImport(brandId: string, batchId: string): Result<{ removed: number }> {
  return mutateDb((db) => {
    const mine = db.posts.filter((p) => p.brandId === brandId && p.batchId === batchId && p.source === "csv");
    if (!mine.length) return fail("Import not found.", 404);
    const removable = mine.filter((p) => p.status === "scheduled");
    db.posts = db.posts.filter((p) => !removable.includes(p));
    return { ok: true as const, value: { removed: removable.length } };
  });
}

// ─── Audience profiles and the first-run wizard ─────────────────────────────

export const listIcps = (brandId: string): AudienceProfile[] => copy(readDb().icps.filter((i) => i.brandId === brandId));

export function addIcps(brandId: string, inputs: unknown[], source: "ai" | "manual"): Result<AudienceProfile[]> {
  return mutateDb((db) => {
    if (!brandExists(db, brandId)) return fail("Brand not found.", 404);
    const made: AudienceProfile[] = [];
    for (const input of inputs) {
      const c = cleanIcp(input, source);
      if (!c.ok) return fail(c.error);
      if (db.icps.length + made.length >= LIMITS2.icps) return fail(`You can have up to ${LIMITS2.icps} audience profiles.`, 409);
      made.push({ id: newId("ic"), brandId, ...c.value });
    }
    db.icps.push(...made);
    return { ok: true as const, value: copy(made) };
  });
}

export function deleteIcp(brandId: string, id: string): Result<true> {
  return mutateDb((db) => {
    if (!db.icps.some((i) => i.id === id && i.brandId === brandId)) return fail("Profile not found.", 404);
    db.icps = db.icps.filter((i) => i.id !== id);
    return { ok: true as const, value: true as const };
  });
}

/** Finishing or skipping the wizard: it is not shown again (it can be opened from Settings). */
export function finishSetup(brandId: string, details?: { industry?: unknown; location?: unknown; website?: unknown }): Result<true> {
  return mutateDb((db) => {
    const b = db.brands.find((x) => x.id === brandId);
    if (!b) return fail("Brand not found.", 404);
    if (details) {
      if (typeof details.industry === "string") b.industry = details.industry.trim().slice(0, 200);
      if (typeof details.location === "string") b.location = details.location.trim().slice(0, 200);
    }
    b.setupDone = true;
    return { ok: true as const, value: true as const };
  });
}

// ─── Invite links: a client connects their own accounts without a Cluvex login ──────────────────────

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** The links of a brand, never with the secret part: that was shown once, when the link was made. */
export const listInvites = (brandId: string, now = Date.now()) =>
  copy(readDb().invites.filter((i) => i.brandId === brandId)).map((i) => ({ id: i.id, createdAt: i.createdAt, expiresAt: i.expiresAt, usedAt: i.usedAt, revokedAt: i.revokedAt, active: !i.usedAt && !i.revokedAt && i.expiresAt > now }));

/** Makes a single-use link valid for 7 days. The token is returned here, once, and only its hash is stored. */
export function createInvite(brandId: string, now = Date.now()): Result<{ id: string; token: string; expiresAt: number }> {
  return mutateDb((db) => {
    if (!brandExists(db, brandId)) return fail("Brand not found.", 404);
    if (db.invites.length >= LIMITS2.invites) return fail(`You can have up to ${LIMITS2.invites} invite links. Revoke some you no longer need.`, 409);
    const token = randomBytes(32).toString("base64url");
    const inv: InviteLink = { id: newId("iv"), brandId, tokenHash: hashToken(token), expiresAt: now + LIMITS2.inviteDays * DAY, usedAt: null, revokedAt: null, createdAt: now };
    db.invites.push(inv);
    return { ok: true as const, value: { id: inv.id, token, expiresAt: inv.expiresAt } };
  });
}

export function revokeInvite(brandId: string, id: string, now = Date.now()): Result<true> {
  return mutateDb((db) => {
    const i = db.invites.find((x) => x.id === id && x.brandId === brandId);
    if (!i) return fail("Link not found.", 404);
    i.revokedAt ??= now;
    return { ok: true as const, value: true as const };
  });
}

/** Is there an unused, unrevoked, unexpired invite with this id in the current workspace? */
export const inviteIsActive = (id: string, now = Date.now()): boolean => readDb().invites.some((i) => i.id === id && !i.usedAt && !i.revokedAt && i.expiresAt > now);

/** What a valid secret link points at: its workspace, brand and invite id. */
export function resolveInvite(token: string, now = Date.now()): { ok: true; ws: string | null; brandId: string; brandName: string; inviteId: string } | { ok: false; error: string } {
  if (typeof token !== "string" || token.length < 20 || token.length > 100) return { ok: false, error: INVALID };
  const h = hashToken(token);
  const ws = findWorkspace(() => readDb().invites.some((i) => sameHash(i.tokenHash, h)));
  if (ws === undefined) return { ok: false, error: INVALID };
  return runInWorkspace(ws, () => {
    const db = readDb();
    const inv = db.invites.find((i) => sameHash(i.tokenHash, h));
    const brand = inv ? db.brands.find((b) => b.id === inv.brandId) : undefined;
    if (!inv || !brand || inv.usedAt || inv.revokedAt || inv.expiresAt <= now) return { ok: false as const, error: INVALID };
    return { ok: true as const, ws, brandId: brand.id, brandName: brand.name, inviteId: inv.id };
  });
}

/** After a client really connected an account through the link: the link is used up. */
export function markInviteUsed(inviteId: string, now = Date.now()): void {
  mutateDb((db) => { const i = db.invites.find((x) => x.id === inviteId); if (i && !i.usedAt) i.usedAt = now; });
}

/** Does this workspace own the link? (The public route uses it to find the workspace.) */
const INVALID = "This link is not valid. Ask for a new one.";
export const hasInvite = (token: string): boolean => { const h = hashToken(token); return readDb().invites.some((i) => sameHash(i.tokenHash, h)); };

/** What the public page may show about a link: nothing at all unless it is valid. The same answer for a wrong, used, revoked or expired link. */
export function lookupInvite(token: string, now = Date.now()): { ok: true; brandName: string } | { ok: false; error: string } {
  if (typeof token !== "string" || token.length < 20 || token.length > 100) return { ok: false, error: INVALID };
  const h = hashToken(token);
  const ws = findWorkspace(() => readDb().invites.some((i) => sameHash(i.tokenHash, h)));
  if (ws === undefined) return { ok: false, error: INVALID };
  return runInWorkspace(ws, () => {
    const db = readDb();
    const inv = db.invites.find((i) => sameHash(i.tokenHash, h));
    if (!inv || inv.usedAt || inv.revokedAt || inv.expiresAt <= now) return { ok: false as const, error: INVALID };
    const brand = db.brands.find((b) => b.id === inv.brandId);
    return brand ? { ok: true as const, brandName: brand.name } : { ok: false as const, error: INVALID };
  });
}

/** The client connects an account through the link; the link is used up. The account lands on the reseller's brand, and the client sees nothing else. */
export function redeemInvite(token: string, platform: unknown, name: unknown, now = Date.now()): { ok: true; account: SocialAccount } | { ok: false; error: string } {
  if (!isPlatform(platform)) return { ok: false, error: "Choose a platform." };
  const found = lookupInvite(token, now);
  if (!found.ok) return found;
  const h = hashToken(token);
  const ws = findWorkspace(() => readDb().invites.some((i) => sameHash(i.tokenHash, h)));
  if (ws === undefined) return { ok: false, error: INVALID };
  return runInWorkspace(ws, () => {
    const inv = readDb().invites.find((i) => sameHash(i.tokenHash, h));
    if (!inv || inv.usedAt || inv.revokedAt || inv.expiresAt <= now) return { ok: false as const, error: INVALID };
    const r = connectSandbox(inv.brandId, platform, name, now);
    if (!r.ok) return { ok: false as const, error: r.error };
    mutateDb((db) => { const i = db.invites.find((x) => x.id === inv.id); if (i) i.usedAt = now; });
    return { ok: true as const, account: r.value };
  });
}
