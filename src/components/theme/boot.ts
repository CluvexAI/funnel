// The dashboard theme is cached in the browser (localStorage) and written into the page by a tiny script in the HTML itself, before anything
// is drawn, so a returning account (a white-label client above all) sees its own inside colours from the first paint instead of the default
// look for a moment. ThemeSync keeps the cache up to date. Console pages only: public pages (landing pages, login) never get the console theme.

export const THEME_KEY = "cluvex.theme.css";
export const THEME_STYLE_ID = "cluvex-console-theme";

export const THEME_BOOT = `(function(){try{var c=localStorage.getItem(${JSON.stringify(THEME_KEY)});if(!c)return;var s=document.createElement("style");s.id=${JSON.stringify(THEME_STYLE_ID)};s.textContent=c;document.head.appendChild(s);document.documentElement.setAttribute("data-console-theme","1")}catch(e){}})();`;
