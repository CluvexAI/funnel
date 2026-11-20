// Reads the connections page of the LinkedIn account that is signed in here (linkedin.com/mynetwork/invite-connect/connections/): each
// person's name, headline and profile link, as it is shown. run.js injects it, scrolls the page a few times like a person looking through
// the list, and calls __cluvexNetwork() after each scroll. It reads only what is on screen, never opens a profile and never sends anything.
// LinkedIn changes its layout often, so it reads profile links and the text lines around them rather than class names; a field it cannot read
// is left empty.
(() => {
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const SKIP = /^(message|connect|follow|remove connection|connected on .*|connected .* ago|send message|more|\d+ mutual connections?)$/i;
  window.__cluvexNetwork = () => {
    const out = [];
    const seen = new Set();
    for (const a of document.querySelectorAll('a[href*="/in/"]')) {
      if (a.closest("header, nav, aside")) continue; // the page's own menus, not the list
      let u;
      try { u = new URL(a.href, location.origin); } catch { continue; }
      const m = /^\/in\/([^/]+)/.exec(u.pathname);
      if (!m) continue;
      const url = `https://www.linkedin.com/in/${m[1]}`;
      if (seen.has(url)) continue;
      const card = a.closest("li") || a.parentElement?.parentElement || a;
      const lines = (card.innerText || "").split("\n").map(clean).filter((l) => l && !SKIP.test(l));
      const name = lines[0] || "";
      if (!name || name.length > 100) continue;
      seen.add(url);
      out.push({ name, headline: lines[1] && lines[1] !== name ? lines[1] : "", url });
    }
    return out;
  };
  window.__cluvexScroll = () => { window.scrollTo(0, document.body.scrollHeight); };
})();
