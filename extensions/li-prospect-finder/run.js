// Works through today's connection requests for the linked account, one at a time, in a background tab of this browser.
// It asks the server what to send (the server also enforces the daily number), reports each result, and stops at a checkpoint or a limit.
const $ = (id) => document.getElementById(id);
const log = (t) => { $("log").textContent += `${new Date().toLocaleTimeString()}  ${t}\n`; $("log").scrollTop = $("log").scrollHeight; };
let stopped = false;
const ask = (msg) => new Promise((resolve) => chrome.runtime.sendMessage(msg, (r) => resolve(r || { ok: false, error: "No answer from the extension." })));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── My network ──────────────────────────────────────────────────────────────────────────────────────────────────
// Opens the connections page in a background tab, scrolls it a few times with pauses, reads the people shown and sends them to Cluvex.
async function syncNetwork() {
  const { accountId } = await chrome.storage.local.get(["accountId"]);
  if (!accountId) { log("Link a LinkedIn account first (popup, Link this LinkedIn account)."); return; }
  $("sync").disabled = true;
  log("Opening your connections page in a background tab…");
  const tab = await chrome.tabs.create({ url: "https://www.linkedin.com/mynetwork/invite-connect/connections/", active: false });
  let seen = 0, added = 0, updated = 0;
  try {
    await loaded(tab.id);
    await sleep(3000 + Math.random() * 2000);
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["network.js"] });
    let still = 0;
    for (let round = 0; round < 8 && !stopped && still < 2; round++) {
      const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => window.__cluvexNetwork() });
      const people = res?.result || [];
      still = people.length > seen ? 0 : still + 1;
      seen = Math.max(seen, people.length);
      if (people.length) {
        for (let i = 0; i < people.length; i += 200) {
          const r = await ask({ type: "network", people: people.slice(i, i + 200) });
          if (!r.ok) { log(r.error); return; }
          if (i + 200 >= people.length) { added = r.added; updated = r.updated; }
        }
      }
      log(`Read ${people.length} connections so far…`);
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => window.__cluvexScroll() });
      await sleep(2000 + Math.random() * 2500);
    }
    log(seen ? `Done. ${seen} connections read (${added} new, ${updated} already saved). See Outreach, LinkedIn, My network.` : "No connections were found on that page. Make sure you are signed in to LinkedIn in this browser, then try again.");
  } catch { log("Could not read the connections page."); }
  finally { chrome.tabs.remove(tab.id).catch(() => undefined); $("sync").disabled = false; }
}
$("sync").addEventListener("click", () => { stopped = false; void syncNetwork(); });
if (location.hash === "#sync") { stopped = false; void syncNetwork(); } // opened by the popup right after an account was linked

const showWho = () => chrome.storage.local.get(["accountName"]).then(({ accountName }) => {
  $("who").textContent = accountName ? `Account: ${accountName}` : "No LinkedIn account is linked yet. In the extension popup, use Link this LinkedIn account.";
});
showWho();
chrome.storage.onChanged.addListener(showWho); // linking an account in the popup updates this line at once
$("ack").addEventListener("change", () => { $("start").disabled = !$("ack").checked; });
$("stop").addEventListener("click", () => { stopped = true; log("Stopping after the current step…"); });

function loaded(tabId) {
  return new Promise((resolve) => {
    const done = () => { chrome.tabs.onUpdated.removeListener(on); resolve(); };
    const on = (id, info) => { if (id === tabId && info.status === "complete") done(); };
    chrome.tabs.onUpdated.addListener(on);
    setTimeout(done, 30000);
  });
}

$("start").addEventListener("click", async () => {
  stopped = false;
  $("start").disabled = true; $("stop").disabled = false;
  const t = await ask({ type: "tasks" });
  if (!t.ok) { log(t.error); $("start").disabled = false; $("stop").disabled = true; return; }
  log(`${t.tasks.length} request(s) to send now (${t.remaining} left in today's number).`);
  if (!t.tasks.length && t.hint) log(t.hint);
  let sent = 0;
  for (const task of t.tasks) {
    if (stopped) break;
    log(`Opening ${task.name || task.url}…`);
    const tab = await chrome.tabs.create({ url: task.url, active: false });
    await loaded(tab.id);
    await sleep(3000 + Math.random() * 3000); // let the page settle, like a person reading it
    let outcome = "cannot";
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["runner.js"] });
      const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: (note) => window.__cluvexConnect(note), args: [task.note || ""] });
      outcome = res?.result || "cannot";
    } catch { outcome = "cannot"; }
    chrome.tabs.remove(tab.id).catch(() => undefined);
    const r = await ask({ type: "result", taskId: task.id, outcome });
    log(`${task.name || task.url}: ${outcome}${r.ok ? "" : ` (could not report: ${r.error})`}`);
    if (outcome === "sent") sent++;
    if (outcome === "limit" || outcome === "checkpoint") { log(outcome === "limit" ? "LinkedIn says the invitation limit was reached. Stopped; the account is paused in Outreach until you resume it." : "LinkedIn asked for a security check. Stopped; sign in to LinkedIn, complete it, then resume the account in Outreach."); break; }
    if (stopped) break;
    const wait = 45000 + Math.random() * 75000; // 45 to 120 seconds between requests
    log(`Waiting ${Math.round(wait / 1000)} seconds…`);
    const until = Date.now() + wait;
    while (Date.now() < until && !stopped) await sleep(1000);
  }
  log(`Done. ${sent} request(s) sent.`);
  $("start").disabled = !$("ack").checked; $("stop").disabled = true;
});
