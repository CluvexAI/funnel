// Reads the Google results page in front of the person: for each result that links to a LinkedIn profile or company page it takes the
// META TITLE (the blue headline), the META DESCRIPTION (the grey text under it) and the link, exactly as Google shows them. The server
// turns those into name, job title, company, place and any email or phone number written in that public text.
// It never searches, scrolls, opens a result or turns the page by itself: it only reads what is already on screen when a button is pressed.
// panel.js shows the buttons; "Capture & next" presses Google's own Next link once, and the next page is read only when you press again.
(() => {
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  // Google sometimes wraps a result link as /url?q=<real address>.
  const realHref = (a) => {
    try {
      const u = new URL(a.href, location.href);
      if (/(^|\.)google\./i.test(u.hostname) && u.pathname === "/url") return u.searchParams.get("q") || u.searchParams.get("url") || "";
      return u.href;
    } catch { return ""; }
  };
  const SNIPPET = '[data-sncf], .VwiC3b, .lEBKkf, div[style*="line-clamp"], span.aCOpRe, div.IsZvec';

  // What the Cluvex search asked for in email, location and phone (Google has no such operators, so the server enforces them). Google's own
  // Next link drops our extra address part, so it is remembered for this search in the tab.
  const needNow = () => {
    try {
      const p = new URL(location.href).searchParams;
      const q = p.get("q") || "";
      const raw = p.get("cvx");
      if (raw) { const need = JSON.parse(raw); sessionStorage.setItem("cluvexNeed", JSON.stringify({ q, need })); return need; }
      const kept = JSON.parse(sessionStorage.getItem("cluvexNeed") || "null");
      if (kept && kept.q === q) return kept.need;
    } catch { /* no requirement */ }
    return null;
  };

  window.__cluvexRead = () => {
    const need = needNow();
    const out = [];
    const seen = new Set();
    for (const h3 of document.querySelectorAll("#search h3, #rso h3")) {
      const a = h3.closest("a");
      if (!a) continue;
      const href = realHref(a);
      if (!/^https?:\/\/(?:[a-z]{2,3}\.)?(?:www\.)?linkedin\.com\/(?:in|company)\//i.test(href) || seen.has(href)) continue;
      seen.add(href);
      // The result's own block: climb until the next level up would hold another result's headline.
      let block = a;
      while (block.parentElement && block.parentElement.querySelectorAll("h3").length <= 1 && block.parentElement.id !== "rso" && block.parentElement.id !== "search") block = block.parentElement;
      const sn = block.querySelector(SNIPPET);
      const title = clean(h3.innerText);
      const snippet = clean(sn ? sn.innerText : block.innerText.replace(h3.innerText, ""));
      out.push(need ? { kind: "serp", title, snippet, url: href, need } : { kind: "serp", title, snippet, url: href });
    }
    return out;
  };
  // Google's own "Next" link, so the panel can turn the page for you once per click.
  window.__cluvexNext = () => document.querySelector("a#pnnext, a[aria-label='Next page'], a[aria-label='Next']");
})();
