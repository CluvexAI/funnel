const $ = (id) => document.getElementById(id);
const say = (t) => { $("msg").textContent = t; };
const ask = (msg) => new Promise((resolve) => chrome.runtime.sendMessage(msg, (r) => resolve(r || { ok: false, error: "No answer from the extension." })));

// The patterns Chrome needs to let this extension reach a server. Ports are left out of the first pattern (Chrome ignores them for
// host access), and the full origin is tried as a second choice.
const patternsFor = (origin) => { const u = new URL(origin); return [`${u.protocol}//${u.hostname}/*`, `${origin}/*`]; };
async function hasAccess(origin) {
  for (const p of patternsFor(origin)) { try { if (await chrome.permissions.contains({ origins: [p] })) return true; } catch { /* try the next form */ } }
  return false;
}
async function askAccess(origin) {
  if (await hasAccess(origin)) return true;
  for (const p of patternsFor(origin)) { try { if (await chrome.permissions.request({ origins: [p] })) return true; } catch { /* try the next form */ } }
  return false;
}

/** What the saved settings amount to right now: not set, no access, token refused, unreachable, or connected. */
async function check() {
  const { server, token } = await chrome.storage.local.get(["server", "token"]);
  if (!server || !token) return "Not set up yet. Enter your address and token, then press Save settings.";
  if (!(await hasAccess(server))) return `Saved, but Chrome hasn't been told to allow ${server}. Press Save settings and choose Allow.`;
  const r = await ask({ type: "ping" });
  if (r.ok) return `Connected to ${server}.`;
  return r.error;
}

chrome.storage.local.get(["server", "token", "accountName"]).then(async ({ server, token, accountName }) => {
  $("server").value = server || ""; $("token").value = token || "";
  $("linked").textContent = accountName ? `Linked: ${accountName}` : "No account linked yet.";
  say(await check());
});

$("saveSettings").addEventListener("click", async () => {
  let origin;
  try { origin = new URL($("server").value.trim()).origin; } catch { return say("Enter the full address, starting with https:// (or http:// for a local address)."); }
  if (!/^https?:$/.test(new URL(origin).protocol)) return say("The address must start with https:// or http://");
  const token = $("token").value.trim();
  if (!token) return say("Paste the capture token. Make one in Outreach, LinkedIn accounts, Set up the extension.");
  // Saved first: Chrome can close this popup when it shows the permission prompt, and nothing should be lost then.
  await chrome.storage.local.set({ server: origin, token });
  $("server").value = origin;
  say("Saved. Asking Chrome to allow access to your address…");
  const granted = await askAccess(origin);
  if (!granted) return say(`Saved, but access to ${origin} wasn't allowed, so the extension can't reach it. Press Save settings again and choose Allow.`);
  say("Saved. Checking the connection…");
  say(await check());
});

async function readPage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const google = /^https:\/\/www\.google\.(com|co\.in|co\.uk|com\.au|ca)\/search/.test(tab?.url || "");
  if (!tab?.url || (!google && !/^https:\/\/www\.linkedin\.com\//.test(tab.url))) return { error: "Open a LinkedIn page or a Google results page first." };
  try {
    if (google) {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["serp.js"] });
      const [g] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => window.__cluvexRead() });
      return { profiles: g?.result || [] };
    }
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["reader.js"] });
    return { profiles: res?.result || [] };
  } catch { return { error: "Could not read this page." }; }
}

$("capture").addEventListener("click", async () => {
  say("Reading the page...");
  const { profiles, error } = await readPage();
  if (error) return say(error);
  if (!profiles.length) return say("Nothing to save on this page. Open a person's profile, a company page (its About tab for the most detail) or a people search.");
  const r = await ask({ type: "save", profiles });
  say(r.ok ? `Saved ${r.added} new, ${r.duplicates} already saved, ${r.rejected} skipped${r.filtered ? `, ${r.filtered} not matching the email/place/phone you asked for` : ""}.` : r.error);
});

$("pair").addEventListener("click", async () => {
  const code = $("code").value.trim();
  if (!code) return say("Enter the pairing code shown in Outreach (Connect account).");
  const { profiles, error } = await readPage();
  if (error) return say(error);
  const me = profiles.find((p) => p.kind === "person");
  if (!me) return say("Open your own LinkedIn profile page (linkedin.com/in/your-name), then press the button again.");
  const r = await ask({ type: "pair", code, url: me.url });
  if (r.ok) { $("linked").textContent = `Linked: ${r.name}`; $("code").value = ""; chrome.tabs.create({ url: chrome.runtime.getURL("run.html#sync"), active: false }); } // reads the new account's network once, in the background
  say(r.ok ? `Linked ${r.name}. You can close the dialog in Outreach.` : r.error);
});

$("run").addEventListener("click", () => chrome.tabs.create({ url: chrome.runtime.getURL("run.html") }));
