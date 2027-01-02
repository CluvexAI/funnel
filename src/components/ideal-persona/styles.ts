// Ideal Customer Persona: the look, built on the app's own CSS variables so themes and accents keep working.

export const IP_CSS = `
.ip-wrap{display:flex;flex-direction:column;gap:18px;color:var(--text-primary)}
.ip-top{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.ip-top h1{margin:0;font-size:24px}
.ip-sub{margin:4px 0 0;font-size:14px;color:var(--text-muted);max-width:720px}
.ip-tabs{display:flex;gap:18px;margin-left:auto;align-items:center}
.ip-tab{background:none;border:0;border-bottom:2px solid transparent;color:var(--text-muted);font:inherit;font-size:14px;font-weight:600;padding:6px 2px;cursor:pointer}
.ip-tab[aria-selected="true"]{color:var(--accent);border-bottom-color:var(--accent)}
.ip-btn{border:0;border-radius:10px;background:var(--accent);color:#fff;font:inherit;font-size:14px;font-weight:700;padding:11px 18px;cursor:pointer;white-space:nowrap}
.ip-btn:disabled{opacity:.5;cursor:default}
.ip-ghost{border:1px solid var(--border);border-radius:999px;background:transparent;color:var(--text-primary);font:inherit;font-size:13px;font-weight:600;padding:8px 16px;cursor:pointer}
.ip-card{background:var(--bg-panel);border:1px solid var(--border);border-radius:18px;padding:20px}
.ip-qa{display:grid;grid-template-columns:minmax(0,65fr) minmax(0,35fr);gap:20px}
@media (max-width:980px){.ip-qa{grid-template-columns:minmax(0,1fr)}}
.ip-qa-main{display:flex;flex-direction:column;gap:12px;min-width:0}
.ip-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.ip-right{margin-left:auto}
.ip-dot{width:9px;height:9px;border-radius:50%;background:#22c55e;box-shadow:0 0 0 3px color-mix(in srgb,#22c55e 25%,transparent)}
.ip-h2{margin:0;font-size:22px;font-weight:600}
.ip-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;color:var(--text-muted)}
.ip-muted{color:var(--text-muted)}
.ip-thread{border:1px solid var(--border);border-radius:16px;padding:14px;display:flex;flex-direction:column;gap:10px;min-height:96px;max-height:340px;overflow-y:auto;background:color-mix(in srgb,var(--accent) 4%,transparent)}
.ip-bubble{display:flex;gap:10px;align-items:flex-start;font-size:14.5px;line-height:1.55}
.ip-agent{margin-bottom:8px}
.ip-bot{width:30px;height:30px;flex:none;border-radius:50%;background:var(--accent);display:grid;place-items:center;font-size:15px}
.ip-you{margin:0 0 10px auto;max-width:86%;border:1px solid var(--border);border-radius:14px;background:var(--bg-panel);padding:10px 14px;white-space:pre-wrap;width:fit-content}
.ip-step{margin-right:4px}
.ip-chiprow{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.ip-label{margin-right:2px}
.ip-chip{border:1px solid var(--border);background:transparent;color:var(--text-primary);border-radius:999px;font:inherit;font-size:12.5px;font-weight:600;padding:6px 13px;cursor:pointer}
.ip-chip:disabled{opacity:.5;cursor:default}
.ip-chip-hot{background:#f6c453;border-color:#f6c453;color:#2b1a00}
.ip-ask{display:flex;gap:10px;align-items:stretch}
.ip-ask textarea{flex:1;resize:none;border:1px solid var(--border);border-radius:10px;background:transparent;color:var(--text-primary);font:inherit;font-size:14px;padding:12px 14px;box-sizing:border-box;min-height:46px}
.ip-ask textarea:focus{outline:none;border-color:var(--accent)}
.ip-alert{font-size:13px;color:var(--red-400)}
.ip-draft{border:1px solid var(--border);border-radius:16px;padding:16px;background:color-mix(in srgb,var(--accent) 5%,transparent);display:flex;flex-direction:column;gap:8px;min-width:0;align-self:start}
.ip-eyebrow{font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--accent)}
.ip-name{margin:6px 0 0;font-size:20px}
.ip-role{font-size:12.5px;color:var(--text-muted)}
.ip-sum{font-size:14px;line-height:1.55;margin:0}
.ip-mini{border:1px solid var(--border);border-radius:12px;padding:9px 12px;font-size:13px;line-height:1.45;background:var(--bg-panel)}
.ip-mini .ip-eyebrow{display:block;margin-bottom:2px;color:var(--text-muted)}
.ip-lib-head{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap}
.ip-lib-head h2{margin:0;font-size:26px;font-weight:600}
.ip-filters{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-left:auto}
.ip-fchip{border:1px solid var(--border);background:transparent;color:var(--text-primary);border-radius:999px;font:inherit;font-size:12.5px;font-weight:600;padding:6px 14px;cursor:pointer}
.ip-fchip[aria-pressed="true"]{background:var(--accent);border-color:var(--accent);color:#fff}
.ip-search{border:1px solid var(--border);border-radius:10px;background:transparent;color:var(--text-primary);font:inherit;font-size:13.5px;padding:8px 12px;min-width:200px}
.ip-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:16px}
.ip-pcard{border:1px solid var(--border);border-radius:20px;background:var(--bg-panel);display:flex;flex-direction:column;overflow:hidden;box-shadow:0 8px 24px -16px rgba(0,0,0,.5);transition:border-color .15s,transform .15s,box-shadow .15s}
.ip-pcard:hover{border-color:var(--accent);transform:translateY(-2px);box-shadow:0 14px 30px -16px color-mix(in srgb,var(--accent) 55%,transparent)}
.ip-phead{position:relative;padding:44px 18px 18px;background:radial-gradient(120% 140% at 100% 0%,color-mix(in srgb,var(--accent) 38%,transparent),transparent 60%),linear-gradient(135deg,color-mix(in srgb,var(--accent) 22%,var(--bg-panel)),color-mix(in srgb,var(--accent) 6%,var(--bg-panel)))}
.ip-pwho{display:flex;gap:14px;align-items:center}
.ip-pwho .ip-av,.ip-pwho svg[data-avatar]{box-shadow:0 0 0 3px color-mix(in srgb,#fff 70%,transparent),0 6px 16px -6px rgba(0,0,0,.5)}
.ip-phead b{display:block;font-size:17px;line-height:1.25;font-weight:700}
.ip-phead .ip-role{display:inline-flex;align-items:center;gap:6px;margin-top:8px;font-size:12px;font-weight:600;color:var(--text-primary);background:color-mix(in srgb,var(--text-primary) 10%,transparent);border-radius:999px;padding:3px 10px}
.ip-badge{position:absolute;top:12px;right:12px;display:inline-flex;align-items:center;gap:6px;font-size:11px;font-family:ui-monospace,Menlo,Consolas,monospace;background:color-mix(in srgb,var(--accent) 22%,var(--bg-panel));color:var(--accent);border-radius:999px;padding:4px 10px;white-space:nowrap}
.ip-pbody{padding:16px 18px 6px;display:flex;flex-direction:column;gap:12px;flex:1}
.ip-psum{position:relative;font-size:13.5px;line-height:1.55;margin:0;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden;color:var(--text-primary);font-style:italic;background:color-mix(in srgb,var(--accent) 9%,transparent);border-radius:14px;padding:12px 14px 12px 38px}
.ip-qm{position:absolute;left:12px;top:2px;font-size:34px;line-height:1;font-style:normal;font-weight:800;color:var(--accent)}
.ip-ptags{display:flex;flex-wrap:wrap;gap:8px}
.ip-tag{display:inline-flex;align-items:center;gap:7px;font-size:12px;font-weight:600;background:color-mix(in srgb,var(--accent) 12%,transparent);border-radius:12px;padding:6px 11px;line-height:1.25}
.ip-ico{flex:none;color:var(--accent)}
.ip-pact{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;border-top:1px solid var(--border);padding:12px 18px 14px;margin-top:6px}
.ip-pask{align-items:center}
.ip-pask .ip-muted{flex:1 1 100%;font-size:12.5px}
.ip-viewbtn{display:inline-flex;align-items:center;gap:8px;border:0;background:none;color:var(--accent);font:inherit;font-size:13.5px;font-weight:700;cursor:pointer;padding:6px 4px}
.ip-viewbtn:hover{text-decoration:underline}
.ip-btn{display:inline-flex;align-items:center;gap:7px;font:inherit;font-size:13px;font-weight:700;cursor:pointer;background:none;color:var(--text-primary);border:1.5px solid var(--border);border-radius:999px;padding:7px 16px}
.ip-btn:disabled{opacity:.6;cursor:default}
.ip-btn-del{color:#ef6a5a;border-color:color-mix(in srgb,#ef6a5a 70%,transparent)}
.ip-btn-del:hover:not(:disabled){background:color-mix(in srgb,#ef6a5a 14%,transparent)}
.ip-view{margin-left:auto;border:0;background:none;color:var(--accent);font:inherit;font-size:13px;font-weight:700;cursor:pointer}
.ip-prompts{display:flex;flex-direction:column;gap:10px;margin-top:14px;padding-top:12px;border-top:1px solid var(--border)}
.ip-prompt{border:1px solid var(--border);border-radius:12px;padding:10px 12px;background:color-mix(in srgb,var(--text-primary) 3%,transparent)}
.ip-prompt pre{margin:6px 0 0;font:inherit;font-size:12.5px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;max-height:230px;overflow-y:auto}
.ip-fb{display:flex;flex-direction:column;gap:14px}
.ip-fb h3{margin:0}
.ip-fb label{display:flex;flex-direction:column;gap:5px;font-size:13.5px;font-weight:600}
.ip-fb label span{font-weight:400;color:var(--text-muted);font-size:12.5px}
.ip-fb select option{background:var(--bg-panel);color:var(--text-primary)}
.ip-fb input,.ip-fb textarea,.ip-fb select{border:1px solid var(--border);border-radius:10px;background:transparent;color:var(--text-primary);font:inherit;font-size:14px;font-weight:400;padding:10px 12px;resize:vertical}
.ip-fb input:focus,.ip-fb textarea:focus{outline:none;border-color:var(--accent)}
.ip-fb summary{cursor:pointer;font-size:13px;font-weight:600;color:var(--accent);margin-bottom:8px}
.ip-hole{background:color-mix(in srgb,#f59e0b 28%,transparent);color:inherit;border-radius:4px;padding:0 3px}
.ip-market-prompt{display:flex;flex-direction:column;gap:6px}
.ip-market-prompt pre{max-height:none}
.ip-prompt-note{font-size:12px;line-height:1.45;margin:0}
.ip-empty{border:1px dashed var(--border);border-radius:16px;padding:28px;text-align:center;color:var(--text-muted);font-size:14px}
.ip-cap{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--text-muted)}
.ip-grow{flex:1;min-width:180px}
.ip-dash{display:grid;grid-template-columns:230px minmax(0,1fr) 340px;gap:16px;align-items:start}
.ip-dash-solo{grid-template-columns:230px minmax(0,1fr)}
.ip-sel{display:flex;flex-direction:column;gap:8px;position:sticky;top:12px}
.ip-sel-i{display:flex;flex-direction:column;gap:2px;text-align:left;font:inherit;font-size:13px;color:var(--text-primary);background:var(--bg-panel);border:1px solid var(--border);border-radius:14px;padding:11px 13px;cursor:pointer}
.ip-sel-i strong{font-size:14.5px}
.ip-sel-i[aria-current=true]{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 12%,var(--bg-panel))}
.ip-main{display:flex;flex-direction:column;gap:16px;min-width:0}
.ip-dash-h{display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap}
.ip-actions{display:flex;gap:8px;flex-wrap:wrap}
.ip-views{display:flex;gap:4px;flex-wrap:wrap;border:1px solid var(--border);border-radius:14px;padding:4px;background:color-mix(in srgb,var(--text-primary) 4%,transparent)}
.ip-vtab{border:0;background:transparent;color:var(--text-muted);font:inherit;font-size:13px;font-weight:600;padding:8px 14px;border-radius:10px;cursor:pointer}
.ip-vtab[aria-selected=true]{background:var(--bg-panel);color:var(--text-primary);box-shadow:0 0 0 1px var(--border)}
.ip-sec{margin:4px 0 8px;font-weight:600}
.ip-estimate{margin:0;font-size:13px;line-height:1.5;border:1px solid color-mix(in srgb,#f59e0b 55%,var(--border));background:color-mix(in srgb,#f59e0b 9%,transparent);border-radius:12px;padding:10px 14px}
.ip-grid-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px}
.ip-tile{border:1px solid var(--border);border-radius:12px;padding:12px;background:color-mix(in srgb,var(--text-primary) 3%,transparent)}
.ip-tile-v{margin-top:6px;font-size:14.5px;font-weight:600;line-height:1.4}
.ip-grid-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:12px}
.ip-card h4{margin:0 0 6px;font-size:15px}
.ip-block{margin-top:10px;padding-top:8px;border-top:1px dashed var(--border)}
.ip-block:first-of-type{border-top:0;padding-top:0}
.ip-block p{margin:4px 0 0;font-size:14px;line-height:1.5}
.ip-block ul,.ip-card ul{margin:4px 0 0;padding-left:18px;font-size:14px;line-height:1.55}
.ip-grid-kpi{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}
.ip-kpi{padding:14px 16px}
.ip-kpi-v{font-size:24px;font-weight:700;margin:6px 0 4px;line-height:1.15;overflow-wrap:anywhere}
.ip-kpi-n{font-size:12.5px}
.ip-basis{font-size:12.5px;line-height:1.5;margin:10px 0 0}
.ip-bars-top{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.ip-seg{display:inline-flex;border:1px solid var(--border);border-radius:10px;padding:3px;gap:2px}
.ip-seg-b{border:0;background:transparent;color:var(--text-muted);font:inherit;font-size:12px;font-weight:700;padding:5px 12px;border-radius:7px;cursor:pointer}
.ip-seg-b[aria-pressed=true]{background:var(--text-primary);color:var(--bg-panel)}
.ip-grid-bars{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:12px}
.ip-bars-h{display:flex;justify-content:space-between;gap:8px;align-items:baseline;margin-bottom:8px}
.ip-bars-h h4{margin:0}
.ip-bar{margin-top:9px}
.ip-bar-l{display:flex;justify-content:space-between;font-size:12.5px}
.ip-bar-t{height:6px;border-radius:999px;background:color-mix(in srgb,var(--text-primary) 10%,transparent);margin-top:3px;overflow:hidden}
.ip-bar-f{height:100%;border-radius:999px;background:var(--accent)}
.ip-nodata{font-size:13px;margin:0}
.ip-table-wrap{padding:0;overflow-x:auto}
.ip-table{width:100%;border-collapse:collapse;font-size:13.5px}
.ip-table th{text-align:left;font-weight:600;padding:11px 14px;border-bottom:1px solid var(--border);white-space:nowrap}
.ip-table td{padding:11px 14px;border-bottom:1px solid var(--border);vertical-align:top;line-height:1.4}
.ip-table tr:last-child td{border-bottom:0}
.ip-kind{font-size:11.5px;font-weight:400}
.ip-gtm{border:1px solid var(--border);border-radius:18px;background:var(--bg-panel);overflow:hidden;position:sticky;top:12px;max-height:calc(100vh - 24px);overflow-y:auto}
.ip-gtm-top{display:flex;justify-content:space-between;gap:8px;padding:16px 16px 10px}
.ip-gtm-top h3{margin:2px 0 0;font-size:16px}
.ip-x{border:1px solid var(--border);background:transparent;color:var(--text-primary);border-radius:8px;width:28px;height:28px;cursor:pointer;font:inherit}
.ip-gtm-tabs{display:flex;border-bottom:1px solid var(--border);margin:0 16px}
.ip-gtm-tab{flex:1;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--text-muted);font:inherit;font-size:13px;font-weight:600;padding:9px 4px;cursor:pointer}
.ip-gtm-tab[aria-selected=true]{color:var(--text-primary);border-bottom-color:var(--accent)}
.ip-pad{padding:14px 16px 18px;font-size:14px;line-height:1.55}
.ip-pad ul{padding-left:18px;margin:6px 0}
.ip-usp{display:flex;gap:10px;margin-top:10px;border:1px solid var(--border);border-radius:12px;padding:11px 13px}
.ip-scene{flex-direction:column;gap:4px}
.ip-lp-h{margin:8px 0 4px;font-size:18px;line-height:1.3}
.ip-cta{display:inline-block;margin-top:10px;background:var(--accent);color:#fff;border-radius:10px;padding:9px 16px;font-weight:700;font-size:13.5px}
.ip-stack{display:flex;flex-direction:column;gap:12px}
.ip-redo{display:flex;justify-content:flex-end}
.ip-pending h3{margin:0 0 6px}
.ip-pending p{max-width:640px;line-height:1.55}
.ip-pc-thumb{margin-bottom:12px}
.ip-pc-name{margin:2px 0;font-size:20px}
.ip-pc-tag{font-style:italic;font-size:14px}
.ip-pc-who{font-size:14px;line-height:1.6;margin:10px 0 0}
.ip-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.ip-chips .ip-chip{cursor:default;padding:3px 10px;font-size:12px;color:var(--text-muted)}
.ip-headline{margin-top:14px;padding:10px 12px;border-radius:12px;background:color-mix(in srgb,var(--accent) 10%,transparent);font-size:15px;font-weight:600}
.ip-assume{border-color:color-mix(in srgb,#f59e0b 55%,var(--border))}
.ip-wide{grid-column:1/-1;display:flex;flex-direction:column;gap:18px;min-width:0;order:1}
.ip-dash-read{grid-template-columns:minmax(0,1fr)}
.ip-dash-read .ip-sel{position:static;flex-direction:row;flex-wrap:wrap}
.ip-dash-read .ip-sel>.ip-cap{width:100%}
@media(max-width:1180px){.ip-dash,.ip-dash-solo{grid-template-columns:1fr}.ip-sel{position:static;flex-direction:row;flex-wrap:wrap}.ip-sel>.ip-cap{width:100%}.ip-sel-i{min-width:180px}.ip-gtm{position:static;max-height:none}}
/* The Profile View is drawn like the report under it: cream paper, black outlines, hard shadows. The theme variables are redefined here, so every panel inside follows. */
.ip-dash,.ip-dash-solo,.ip-dash-read{--bg-panel:#fff;--border:#121212;--text-primary:#121212;--text-muted:#5a5650;--accent:#c8102e;--red-400:#c8102e;grid-template-columns:minmax(0,1fr);background:#fdf3df;color:#121212;border:3px solid #121212;padding:clamp(12px,2.5vw,28px);font-family:var(--pa-body),system-ui,sans-serif}
.ip-dash .ip-sel{position:static;flex-direction:row;flex-wrap:wrap}
.ip-dash .ip-sel>.ip-cap{width:100%}
.ip-dash .ip-sel-i{min-width:200px;max-width:340px}
.ip-dash .ip-card,.ip-dash .ip-sel-i,.ip-dash .ip-gtm,.ip-dash .ip-views{border:3px solid #121212;border-radius:0;box-shadow:4px 4px 0 #121212}
.ip-dash .ip-sel-i[aria-current=true]{background:#f7d117}
.ip-dash .ip-sel-i[aria-current=true] .ip-muted,.ip-dash .ip-sel-i[aria-current=true] .ip-cap{color:#121212}
.ip-dash .ip-h2{font-family:var(--pa-display),Impact,sans-serif;font-weight:400;text-transform:uppercase;line-height:1.15}
.ip-dash .ip-views{background:#fff}
.ip-dash .ip-vtab,.ip-dash .ip-seg,.ip-dash .ip-seg-b{border-radius:0}
.ip-dash .ip-vtab[aria-selected=true]{background:#121212;color:#fff;box-shadow:none}
.ip-dash .ip-ghost,.ip-dash .ip-btn{border-radius:0}
.ip-dash .ip-gtm{position:static;max-height:none}
.ip-dash .ip-tile,.ip-dash .ip-usp,.ip-dash .ip-headline{border:2px solid #121212;border-radius:0}
.ip-dash .ip-headline{background:#f7d117}
.ip-dash .ip-estimate,.ip-dash .ip-assume{background:#fff3b8;border:3px solid #121212;border-radius:0}
.ip-dash .ip-sec{display:inline-block;align-self:flex-start;background:#121212;color:#fff;padding:6px 10px;font-weight:700}
.ip-dash .ip-bar-t{height:12px;border:2px solid #121212;border-radius:0;background:#fff}
.ip-dash .ip-bar-f{border-radius:0;background:#1f9d55}
.ip-dash .ip-table th{background:#121212;color:#fff}
.ip-dash .irp{border:0;padding:0}
.ip-dash .ip-pc-thumb{max-width:520px;margin-left:auto;margin-right:auto}

/* The Q&A agent: layered glass over ambient light. Three depths (the card, the two panes on it, the pieces on the panes), lit by soft
   colour from the chosen accent. Built from the theme's own colours, so it works in light and dark. */
.ip-card.ip-qa{position:relative;isolation:isolate;overflow:hidden;padding:22px;border-radius:28px;border-color:color-mix(in srgb,var(--accent) 28%,var(--border));background:radial-gradient(90% 70% at 50% 115%,color-mix(in srgb,var(--accent) 20%,transparent),transparent 70%),var(--bg-panel);box-shadow:0 30px 70px -40px color-mix(in srgb,var(--accent) 70%,transparent)}
.ip-qa::before,.ip-qa::after{content:"";position:absolute;z-index:-1;border-radius:50%;filter:blur(70px);pointer-events:none;animation:ip-drift 18s ease-in-out infinite alternate}
.ip-qa::before{width:460px;height:460px;top:-170px;left:-120px;background:color-mix(in srgb,var(--accent) 55%,transparent)}
.ip-qa::after{width:420px;height:420px;right:-130px;top:22%;background:color-mix(in srgb,#6366f1 45%,transparent);animation-delay:-9s}
@keyframes ip-drift{to{transform:translate(60px,45px) scale(1.12)}}
@media (prefers-reduced-motion:reduce){.ip-qa::before,.ip-qa::after{animation:none}}
.ip-qa .ip-qa-main,.ip-qa .ip-draft{padding:18px;border-radius:22px;border:1px solid color-mix(in srgb,var(--text-primary) 12%,transparent);background:linear-gradient(160deg,color-mix(in srgb,var(--text-primary) 8%,transparent),color-mix(in srgb,var(--text-primary) 2%,transparent) 45%),color-mix(in srgb,var(--bg-panel) 45%,transparent);-webkit-backdrop-filter:blur(22px) saturate(150%);backdrop-filter:blur(22px) saturate(150%);box-shadow:inset 0 1px 0 color-mix(in srgb,#fff 18%,transparent),0 20px 45px -28px rgba(0,0,0,.55)}
.ip-qa .ip-thread,.ip-qa .ip-prompt,.ip-qa .ip-mini,.ip-qa .ip-ask textarea{border-color:color-mix(in srgb,var(--text-primary) 11%,transparent);background:color-mix(in srgb,var(--bg-panel) 55%,transparent);box-shadow:inset 0 1px 0 color-mix(in srgb,#fff 12%,transparent),0 10px 24px -20px rgba(0,0,0,.6)}
.ip-qa .ip-thread{border-radius:18px;background:linear-gradient(135deg,color-mix(in srgb,var(--accent) 14%,transparent),transparent 65%),color-mix(in srgb,var(--bg-panel) 55%,transparent)}
.ip-qa .ip-prompt,.ip-qa .ip-mini{border-radius:14px}
.ip-qa .ip-ask textarea{border-radius:14px}
.ip-qa .ip-ask textarea:focus{border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 25%,transparent),0 0 28px -6px color-mix(in srgb,var(--accent) 60%,transparent)}
.ip-qa .ip-bot{box-shadow:0 0 0 4px color-mix(in srgb,var(--accent) 18%,transparent),0 0 24px color-mix(in srgb,var(--accent) 65%,transparent)}
.ip-qa .ip-dot{box-shadow:0 0 0 3px color-mix(in srgb,#22c55e 25%,transparent),0 0 14px #22c55e}
.ip-qa .ip-chip:not(.ip-chip-hot){border-color:color-mix(in srgb,var(--text-primary) 14%,transparent);background:color-mix(in srgb,var(--text-primary) 6%,transparent)}
.ip-qa .ip-chip-hot{box-shadow:0 0 20px -6px #f6c453}
.ip-qa .ip-btn{border-color:color-mix(in srgb,var(--accent) 55%,transparent);border-radius:14px;background:color-mix(in srgb,var(--accent) 18%,transparent);box-shadow:inset 0 1px 0 color-mix(in srgb,#fff 18%,transparent),0 0 26px -10px var(--accent)}
`;
