// Sends ONE connection request on the LinkedIn profile page this script is injected into, the way a person would: find the Connect button,
// add the note, press Send, with short random pauses. It returns what happened as a word the server understands:
//   sent | pending | already | cannot | limit | checkpoint
// It stops at anything unexpected instead of pushing on. It never tries to get around a security check, a CAPTCHA or a limit.
// LinkedIn changes its page often: these selectors are best-effort and have not been verified against the live site.
(() => {
  const sleep = (a, b) => new Promise((r) => setTimeout(r, a + Math.random() * (b - a)));
  const txt = (el) => ((el && (el.innerText || el.textContent)) || "").replace(/\s+/g, " ").trim();
  const label = (b) => `${b.getAttribute("aria-label") || ""} ${txt(b)}`.trim();
  const buttons = (root) => [...root.querySelectorAll("button, a[role=button], div[role=button]")].filter((b) => b.offsetParent !== null);
  const find = (root, re) => buttons(root).find((b) => re.test(label(b)));

  window.__cluvexConnect = async (note) => {
    if (/\/(checkpoint|authwall|login|uas)\b/.test(location.pathname) || document.querySelector('form[action*="checkpoint"], #captcha-internal')) return "checkpoint";
    const h1 = document.querySelector("h1");
    const top = (h1 && (h1.closest("section") || h1.parentElement)) || document.querySelector("main") || document.body;
    const head = txt(top).slice(0, 1200);
    if (/\b1st\b/.test(head) && !find(top, /\bconnect\b/i)) return "already";
    if (find(top, /^\s*(pending|withdraw)/i) || /\bPending\b/.test(head)) return "pending";

    let connect = find(top, /(^|\s)connect(\s|$)|invite .* to connect/i);
    if (!connect) {
      // Sometimes Connect sits in the "More" menu.
      const more = find(top, /^\s*more( actions)?\s*$|more actions/i);
      if (more) {
        more.click();
        await sleep(700, 1400);
        const menu = document.querySelector('[role="menu"], .artdeco-dropdown__content');
        if (menu) connect = [...menu.querySelectorAll('[role="menuitem"], li, div[role=button]')].find((n) => /^\s*connect\s*$/i.test(txt(n)) || /invite .* to connect/i.test(label(n)));
      }
    }
    if (!connect) return "cannot";
    connect.click();
    await sleep(1200, 2200);

    const dialog = document.querySelector('[role="dialog"], .artdeco-modal');
    if (!dialog) return "cannot";
    const dtext = txt(dialog);
    if (/weekly invitation limit|invitation limit|reached the weekly/i.test(dtext)) return "limit";
    if (/enter (their|the) email|email address to connect|know .* personally/i.test(dtext)) return "cannot"; // needs an email: not something to work around

    if (note) {
      const add = find(dialog, /add a note/i);
      if (add) {
        add.click();
        await sleep(700, 1500);
        const box = dialog.querySelector("textarea");
        if (box) {
          const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
          setter.call(box, note.slice(0, 300));
          box.dispatchEvent(new Event("input", { bubbles: true }));
          await sleep(700, 1500);
        }
      }
    }
    const send = find(dialog, /^\s*send( invitation| now)?\s*$|send invitation|send now/i);
    if (!send) return "cannot";
    send.click();
    await sleep(1500, 2500);
    const after = document.querySelector('[role="dialog"], .artdeco-modal');
    if (after && /weekly invitation limit|invitation limit/i.test(txt(after))) return "limit";
    return "sent";
  };
})();
