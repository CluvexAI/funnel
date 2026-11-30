// Facebook auth — the tiny result page shown in the popup after the OAuth round-trip.
// It posts the outcome to the opener (exact app origin only) and closes the popup.
// Shared by start (not-configured notice) and callback (success/failure).

export function resultPage(appOrigin: string, payload: Record<string, unknown>, label: string): string {
  const json = JSON.stringify(payload).replace(/</g, "\\u003c");
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>${label}</title></head>
<body style="font-family: system-ui, sans-serif; background: #0A0A0F; color: #fff; display: grid; place-items: center; height: 100vh; margin: 0;">
  <div style="text-align: center; max-width: 420px; padding: 1.5rem;">
    <div style="font-size: 1.4rem; margin-bottom: 0.5rem;">${label}</div>
    <div style="font-size: 0.85rem; color: #9CA3AF;">This window closes automatically.</div>
  </div>
  <script>
    (function () {
      var payload = ${json};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, ${JSON.stringify(appOrigin)});
        }
      } catch (e) {}
      window.close();
    })();
  </script>
</body>
</html>`;
}
