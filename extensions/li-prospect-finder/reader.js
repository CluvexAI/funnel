// Reads what is already on the LinkedIn page in front of the person: one profile, one company page, or the people listed on one
// search-results page. It never scrolls, clicks, pages through results or opens other pages by itself. LinkedIn changes its layout often,
// so the search-page reader looks at profile links and the visible text lines rather than class names; a field it cannot read is left empty.
// Used by the in-page buttons (panel.js) and by the popup. The value of the last expression is the list of profiles.
(() => {
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const personUrl = (href) => {
    try {
      const u = new URL(href, location.origin);
      const m = /^\/in\/([^/]+)/.exec(u.pathname);
      return m ? `https://www.linkedin.com/in/${m[1]}` : "";
    } catch { return ""; }
  };
  // "Head of Growth at Acme", "Founder @ Acme" or "Founder | Acme"  ->  title and company
  const splitHeadline = (h) => {
    const m = h.match(/^(.*?)\s+(?:at|@|\|)\s+(.+)$/i);
    return m ? { title: m[1].trim(), company: m[2].trim() } : { title: h.trim(), company: "" };
  };

  const read = () => {
    const out = [];
    const path = location.pathname;

    if (/^\/company\/[^/]+/.test(path)) {
      // Company page. Facts are in the "About" list: <dt>Website</dt><dd>...</dd>.
      const slug = /^\/company\/([^/]+)/.exec(path)[1];
      const facts = {};
      for (const dt of document.querySelectorAll("dt")) {
        const dd = dt.nextElementSibling;
        if (dd) facts[clean(dt.textContent).toLowerCase()] = clean(dd.textContent);
      }
      const name = clean(document.querySelector("h1")?.textContent) || clean((document.querySelector('meta[property="og:title"]')?.getAttribute("content") || "").replace(/\|\s*LinkedIn.*$/i, ""));
      if (name) {
        out.push({
          kind: "company", name, url: `https://www.linkedin.com/company/${slug}`,
          website: facts["website"] || "", industry: facts["industry"] || "", size: facts["company size"] || "", location: facts["headquarters"] || "",
          founded: (facts["founded"] || "").replace(/\D/g, "").slice(0, 4), specialities: facts["specialties"] || facts["specialities"] || "",
        });
      }
    } else if (/^\/in\/[^/]+\/?$/.test(path)) {
      // One person's profile. og:title is usually "Name - Headline | LinkedIn".
      const og = document.querySelector('meta[property="og:title"]')?.getAttribute("content") || document.title;
      const base = clean(og.replace(/\|\s*LinkedIn.*$/i, ""));
      const [name, ...rest] = base.split(" - ");
      const h1 = clean(document.querySelector("h1")?.textContent);
      const headline = clean(document.querySelector(".text-body-medium")?.textContent) || clean(rest.join(" - "));
      const place = clean(document.querySelector(".text-body-small.inline.t-black--light")?.textContent);
      const { title, company } = splitHeadline(headline);
      if (clean(h1 || name)) out.push({ kind: "person", name: clean(h1 || name), headline, title, company, location: place, url: personUrl(location.href) });
    } else {
      // A people search-results page: the people listed on it.
      const seen = new Set();
      for (const a of document.querySelectorAll('main a[href*="/in/"]')) {
        const url = personUrl(a.getAttribute("href"));
        if (!url || seen.has(url)) continue;
        const name = clean((a.querySelector('span[aria-hidden="true"]') || a).textContent).split(" • ")[0];
        if (!name || /^(view|see|message|connect|follow)/i.test(name) || name.length > 80) continue;
        seen.add(url);
        const card = a.closest("li") || a.parentElement;
        const lines = (card?.innerText || "").split(/\n+/).map(clean).filter(Boolean);
        const rest = lines.filter((l) => l !== name && !/^(•|1st|2nd|3rd|connect|message|follow|\d+ mutual)/i.test(l) && l.length > 3);
        const headline = rest[0] || "";
        const { title, company } = splitHeadline(headline);
        out.push({ kind: "person", name, headline, title, company, location: rest[1] || "", url });
        if (out.length >= 25) break;
      }
    }
    return out;
  };

  window.__cluvexRead = read;
  return read();
})();
