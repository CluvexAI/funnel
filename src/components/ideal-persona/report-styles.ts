// The report's own look, matching the public audit report (app/audit/audit-public.css): cream paper, black outlines, hard shadows. It is
// deliberately not the console's theme. Every class starts with irp-. The fonts come from app/(console)/ideal-persona/layout.tsx.

export const REPORT_CSS = `
.irp{--paper:#fdf3df;--ink:#121212;--r:#c8102e;--y:#f7d117;--g:#1f9d55;--a:#c9791a;--b:#2f5bdc;background:var(--paper);color:var(--ink);border:3px solid var(--ink);padding:28px clamp(12px,3vw,32px) 36px;font-family:var(--pa-body),system-ui,sans-serif;container-type:inline-size;min-width:0}
.irp a{color:var(--b);text-decoration:underline}
.irp-hero{text-align:center;max-width:860px;margin:0 auto}
.irp-tag{display:inline-flex;border:2px solid var(--ink);font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase}
.irp-tag>span{padding:3px 8px;background:var(--ink);color:#fff}
.irp-tag>span:first-child{background:var(--y);color:var(--ink)}
.irp-h1{font-family:var(--pa-display),Impact,sans-serif;font-size:clamp(28px,6cqi,52px);line-height:1.05;text-transform:uppercase;margin:16px 0 18px;letter-spacing:-.01em;color:var(--ink)}
.irp-mark{display:inline-block;background:var(--y);border:3px solid var(--ink);box-shadow:4px 4px 0 var(--ink);padding:.05em .25em;transform:rotate(-1deg)}
.irp-biz{display:block;font-size:.5em;margin-top:14px}
.irp-meta{display:flex;gap:14px;flex-wrap:wrap;justify-content:center;align-items:center}
.irp-score{display:flex;border:3px solid var(--ink);box-shadow:5px 5px 0 var(--ink);background:#fff;text-align:left}
.irp-score>b{background:var(--r);color:#fff;padding:8px 16px;font-family:var(--pa-display),sans-serif;font-size:30px;line-height:1;text-align:center;font-weight:400}
.irp-score>b small{display:block;font-family:var(--pa-body),sans-serif;font-size:10px;font-weight:700}
.irp-score>span{padding:8px 14px;font-size:10px;letter-spacing:.1em;text-transform:uppercase;align-self:center}
.irp-pill{background:var(--ink);color:#fff;font-size:11px;font-weight:800;padding:6px 12px;text-transform:uppercase}
.irp-pill-g{background:var(--g)}
.irp-basis{font-size:12.5px;line-height:1.55;color:#444;max-width:620px;margin:16px auto 0}
.irp-toc{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-top:18px}
.irp-toc button{font:inherit;font-size:11.5px;font-weight:700;background:#fff;color:var(--ink);border:2px solid var(--ink);box-shadow:2px 2px 0 var(--ink);padding:5px 10px;cursor:pointer}
.irp-toc button:hover{background:var(--y)}
.irp .irp-body{color:var(--ink);font-size:13.5px;line-height:1.55;overflow-wrap:anywhere}
.irp-sec{scroll-margin-top:12px}
.irp .irp-sec-h{display:flex;align-items:center;gap:10px;margin:36px 0 16px;border:0;padding:0;font-size:13px}
.irp-sec-n{flex:none;width:30px;height:30px;border:2px solid var(--ink);display:grid;place-items:center;font-weight:800;color:#fff}
.irp-sec-t{background:var(--ink);color:#fff;letter-spacing:.1em;font-weight:700;padding:6px 10px;text-transform:uppercase}
.irp-bg-bad{background:var(--r)}.irp-bg-good{background:var(--g)}.irp-bg-warn{background:var(--a)}.irp-bg-info{background:var(--b)}
.irp-card,.irp-lead>.irp-p,.irp-lead>.irp-list,.irp-part>.irp-list,.irp-part>.irp-p{background:#fff;border:3px solid var(--ink);box-shadow:4px 4px 0 var(--ink);padding:14px 16px;margin:0 0 16px}
.irp .irp-list{padding-left:36px}
.irp li{margin:5px 0}
.irp .irp-points{list-style-position:inside;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr));gap:14px;padding:0;margin:0 0 18px}
.irp .irp-points>li{background:#fff;border:3px solid var(--ink);box-shadow:4px 4px 0 var(--ink);padding:11px 13px;margin:0}
.irp-points>li::marker{font-weight:800;color:var(--r)}
.irp-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(280px,100%),1fr));gap:16px;margin-bottom:16px;align-items:start}
.irp .irp-tile{margin:0}
.irp-tile ul,.irp-tile ol{padding-left:20px;margin:0}
.irp-tile .irp-points{grid-template-columns:1fr;padding:0}
.irp .irp-tile .irp-points>li{box-shadow:none;border-width:2px}
.irp-stack{display:flex;flex-direction:column}
.irp .irp-part-h{display:inline-block;font-size:12.5px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;margin:4px 0 12px;padding:0 0 3px;border-bottom:4px solid}
.irp-part-h.irp-bad{border-color:var(--r)}.irp-part-h.irp-good{border-color:var(--g)}.irp-part-h.irp-warn{border-color:var(--a)}.irp-part-h.irp-info{border-color:var(--b)}
.irp .irp-caution{background:var(--y);margin-bottom:16px}
.irp-table{overflow-x:auto;margin:0 0 18px;background:#fff;border:3px solid var(--ink);box-shadow:4px 4px 0 var(--ink)}
.irp .irp-table table{width:100%;border-collapse:collapse;font-size:13px;margin:0}
.irp .irp-table th,.irp .irp-table td{border:0;border-bottom:2px solid var(--ink);padding:9px 12px;text-align:left;vertical-align:top;overflow-wrap:normal}
.irp .irp-table th{background:var(--ink);color:#fff;font-size:11px;letter-spacing:.08em;text-transform:uppercase}
.irp .irp-table tbody tr:nth-child(even){background:#fff8e6}
.irp .irp-table tbody tr:last-child td{border-bottom:0}
.irp-row-h{display:flex;justify-content:space-between;gap:10px;align-items:center;font-weight:800;font-size:11.5px;text-transform:uppercase;margin-bottom:5px}
.irp-status{color:var(--ink);font-size:11px;padding:2px 8px;border:2px solid var(--ink);white-space:nowrap}
.irp-score-row{padding:7px 0}
.irp-bar{height:12px;border:2px solid var(--ink);background:#fff}
.irp-fill{height:100%}
.irp-year{display:grid;grid-template-columns:52px minmax(0,1fr) auto;gap:10px;align-items:center;font-size:12px;font-weight:700;margin:6px 0}
.irp-chart-year{padding:4px 0;border-bottom:2px dashed #ddd}
.irp-chart-year:last-child{border-bottom:0}
.irp-chart .irp-year{margin:3px 0}
.irp-market{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(230px,100%),1fr));gap:16px}
.irp-market-card p{margin:6px 0 0;font-size:12.5px}
.irp-badge{display:inline-block;background:var(--r);color:#fff;font-size:11px;letter-spacing:.1em;font-weight:800;padding:2px 8px}
.irp-big{font-family:var(--pa-display),Impact,sans-serif;font-size:26px;line-height:1.15;margin:8px 0}
.irp .irp-check{background:var(--y);border:2px solid var(--ink);padding:6px 8px;font-weight:700}
.irp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr));gap:14px;margin-bottom:18px}
.irp-grid .irp-card{margin:0}
.irp-risk{display:flex;gap:12px}
.irp-risk p{margin:4px 0 0}
.irp-ico{flex:none;width:28px;height:28px;border:2px solid var(--ink);background:var(--r);color:#fff;display:grid;place-items:center;font-weight:800}
.irp blockquote{margin:0 0 16px;background:#fff;border:3px solid var(--ink);border-left-width:10px;padding:10px 14px}
.irp .ip-sources{margin:30px 0 0}
.irp-body>.irp-sec:first-child .irp-sec-h{margin-top:30px}
`;
