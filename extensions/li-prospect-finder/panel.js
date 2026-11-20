// The two buttons shown on LinkedIn people-search, profile and company pages, and on Google results pages: "Capture page" and "Capture & next".
// One click is one page. "Capture & next" saves this page and then presses the page's own Next button for you, once; the next page is NOT
// captured until you click again. Nothing runs in the background and nothing is read until you click.
(() => {
  if (window.__cluvexPanel) return;
  window.__cluvexPanel = true;

  const host = document.createElement("div");
  host.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483647;";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
    <style>
      .box { font: 13px system-ui, sans-serif; background: #fff; color: #111; border: 1px solid #ccc; border-radius: 10px; padding: 8px; box-shadow: 0 4px 14px rgba(0,0,0,.2); width: 190px; }
      button { display: block; width: 100%; margin: 4px 0; padding: 7px 8px; border: 0; border-radius: 6px; cursor: pointer; font-weight: 600; background: #5b3fd1; color: #fff; }
      button.alt { background: #eee; color: #111; }
      button:disabled { opacity: .6; cursor: default; }
      #msg { min-height: 2.6em; font-size: 12px; color: #444; }
      b { display: block; margin-bottom: 4px; }
    </style>
    <div class="box"><b>Cluvex Outreach</b><button id="cap">Capture page</button><button id="next" class="alt">Capture &amp; next</button><div id="msg" role="status"></div></div>`;
  document.documentElement.appendChild(host);
  const $ = (id) => root.getElementById(id);
  const say = (t) => { $("msg").textContent = t; };

  const send = (profiles) => new Promise((resolve) => chrome.runtime.sendMessage({ type: "save", profiles }, (r) => resolve(r || { ok: false, error: "No answer from the extension." })));

  async function capture(thenNext) {
    $("cap").disabled = $("next").disabled = true;
    try {
      const profiles = (window.__cluvexRead && window.__cluvexRead()) || [];
      if (!profiles.length) { say("Nothing to save on this page."); return; }
      const r = await send(profiles);
      if (!r.ok) { say(r.error); return; }
      say(`${r.readBy ? `LM Studio read ${r.readBy} results. ` : ""}Saved ${r.added} new, ${r.duplicates} already saved, ${r.rejected} skipped${r.filtered ? `, ${r.filtered} not matching the email/place/phone you asked for` : ""}.`);
      if (thenNext) {
        const next = (window.__cluvexNext && window.__cluvexNext()) || document.querySelector('button[aria-label="Next"]:not([disabled]), button.artdeco-pagination__button--next:not([disabled])');
        if (next) { next.click(); say(`Saved ${r.added} new. Opened the next page: click again to save it.`); } else say(`Saved ${r.added} new. There is no next page.`);
      }
    } finally { $("cap").disabled = $("next").disabled = false; }
  }
  $("cap").addEventListener("click", () => capture(false));
  $("next").addEventListener("click", () => capture(true));
})();
