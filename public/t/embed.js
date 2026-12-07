/* Cluvex embed loader.  <script src="https://YOUR-APP/t/embed.js" data-form="your-slug" async></script>
   Renders the funnel form in an iframe and hands it this page's URL, referrer, UTMs / ad click ids and pixel cookies (third-party
   cookies are blocked inside iframes, so the page passes them in). When the lead is saved it pushes `cluvex_lead` to dataLayer and
   fires any pixel on this page with the SAME event id the server-side ad events use. ES5 on purpose. */
(function () {
  var s = document.currentScript || (function () { var a = document.getElementsByTagName("script"); return a[a.length - 1]; })();
  var slug = s && s.getAttribute("data-form");
  if (!slug || !/^[A-Za-z0-9_-]{1,80}$/.test(slug)) return;
  var origin = s.src.replace(/^(https?:\/\/[^\/]+).*$/, "$1");
  var f = document.createElement("iframe");
  f.src = origin + "/f/" + encodeURIComponent(slug) + "?cx_embed=1";
  f.title = "Form";
  f.style.cssText = "width:100%;border:0;display:block;min-height:560px;background:transparent";
  f.setAttribute("allowtransparency", "true");
  s.parentNode.insertBefore(f, s.nextSibling);

  function cookie(n) { var m = document.cookie.match(new RegExp("(?:^|; )" + n + "=([^;]*)")); return m ? decodeURIComponent(m[1]) : ""; }
  function context() {
    var p = {}, q = location.search.replace(/^\?/, "").split("&");
    for (var i = 0; i < q.length; i++) { if (!q[i]) continue; var kv = q[i].split("="); p[decodeURIComponent(kv[0])] = decodeURIComponent((kv[1] || "").replace(/\+/g, " ")); }
    return { url: location.href.split("#")[0], referrer: document.referrer, params: p, fbp: cookie("_fbp"), fbc: cookie("_fbc"), ttp: cookie("_ttp"), ga: cookie("_ga") };
  }
  function send() { try { f.contentWindow.postMessage({ type: "cx:init", ctx: context() }, origin); } catch (e) {} }

  window.addEventListener("message", function (e) {
    if (e.origin !== origin || e.source !== f.contentWindow || !e.data || typeof e.data.type !== "string") return;
    var d = e.data;
    if (d.type === "cx:ready") send();
    else if (d.type === "cx:height" && typeof d.height === "number") f.style.height = Math.min(Math.max(d.height, 200), 4000) + "px";
    else if (d.type === "cx:lead" && typeof d.eventId === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(d.eventId)) {
      var w = window; (w.dataLayer = w.dataLayer || []).push({ event: "cluvex_lead", event_id: d.eventId });
      try { if (typeof w.fbq === "function") w.fbq("track", "Lead", {}, { eventID: d.eventId }); } catch (x) {}
      try { if (w.ttq && w.ttq.track) w.ttq.track("SubmitForm", {}, { event_id: d.eventId }); } catch (x) {}
      try { if (typeof w.snaptr === "function") w.snaptr("track", "SIGN_UP", { client_dedup_id: d.eventId }); } catch (x) {}
      try { if (typeof w.pintrk === "function") w.pintrk("track", "lead", { event_id: d.eventId }); } catch (x) {}
    }
  });
  f.addEventListener("load", send);
})();
