// Talks to your Cluvex server for the popup, the on-page buttons and the run page. The server address and capture token are set in the
// popup and stored only in this browser (chrome.storage.local). Requests come from here (not from LinkedIn pages) so no page can read them.
async function call(path, init) {
  const { server, token } = await chrome.storage.local.get(["server", "token"]);
  if (!server || !token) return { ok: false, error: "Open the extension popup and enter your server address and capture token first." };
  try {
    const res = await fetch(`${String(server).replace(/\/$/, "")}/api/outreach/${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    });
    const j = await res.json().catch(() => ({}));
    return res.ok ? { ok: true, status: res.status, data: j } : { ok: false, status: res.status, error: j.error || `The server answered ${res.status}.` };
  } catch {
    return { ok: false, error: "Could not reach the server. Check the address and that you allowed access to it." };
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  (async () => {
    if (msg?.type === "ping") {
      // An empty save: the server checks the token first, so "No profiles sent" (400) means the address and token are both right.
      const r = await call("capture", { method: "POST", body: JSON.stringify({ profiles: [] }) });
      if (r.ok || r.status === 400) return reply({ ok: true });
      if (r.status === 401) return reply({ ok: false, error: "Reached your Cluvex address, but it refused the token. Make a new capture token in Outreach (LinkedIn accounts, Set up the extension) and paste it here." });
      if (r.status === undefined) return reply({ ok: false, error: r.error });
      return reply({ ok: false, error: `Your Cluvex address answered ${r.status}. Check that it is the address you open Outreach with.` });
    }
    if (msg?.type === "save") {
      const r = await call("capture", { method: "POST", body: JSON.stringify({ profiles: msg.profiles }) });
      return reply(r.ok ? { ok: true, added: r.data.added ?? 0, duplicates: r.data.duplicates ?? 0, rejected: r.data.rejected ?? 0, filtered: r.data.filtered ?? 0, readBy: r.data.readBy ?? 0 } : r);
    }
    if (msg?.type === "pair") {
      // The popup read the signed-in profile's link; the server checks it against the one-time code and the account added in Outreach.
      const r = await call("li/pair", { method: "POST", body: JSON.stringify({ code: msg.code, url: msg.url }) });
      if (r.ok) await chrome.storage.local.set({ accountId: r.data.accountId, accountName: r.data.name });
      return reply(r.ok ? { ok: true, name: r.data.name } : r);
    }
    if (msg?.type === "tasks") {
      const { accountId } = await chrome.storage.local.get(["accountId"]);
      if (!accountId) return reply({ ok: false, error: "Link a LinkedIn account first (popup, Link this LinkedIn account)." });
      const r = await call(`li/tasks?account=${encodeURIComponent(accountId)}`, { method: "GET" });
      return reply(r.ok ? { ok: true, remaining: r.data.remaining, tasks: r.data.tasks, hint: r.data.hint || "" } : r);
    }
    if (msg?.type === "network") {
      // The connections read from this account's own connections page. The server keeps them for My network.
      const { accountId } = await chrome.storage.local.get(["accountId"]);
      if (!accountId) return reply({ ok: false, error: "Link a LinkedIn account first (popup, Link this LinkedIn account)." });
      const r = await call("li/network", { method: "POST", body: JSON.stringify({ accountId, people: msg.people }) });
      return reply(r.ok ? { ok: true, added: r.data.added ?? 0, updated: r.data.updated ?? 0, total: r.data.total ?? 0 } : r);
    }
    if (msg?.type === "result") {
      const r = await call("li/result", { method: "POST", body: JSON.stringify({ taskId: msg.taskId, outcome: msg.outcome }) });
      return reply(r.ok ? { ok: true, paused: r.data.paused } : r);
    }
    return reply({ ok: false, error: "Unknown request." });
  })();
  return true; // reply asynchronously
});
