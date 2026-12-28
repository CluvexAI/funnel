// Cluvex AI Assistant: the look. Built on the app's own CSS variables so themes and accents keep working. Animations stop for people who
// ask their system for less motion.

export const ASSISTANT_CSS = `
.ca-grid{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:16px;align-items:stretch}
@media (max-width:980px){.ca-grid{grid-template-columns:minmax(0,1fr)}}
.ca-card{position:relative;display:flex;flex-direction:column;min-height:560px;max-height:calc(100vh - 150px);overflow:hidden;border:1px solid var(--border);border-radius:20px;color:var(--text-primary);
  background:radial-gradient(120% 70% at 50% 0%,color-mix(in srgb,var(--accent) 16%,transparent),transparent 62%),linear-gradient(var(--bg-panel),var(--bg-panel))}
.ca-card.compact{min-height:420px;max-height:560px}
.ca-card::before{content:"";position:absolute;inset:0;pointer-events:none;opacity:.5;
  background-image:linear-gradient(color-mix(in srgb,var(--accent) 7%,transparent) 1px,transparent 1px),linear-gradient(90deg,color-mix(in srgb,var(--accent) 7%,transparent) 1px,transparent 1px);
  background-size:34px 34px;mask-image:radial-gradient(80% 60% at 50% 30%,#000,transparent)}
.ca-card>*{position:relative}
.ca-head{display:flex;align-items:center;gap:10px;padding:12px 14px;flex-wrap:wrap}
.ca-spacer{flex:1}
.ca-pill{border:1px solid var(--border);background:transparent;color:var(--text-primary);border-radius:999px;font-size:12px;padding:6px 12px;cursor:pointer;font-family:inherit}
.ca-pill[aria-pressed="true"],.ca-pill[aria-current="true"]{background:color-mix(in srgb,var(--accent) 18%,transparent);border-color:var(--accent)}
.ca-seg{display:inline-flex;border:1px solid var(--border);border-radius:999px;padding:2px}
.ca-seg button{border:0;background:transparent;color:var(--text-muted);border-radius:999px;font-size:12px;padding:5px 11px;cursor:pointer;font-family:inherit}
.ca-seg button[aria-pressed="true"]{background:var(--accent);color:#fff}
.ca-body{flex:1;overflow-y:auto;padding:6px 18px 14px;display:flex;flex-direction:column;gap:10px}
.ca-hero{display:flex;flex-direction:column;align-items:center;text-align:center;padding-top:6px}
.ca-orb{position:relative;width:116px;height:116px;margin:4px 0 10px;display:grid;place-items:center}
.ca-orb i{position:absolute;inset:0;border-radius:50%;border:1.5px solid color-mix(in srgb,var(--accent) 55%,transparent)}
.ca-orb i:nth-child(1){animation:ca-spin 18s linear infinite;border-style:dashed}
.ca-orb i:nth-child(2){inset:12px;opacity:.6;animation:ca-spin 26s linear infinite reverse}
.ca-orb b{width:46px;height:46px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff,var(--accent) 45%,color-mix(in srgb,var(--accent) 35%,#000));box-shadow:0 0 34px color-mix(in srgb,var(--accent) 70%,transparent);animation:ca-pulse 3.2s ease-in-out infinite}
.ca-orb.live b{animation-duration:1.1s}
.ca-mini{width:30px;height:30px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff,var(--accent) 45%,color-mix(in srgb,var(--accent) 35%,#000));flex:none}
.ca-mini.live{box-shadow:0 0 0 4px color-mix(in srgb,var(--accent) 30%,transparent);animation:ca-pulse 1.1s ease-in-out infinite}
.ca-hello{font-family:Georgia,"Times New Roman",serif;font-size:30px;font-weight:700;margin:0}
.ca-intro{max-width:520px;margin:8px 0 14px;font-size:14px;line-height:1.55;color:var(--text-muted)}
.ca-stats{width:100%;max-width:520px;border:1px solid color-mix(in srgb,var(--accent) 35%,var(--border));border-radius:16px;padding:12px 14px;background:color-mix(in srgb,var(--accent) 7%,transparent);text-align:left}
.ca-kicker{font-size:10.5px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--text-muted)}
.ca-saved{display:flex;align-items:baseline;gap:8px;margin:4px 0 10px}
.ca-saved strong{font-family:Georgia,serif;font-size:30px;color:var(--accent)}
.ca-tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.ca-tile{border:1px solid var(--border);border-radius:12px;padding:8px 6px;text-align:center}
.ca-tile b{display:block;font-size:20px}
.ca-tile span{font-size:11px;color:var(--text-muted)}
.ca-try{width:100%;max-width:520px;margin-top:14px;text-align:left}
.ca-chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}
.ca-chip{border:1px dashed var(--border);background:transparent;color:var(--text-muted);border-radius:999px;font-size:12.5px;padding:6px 12px;cursor:pointer;font-family:inherit}
.ca-chip:hover{color:var(--text-primary);border-color:var(--accent)}
.ca-bubble{padding:9px 12px;border-radius:14px;font-size:14px;line-height:1.55;white-space:pre-wrap;border:1px solid var(--border)}
.ca-bubble[data-role="user"]{background:color-mix(in srgb,var(--accent) 16%,transparent)}
.ca-input{display:flex;gap:10px;align-items:center;padding:12px 14px;border-top:1px solid var(--border);background:color-mix(in srgb,var(--bg-panel) 85%,transparent)}
.ca-input textarea{flex:1;resize:none;border-radius:999px;border:1px solid var(--border);background:transparent;color:var(--text-primary);font:inherit;font-size:14px;padding:12px 18px;min-height:46px;box-sizing:border-box}
.ca-input textarea:focus{outline:none;border-color:var(--accent)}
.ca-mic{width:48px;height:48px;border-radius:50%;border:0;cursor:pointer;font-size:19px;background:var(--accent);color:#fff;flex:none}
.ca-mic[aria-pressed="true"]{animation:ca-pulse 1.1s ease-in-out infinite;box-shadow:0 0 0 6px color-mix(in srgb,var(--accent) 30%,transparent)}
.ca-send{border:0;border-radius:999px;padding:12px 18px;font-weight:700;font-size:13px;color:#fff;background:var(--accent);cursor:pointer;font-family:inherit}
.ca-send:disabled,.ca-mic:disabled{opacity:.5;cursor:default}
.ca-note{padding:0 18px 8px;font-size:13px}
.ca-tools{display:flex;flex-direction:column;border:1px solid var(--border);border-radius:20px;overflow:hidden;background:var(--bg-panel);color:var(--text-primary)}
.ca-tools-head{padding:16px 18px;background:linear-gradient(135deg,var(--accent),color-mix(in srgb,var(--accent) 55%,#000));color:#fff}
.ca-tools-head h2{margin:2px 0 4px;font-family:Georgia,serif;font-size:22px}
.ca-tools-head p{margin:0;font-size:12.5px;opacity:.85}
.ca-count{float:right;background:#facc15;color:#1f1300;border-radius:999px;font-size:11px;font-weight:800;padding:4px 10px}
.ca-tools-body{padding:12px;display:flex;flex-direction:column;gap:8px;overflow-y:auto;max-height:620px}
.ca-tool{display:flex;gap:10px;align-items:center;border:1px solid var(--border);border-radius:14px;padding:10px 12px;text-decoration:none;color:inherit}
a.ca-tool:hover{border-color:var(--accent)}
.ca-tool.locked{opacity:.72}
.ca-ico{width:38px;height:38px;border-radius:11px;border:1px solid var(--border);display:grid;place-items:center;font-size:18px;flex:none}
.ca-tool h3{margin:0;font-size:14px;display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.ca-step{font-size:9.5px;font-weight:800;letter-spacing:.06em;background:#facc15;color:#1f1300;border-radius:999px;padding:2px 7px}
.ca-tool p{margin:2px 0 0;font-size:12px;line-height:1.4;color:var(--text-muted)}
.ca-state{margin-left:auto;font-size:10px;font-weight:800;letter-spacing:.06em;color:var(--text-muted);flex:none}
.ca-state.open{color:var(--green-400,#22c55e)}
.ca-apps{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.ca-app{display:flex;gap:6px;align-items:center;border:1px solid var(--border);border-radius:10px;padding:6px 8px;font-size:12px;text-decoration:none;color:inherit;min-width:0}
.ca-app span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ca-app.locked{opacity:.55}
@keyframes ca-spin{to{transform:rotate(360deg)}}
@keyframes ca-pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.08)}}
@media (prefers-reduced-motion:reduce){.ca-orb i,.ca-orb b,.ca-mini.live,.ca-mic[aria-pressed="true"]{animation:none}}
`;
