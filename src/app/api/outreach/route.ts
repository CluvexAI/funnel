// Outreach: prospects, sender mailboxes, campaigns, LinkedIn to-dos and the do-not-contact list, for the signed-in owner's workspace.
//   GET  ?list=<id|trash>&q=&page=   everything the page shows
//   POST {action, ...}               one change; see the switch below. Sender passwords go in and never come out.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { originOf } from "@/lib/outreach/tokens";
import { report, reportExport, addSuppressions, suppressionList, clearManualSuppressions, saveSchedule, deleteSchedule, connectCampaignSpec, liPairStart, liPairStatus, createFolder, deleteFolder, deleteLiAccount, duplicateCampaign, moveCampaign, saveLiAccount, addSuppression, checkSender, createList, deleteCampaign, deleteList, deleteSender, findEmails, finishTask, importProspects, launchCampaign, markReplied, removeSuppression, renameList, runOutreachTick, saveCampaign, saveSender, setCampaignStatus, setIdentity, snapshot, updateProspects, verifyProspects , prospectEmails, applyProspectVerdicts } from "@/lib/outreach/service";
import { addDealNote, deleteCrmTask, deleteMember, importDeals, saveCrmTask, saveMember, seedOwner, aiEmail, aiOpeners, aiSearch, serpSearch, copyToList, deleteSearch, runSearch, saveSearch, setDetails, deleteDeal, messageReport, newCaptureToken, revokeCaptureToken, saveCaptureSettings, saveDeal, saveOpeners, senderDomainReport, sendTest, setWarmup, type Metered } from "@/lib/outreach/extras";
import * as linkedin from "@/lib/outreach/linkedin";
import { bulkVerify, importVerified, domainViews } from "@/lib/outreach/service";
import { load } from "@/lib/outreach/store";
import { googleFind, runGoal } from "@/lib/outreach/google-find";
import { deepStart, deepStatus, deepStop } from "@/lib/outreach/google-deep";
import * as hub from "@/lib/outreach/li-hub";
import * as icp from "@/lib/outreach/icp";
import * as page from "@/lib/outreach/prospect-page";
import { addDomain, createMailboxes, removeDomain, verifyDomain } from "@/lib/outreach/domains";
import { metered } from "@/lib/credits/meter";
import { currentWorkspace } from "@/lib/workspace-context";
import { guard } from "@/lib/auth/session";
import { ownerRoute } from "@/lib/workspace-guard";

const userName = (request: NextRequest): string => { const g = guard(request, ["admin", "reseller"]); return g.ok ? g.user?.name ?? "" : ""; };
const recent: number[] = [];
const throttled = (max: number): boolean => {
  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= max) return true;
  recent.push(now);
  return false;
};
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 2000) : []);
type R = ({ ok: true } & object) | { ok: false; error: string; status: number };
const wrap = (r: R) => (r.ok ? done({ ...r }) : failure({ error: r.error, code: "invalid", status: r.status }));

/** Model-written drafts cost credits (refunded when the model's text wasn't used); everything else here is free. */
const meter: Metered = async (fn) => {
  try {
    const out = await metered(currentWorkspace(), "outreach-ai", fn);
    return out.ok ? { ok: true, value: out.value } : { ok: false, status: out.status, error: out.error };
  } catch (e) { return { ok: false, status: 500, error: e instanceof Error ? e.message : "Failed." }; }
};

/** Bulk verification is charged per 100 addresses checked (1 credit); metered() refunds if the check throws. */
const verifyMeter = async (units: number, fn: () => Promise<import("@/lib/outreach/service").Checked[]>) => {
  try {
    const out = await metered(currentWorkspace(), "outreach-verify", fn, { units });
    return out.ok ? ({ ok: true, value: out.value } as const) : ({ ok: false, status: out.status, error: out.error } as const);
  } catch (e) { return { ok: false, status: 500, error: e instanceof Error ? e.message : "Failed." } as const; }
};

/** Reveals charge credits only when something is found; metered() refunds if the callback throws. */
const revealMeter: linkedin.RevealMeter = async (tool, fn) => {
  try {
    const out = await metered(currentWorkspace(), tool, fn);
    return out.ok ? { ok: true } : { ok: false, status: out.status, error: out.error };
  } catch (e) { return { ok: false, status: 500, error: e instanceof Error ? e.message : "Failed." }; }
};

