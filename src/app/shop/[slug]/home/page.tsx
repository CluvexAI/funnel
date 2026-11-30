// /shop/<slug>/home: the same shop as /shop/<slug>, at an address inside the installed app's scope (/shop/<slug>/).
// The installed app starts here. Its scope ends in a slash and the server redirects /shop/<slug>/ to /shop/<slug>, which is outside that scope:
// starting there made the browser leave the app window right after it opened, so the store seemed to close by itself.
export { default } from "../page";