export const GET = ownerRoute(async (request: NextRequest) => {
  await connection();
  const who = guard(request, ["admin", "reseller"]);
  if (who.ok && who.user) seedOwner(who.user.name, who.user.email); // the signed-in person is the first team member
  const p = request.nextUrl.searchParams;
  return done(snapshot(p.get("list") || undefined, (p.get("q") ?? "").slice(0, 100), Math.max(0, Number(p.get("page")) || 0)));
});

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const b = r.body;
  switch (str(b.action)) {
    case "createList": return wrap(createList(b.name));
    case "renameList": return wrap(renameList(str(b.id), b.name));
    case "deleteList": return wrap(deleteList(str(b.id)));
    case "import": return wrap(importProspects({ listId: str(b.listId), rows: b.rows, csv: b.csv, links: b.links, basis: b.basis }));
    case "update": return wrap(updateProspects(ids(b.ids), b));
    case "verify": return throttled(10) ? failure({ error: "Too many checks at once. Wait a minute.", code: "throttled", status: 429 }) : done(await verifyProspects(ids(b.ids)));
    case "find": return throttled(10) ? failure({ error: "Too many lookups at once. Wait a minute.", code: "throttled", status: 429 }) : done(await findEmails(ids(b.ids)));
    case "saveSender": return wrap(saveSender(b.sender, str(b.id) || undefined));
    case "domains": return done({ domains: domainViews(load()) });
    case "addDomain": return wrap(addDomain(b.name));
    case "removeDomain": return wrap(removeDomain(str(b.id)));
    case "verifyDomain": return throttled(10) ? failure({ error: "Too many checks at once. Wait a minute.", code: "throttled", status: 429 }) : wrap(await verifyDomain(str(b.id)));
    case "createMailboxes": return wrap(createMailboxes(b.mailboxes));
    case "deleteSender": return wrap(deleteSender(str(b.id)));
    case "testSender": return throttled(10) ? failure({ error: "Too many tests at once. Wait a minute.", code: "throttled", status: 429 }) : wrap(await checkSender(str(b.id)));
    case "saveCampaign": {
      const saved = saveCampaign(b.campaign, str(b.id) || undefined);
      if (saved.ok) await linkedin.syncAudience(saved.id); // a LinkedIn-search audience is filled as soon as it is chosen
      return wrap(saved);
    }
    case "launch": {
      await linkedin.syncAudience(str(b.id)); // so the first run includes everyone who matches now
      return wrap(launchCampaign(str(b.id)));
    }
    case "pause": return wrap(setCampaignStatus(str(b.id), "paused"));
    case "resume": return wrap(setCampaignStatus(str(b.id), "running"));
    case "deleteCampaign": return wrap(deleteCampaign(str(b.id)));
    case "task": return wrap(finishTask(str(b.id), { skipped: b.skipped === true, connected: b.connected === true }));
    case "reply": return wrap(markReplied(str(b.id)));
    case "suppress": {
      const added = addSuppression(b.kind, b.value, b.reason);
      if (added.ok && (b.kind === "email" || b.kind === "linkedin")) await linkedin.erase(b.kind === "email" ? { email: str(b.value) } : { url: str(b.value) }); // opt-out also erases
      return wrap(added);
    }
    case "report": return throttled(30) ? failure({ error: "Too many reports at once. Wait a minute.", code: "throttled", status: 429 }) : done(report(b));
    case "reportExport": { if (throttled(10)) return failure({ error: "Too many exports at once. Wait a minute.", code: "throttled", status: 429 }); const out = reportExport(b, originOf()); return out.ok ? done(out) : failure({ error: out.error, code: "invalid", status: out.status }); }
    case "suppressBulk": return throttled(10) ? failure({ error: "Too many requests at once. Wait a minute.", code: "throttled", status: 429 }) : wrap(addSuppressions(b.text, b.reason));
    case "suppressionList": return done(suppressionList(b.q, b.kind, b.page));
    case "clearSuppressions": return wrap(clearManualSuppressions());
    case "unsuppress": return wrap(removeSuppression(str(b.kind), str(b.value)));
    case "identity": return wrap(setIdentity(b.company, b.address));
    case "domainCheck": return throttled(10) ? failure({ error: "Too many checks at once. Wait a minute.", code: "throttled", status: 429 }) : wrap(await senderDomainReport(str(b.id)));
    case "lint": return done({ report: messageReport(b.subject, b.body) });
    case "testSend": return throttled(6) ? failure({ error: "Too many test emails at once. Wait a minute.", code: "throttled", status: 429 }) : wrap(await sendTest(str(b.id), b.to, b.subject, b.body));
    case "warmup": return wrap(setWarmup(str(b.id), b.on === true));
    case "deal": return wrap(saveDeal(b.deal, str(b.id) || undefined));
    case "dealNote": return wrap(addDealNote(str(b.id), b.text));
    case "crmTask": return wrap(saveCrmTask(b.task, str(b.id) || undefined, Date.now(), userName(request)));
    case "deleteCrmTask": return wrap(deleteCrmTask(str(b.id)));
    case "member": return wrap(saveMember(b.member, str(b.id) || undefined));
    case "deleteMember": return wrap(deleteMember(str(b.id)));
    case "importDeals": return wrap(importDeals(b.csv));
    case "deleteDeal": return wrap(deleteDeal(str(b.id)));
    case "captureToken": return done(newCaptureToken());
    case "revokeCapture": return done(revokeCaptureToken());
    case "captureSettings": return wrap(saveCaptureSettings(b.listId, b.basis));
    case "write": return throttled(10) ? failure({ error: "Too many drafts at once. Wait a minute.", code: "throttled", status: 429 }) : wrap(await aiEmail(b, meter));
    case "openers": return throttled(10) ? failure({ error: "Too many requests at once. Wait a minute.", code: "throttled", status: 429 }) : wrap(await aiOpeners(ids(b.ids), b.facts, b.useAi !== false, meter));
    case "saveOpeners": return wrap(saveOpeners(b.lines));
    case "search": return done(runSearch(b.kind, b.filters, Math.max(0, Number(b.page) || 0)));
    case "aiSearch": return throttled(15) ? failure({ error: "Too many searches at once. Wait a minute.", code: "throttled", status: 429 }) : wrap(await aiSearch(b.text, b.useAi !== false, meter));
    case "serpSearch": return throttled(15) ? failure({ error: "Too many searches at once. Wait a minute.", code: "throttled", status: 429 }) : wrap(await serpSearch(b.text, b.query, b.useAi !== false, b.page, meter, b.enforce !== false));
    case "saveSearch": return wrap(saveSearch(b.name, b.kind, b.filters));
    case "deleteSearch": return wrap(deleteSearch(str(b.id)));
    case "copyToList": return wrap(copyToList(ids(b.ids), str(b.listId)));
    case "setDetails": return wrap(setDetails(ids(b.ids), b.details));
    case "googleFind": return throttled(40) ? failure({ error: "Too many searches at once. Wait a minute.", code: "throttled", status: 429 }) : wrap(await googleFind(b.filters, b.page, b.useAi !== false, meter, {}, b.text, { variant: Number(b.variant) || 0 }));
    case "googleDeepStart": return throttled(6) ? failure({ error: "Too many searches at once. Wait a minute.", code: "throttled", status: 429 }) : done({ job: deepStart({ filters: b.filters, text: b.text, useAi: b.useAi !== false, variant: b.variant, page: b.page, strict: b.strict === true }, meter) });
    case "googleDeepStatus": { const job = deepStatus(b.id); return job ? done({ job }) : failure({ error: "That search is no longer running. Search again.", code: "invalid", status: 404 }); }
    case "googleDeepStop": return done({ stopped: deepStop(b.id) });
    case "serpResults": return wrap(await linkedin.serpResults());
    case "liSearchCounts": return wrap(await linkedin.searchCounts());
    case "bulkVerify": return throttled(40) ? failure({ error: "Too many checks at once. Wait a minute.", code: "throttled", status: 429 }) : wrap(await bulkVerify(b.emails, verifyMeter));
    case "importVerified": return wrap(importVerified(b.name, b.rows, b.basis, b.onlyValid === true));
    case "prospectEmails": return wrap(prospectEmails(str(b.listId)));
    case "prospectApplyVerdicts": return wrap(applyProspectVerdicts(b.updates));
    case "liEmails": return wrap(await linkedin.emailsFor(str(b.searchId)));
    case "liApplyVerdicts": return wrap(await linkedin.applyVerdicts(b.updates));
    case "liStatus": return wrap(await linkedin.status());
    case "liSearch": return wrap(await linkedin.search(b.kind, b.filters, Math.max(0, Number(b.page) || 0)));
    case "liToList": return wrap(await linkedin.toList(ids(b.ids), str(b.listId)));
    case "liDelete": return wrap(await linkedin.remove(ids(b.ids)));
    case "icpSite": return throttled(10) ? failure({ error: "Too many requests at once. Wait a minute.", code: "throttled", status: 429 }) : wrap(await icp.describeWebsite(b.url, meter, { useAi: b.useAi !== false }));
    case "icpGenerate": return throttled(10) ? failure({ error: "Too many requests at once. Wait a minute.", code: "throttled", status: 429 }) : wrap(await icp.generateIcps(b, meter, { useAi: b.useAi !== false }));
    case "saveIcps": return wrap(icp.saveIcps(b));
    case "saveIcp": return wrap(icp.saveIcp(b, typeof b.id === "string" ? b.id : undefined));
    case "deleteIcp": return wrap(icp.deleteIcp(str(b.id)));
    case "saveSchedule": return wrap(saveSchedule(b, typeof b.id === "string" ? b.id : undefined));
    case "deleteSchedule": return wrap(deleteSchedule(str(b.id)));
    case "liNetwork": return done(hub.networkView(b.accountId, b.q, b.page));
    case "liRequests": return done(hub.connectionRequests());
    case "liSearchStats": return done(hub.searchStats());
    case "runGoal": return throttled(5) ? failure({ error: "Too many goals at once. Wait a minute.", code: "throttled", status: 429 }) : wrap(await runGoal({ goal: b.goal, target: b.target, listId: b.listId, listName: b.listName, useAi: b.useAi }, meter));
    case "prospectInfo": return wrap(page.prospectInfo(str(b.id)));
    case "addNote": return wrap(page.addNote(str(b.id), b.text));
    case "setTags": return wrap(page.setTags(str(b.id), b.tags));
    case "saveProspect": return wrap(page.saveProspect(str(b.id), b));
    case "sendProspectEmail": return throttled(20) ? failure({ error: "Too many emails at once. Wait a minute.", code: "throttled", status: 429 }) : wrap(await page.sendProspectEmail(str(b.id), b));
    case "logLinkedin": return wrap(page.logLinkedin(str(b.id), b.kind, b.text));
    case "prospectPhone": return throttled(20) ? failure({ error: "Too many lookups at once. Wait a minute.", code: "throttled", status: 429 }) : wrap(await page.revealProspectPhone(str(b.id), revealMeter));
    case "liEnrich": return throttled(10) ? failure({ error: "Too many lookups at once. Wait a minute.", code: "throttled", status: 429 }) : wrap(await linkedin.enrich(ids(b.ids), revealMeter));
    case "liReveal": return throttled(20) ? failure({ error: "Too many reveals at once. Wait a minute.", code: "throttled", status: 429 }) : wrap(await linkedin.reveal(str(b.id), b.what, b.domain, revealMeter));
    case "liErase": return wrap(await linkedin.erase({ url: str(b.url), email: str(b.email) }));
    case "liBackfill": return wrap(await linkedin.backfill());
    case "saveLiAccount": return wrap(saveLiAccount(b.account, str(b.id) || undefined));
    case "deleteLiAccount": return wrap(deleteLiAccount(str(b.id)));
    case "createFolder": return wrap(createFolder(b.name));
    case "deleteFolder": return wrap(deleteFolder(str(b.id)));
    case "moveCampaign": return wrap(moveCampaign(str(b.id), str(b.folderId)));
    case "duplicateCampaign": return wrap(duplicateCampaign(str(b.id)));
    case "liPairStart": return wrap(liPairStart(str(b.id)));
    case "liPairStatus": return wrap(liPairStatus(str(b.id)));
    case "connectCampaign": {
      const made = connectCampaignSpec(b);
      if (!made.ok) return wrap(made);
      const saved = saveCampaign(made.spec);
      if (!saved.ok) return wrap(saved);
      await linkedin.syncAudience(saved.id); // the matching people are in before the first run
      const launched = launchCampaign(saved.id);
      if (!launched.ok) return wrap(launched);
      const first = await runOutreachTick(Date.now(), undefined, saved.id); // this campaign only: its first to-dos appear now rather than at the next scheduled run
      return done({ ok: true, campaignId: saved.id, enrolled: launched.enrolled, skipped: launched.skipped, todos: first.tasks });
    }
    case "runNow": return throttled(6) ? failure({ error: "Wait a minute before running again.", code: "throttled", status: 429 }) : done({ report: await runOutreachTick() });
    default: return failure({ error: "Unknown action.", code: "invalid", status: 400 });
  }
});
