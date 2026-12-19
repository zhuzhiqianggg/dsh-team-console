/* Read-only team console styles. All colors come from host --dsw-alias-* tokens. */
'use strict'

module.exports = `
.tc-page{display:flex;flex-direction:column;gap:16px;height:100%;box-sizing:border-box;padding:22px 26px;overflow:auto;color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5;background:var(--dsw-alias-bg-base)}
.tc-head{display:flex;align-items:flex-start;gap:10px;flex-wrap:wrap}
.tc-title{margin:0;font-size:16px;font-weight:600;letter-spacing:.01em}
.tc-sub{margin:3px 0 0;color:var(--dsw-alias-label-secondary);font-size:12px}
.tc-spacer{flex:1 1 auto}
.tc-muted{color:var(--dsw-alias-label-secondary)}
.tc-small{font-size:12px}
.tc-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px}
.tc-stack{display:flex;flex-direction:column;gap:12px;min-width:0}
.tc-section-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.tc-section-head h2{margin:0;font-size:15px}
.tc-team-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;align-items:stretch}
@media (max-width:1500px){.tc-team-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:900px){.tc-team-grid{grid-template-columns:1fr}}
.tc-team-card{appearance:none;text-align:left;display:flex;flex-direction:column;gap:8px;padding:12px 14px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);color:inherit;font:inherit;min-height:210px;height:100%;box-sizing:border-box}
.tc-team-card:hover{border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2)}
.tc-team-card:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.tc-team-card-head{display:flex;align-items:center;gap:8px;min-width:0}
.tc-team-card-name{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tc-team-desc{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;min-height:2.6em;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.tc-team-card-meta{display:flex;gap:10px;flex-wrap:wrap;color:var(--dsw-alias-label-secondary);font-size:11.5px}
.tc-team-card-actions{display:flex;align-items:center;gap:5px;margin-top:2px}
.tc-member-chips{display:flex;gap:3px;flex-wrap:wrap;min-height:22px}
.tc-team-recent{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--dsw-alias-label-secondary);border-top:1px solid var(--dsw-alias-border-l1);padding-top:5px}
.tc-avatar{width:26px;height:26px;border-radius:50%;display:inline-grid;place-items:center;flex:none;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.tc-inline{display:inline-flex;align-items:center;gap:6px}
.tc-badge{display:inline-flex;align-items:center;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;padding:1px 7px;font-size:11px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-1);white-space:nowrap}
.tc-badge--ok{color:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary)}
.tc-badge--warn{color:var(--dsw-alias-state-warn-primary);border-color:var(--dsw-alias-state-warn-primary)}
.tc-badge--danger{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
.tc-badge--accent{color:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}
.tc-button{appearance:none;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;padding:4px 9px;cursor:pointer}
.tc-button:hover{background:var(--dsw-alias-bg-layer-2)}
.tc-button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.tc-button:disabled{opacity:.45;cursor:not-allowed}
.tc-button--quiet{border-color:transparent;background:transparent;color:var(--dsw-alias-label-secondary);padding-inline:2px}
.tc-button--primary{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.tc-danger{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
.tc-row-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.tc-panel{border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);padding:12px 14px;min-width:0}
.tc-panel--tight{padding:10px 12px}
.tc-panel h3{margin:0 0 6px;font-size:13px}
.tc-kv{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:5px 14px}
.tc-kv-row{display:contents}
.tc-kv-key{color:var(--dsw-alias-label-secondary);font-size:12px}
.tc-kv-value{min-width:0;word-break:break-word}
.tc-member-strip{display:flex;gap:4px;flex-wrap:wrap}
.tc-member-chip{display:inline-flex;align-items:center;gap:5px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;padding:2px 7px;font-size:11.5px}
.tc-tabs{display:flex;gap:2px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.tc-tab{appearance:none;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12.5px;padding:7px 10px;cursor:pointer}
.tc-tab[aria-selected="true"]{color:var(--dsw-alias-label-primary);border-bottom-color:var(--dsw-alias-brand-primary)}
.tc-tab:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.tc-table{width:100%;border-collapse:collapse;font-size:12.5px}
.tc-table th{text-align:left;color:var(--dsw-alias-label-secondary);font-weight:500;padding:4px 6px;border-bottom:1px solid var(--dsw-alias-border-l1);white-space:nowrap}
.tc-table td{padding:6px;border-bottom:1px solid var(--dsw-alias-border-l1);vertical-align:top}
.tc-table tr:last-child td{border-bottom:0}
.tc-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.tc-metric{display:flex;flex-direction:column;gap:1px;padding:8px 9px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2);min-width:0}
.tc-metric-label{font-size:10.5px;color:var(--dsw-alias-label-secondary)}
.tc-metric-value{font-size:15px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tc-metric-sub{font-size:10.5px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tc-strip{display:flex;gap:4px;overflow-x:auto;padding:2px 0}
.tc-strip-cell{flex:0 0 auto;min-width:72px;max-width:150px;display:flex;flex-direction:column;gap:1px;border:1px solid var(--dsw-alias-border-l1);border-left-width:3px;border-radius:5px;padding:3px 6px;font-size:10.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tc-strip-cell b{font-size:10px;color:var(--dsw-alias-label-primary);font-weight:600}
.tc-strip-cell--ok{border-left-color:var(--dsw-alias-state-success-primary)}
.tc-strip-cell--danger{border-left-color:var(--dsw-alias-state-error-primary)}
.tc-strip-cell--warn{border-left-color:var(--dsw-alias-state-warn-primary)}
.tc-strip-cell--accent{border-left-color:var(--dsw-alias-brand-primary)}
.tc-strip-cell--idle{border-left-color:var(--dsw-alias-state-idle-primary)}
.tc-strip--empty{flex-wrap:wrap;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:5px 8px}
.tc-legend-item{display:inline-flex;align-items:center;gap:3px;font-size:10.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.tc-legend-dot{display:inline-block;width:7px;height:7px;border-radius:2px;border-left:3px solid var(--dsw-alias-state-idle-primary);background:var(--dsw-alias-bg-base)}
.tc-dag-wrap{overflow:auto;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2);padding:4px;cursor:grab;user-select:none;touch-action:none}
.tc-dag--dragging{cursor:grabbing}
.tc-dag-help{padding:9px 11px}
.tc-dag-list{display:flex;flex-direction:column;gap:7px}
.tc-dag-layer{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);padding:7px 9px}
.tc-dag-layer h4{margin:0 0 5px;font-size:11px;color:var(--dsw-alias-label-secondary);font-weight:500}
.tc-dag-row{display:grid;grid-template-columns:64px minmax(0,1fr) 90px auto;align-items:center;gap:7px;width:100%;border:0;border-top:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;text-align:left;padding:6px 2px;cursor:pointer}
.tc-dag-row:first-of-type{border-top:0}
.tc-dag-row:hover{background:var(--dsw-alias-bg-layer-2)}
.tc-dag-row-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tc-menu{position:relative;display:inline-block}
.tc-menu summary{list-style:none;cursor:pointer}
.tc-menu summary::-webkit-details-marker{display:none}
.tc-menu[open] summary{border-color:var(--dsw-alias-border-l2)}
.tc-menu > button{position:absolute;right:0;top:calc(100% + 3px);z-index:5;white-space:nowrap;box-shadow:0 6px 18px color-mix(in srgb,var(--dsw-alias-bg-base) 60%,transparent)}
.tc-dag{display:block;width:100%;height:auto;min-height:160px}
.tc-dag-node{fill:var(--dsw-alias-bg-layer-1);stroke:var(--dsw-alias-border-l2);stroke-width:1.5}
.tc-dag-node--done{stroke:var(--dsw-alias-state-success-primary)}
.tc-dag-node--running{stroke:var(--dsw-alias-brand-primary)}
.tc-dag-node--blocked,.tc-dag-node--pending{stroke:var(--dsw-alias-state-warn-primary)}
.tc-dag-node--failed{stroke:var(--dsw-alias-state-error-primary)}
.tc-dag-node--cancelled{stroke:var(--dsw-alias-state-idle-primary);stroke-dasharray:4 3}
.tc-dag-id{fill:var(--dsw-alias-label-secondary);font-size:10px;font-family:ui-monospace,monospace}
.tc-dag-title{fill:var(--dsw-alias-label-primary);font-size:10px}
.tc-dag-state{fill:var(--dsw-alias-label-secondary);font-size:9px}
.tc-dag-edge{fill:none;stroke:var(--dsw-alias-border-l2);stroke-width:1.6}
.tc-dag-edge--satisfied{stroke:var(--dsw-alias-state-success-primary);opacity:.75}
.tc-dag-edge--blocking{stroke:var(--dsw-alias-state-warn-primary)}
.tc-empty,.tc-error{padding:18px;border:1px dashed var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-1);display:flex;flex-direction:column;gap:5px}
.tc-empty-title{font-weight:600}
.tc-empty p,.tc-error p{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px}
.tc-error{border-style:solid;border-color:var(--dsw-alias-state-error-primary)}
.tc-error strong{color:var(--dsw-alias-state-error-primary)}
.tc-callout{padding:8px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:12px}
.tc-callout--warn{border-color:var(--dsw-alias-state-warn-primary);color:var(--dsw-alias-state-warn-primary)}
.tc-loading{padding:16px;color:var(--dsw-alias-label-secondary);font-size:12px}
.tc-run-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px}
.tc-pre{white-space:pre-wrap;margin:0;font-size:12.5px}
.tc-project-filter{min-width:150px;max-width:240px}
.tc-banner{padding:7px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:12px}
.tc-input{box-sizing:border-box;width:100%;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;padding:5px 7px}
.tc-input:focus{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-1px}
.tc-scroll-text{max-height:40vh;overflow:auto;resize:vertical}
.tc-field{display:flex;flex-direction:column;gap:3px;font-size:11.5px;color:var(--dsw-alias-label-secondary)}
.tc-check{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-primary)}
.tc-modal-backdrop{position:fixed;inset:0;z-index:80;display:grid;place-items:center;background:color-mix(in srgb,var(--dsw-alias-bg-base) 62%,transparent);animation:tc-fade 120ms ease-out}
.tc-modal{width:min(520px,calc(100vw - 28px));max-height:min(82vh,720px);overflow:auto;display:flex;flex-direction:column;gap:9px;padding:16px 18px;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-overlay);box-shadow:0 18px 50px color-mix(in srgb,var(--dsw-alias-bg-base) 60%,transparent);animation:tc-rise 160ms ease-out}
@keyframes tc-fade{from{opacity:0}to{opacity:1}}
@keyframes tc-rise{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}
.tc-modal h2{margin:0 0 2px;font-size:15px}
.tc-modal-actions{display:flex;justify-content:flex-end;gap:6px;margin-top:5px;padding-top:9px;border-top:1px solid var(--dsw-alias-border-l1)}
.tc-error-text{margin:0;color:var(--dsw-alias-state-error-primary);font-size:12px}
.tc-tab--active{color:var(--dsw-alias-label-primary);border-bottom-color:var(--dsw-alias-brand-primary)}
.tc-search{max-width:220px;margin-left:auto}
.tc-member-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:8px}
.tc-member-card{border:1px solid var(--dsw-alias-border-l1);border-radius:9px;background:var(--dsw-alias-bg-layer-1);padding:9px 11px}
.tc-member-card summary{display:flex;align-items:center;gap:6px;cursor:pointer;list-style:none}
.tc-member-card summary::-webkit-details-marker{display:none}
.tc-progress{position:relative;display:flex;align-items:center;height:16px;margin:7px 0 5px;border:1px solid var(--dsw-alias-border-l1);border-radius:5px;background:var(--dsw-alias-bg-base);overflow:hidden}
.tc-progress span{display:block;height:100%;background:var(--dsw-alias-brand-primary);opacity:.3}
.tc-progress em{position:absolute;inset:0;display:grid;place-items:center;font-size:10px;font-style:normal;color:var(--dsw-alias-label-secondary)}
.tc-member-counts{display:flex;gap:9px;flex-wrap:wrap;font-size:11px;color:var(--dsw-alias-label-secondary)}
.tc-member-detail{display:flex;flex-direction:column;gap:2px;margin-top:7px;padding-top:6px;border-top:1px solid var(--dsw-alias-border-l1);font-size:11px;color:var(--dsw-alias-label-secondary)}
.tc-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
.tc-command-bar{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.tc-command-bar summary{cursor:pointer;list-style:none;padding:5px 9px;font-size:11.5px;color:var(--dsw-alias-label-secondary)}
.tc-command-bar summary::-webkit-details-marker{display:none}
.tc-command-row{display:flex;gap:6px;align-items:center;padding:7px 9px;border-top:1px solid var(--dsw-alias-border-l1)}
.tc-filterbar{display:grid;grid-template-columns:minmax(150px,1fr) repeat(4,minmax(100px,150px));gap:6px;align-items:center}
@media (max-width:700px){.tc-filterbar{grid-template-columns:1fr 1fr}.tc-filterbar > :first-child{grid-column:1/-1}}
.tc-builder-members{display:flex;flex-direction:column;gap:6px}
.tc-builder-member{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);padding:6px 8px}
.tc-builder-member summary{display:flex;align-items:center;gap:7px;cursor:pointer;list-style:none;font-size:12px}
.tc-builder-member summary::-webkit-details-marker{display:none}
.tc-builder-member[open] summary{margin-bottom:7px;padding-bottom:5px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.tc-tool-group{display:flex;flex-direction:column;gap:3px;padding:4px 0;border-top:1px solid var(--dsw-alias-border-l1);font-size:11px;color:var(--dsw-alias-label-secondary)}
.tc-tool-group:first-of-type{border-top:0}
.tc-chip{display:inline-flex;align-items:center;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;padding:1px 6px;font-size:10.5px;color:var(--dsw-alias-label-secondary);cursor:pointer}
.tc-messages{display:flex;flex-direction:column;gap:6px}
.tc-message{border:1px solid var(--dsw-alias-border-l1);border-left:3px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-layer-1);padding:7px 9px;cursor:pointer}
.tc-message--unread{border-left-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2)}
.tc-message-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.tc-message p{margin:3px 0 0;font-size:12px;white-space:pre-wrap}
.tc-events{display:flex;flex-direction:column;gap:3px;margin-top:6px}
.tc-run-group{padding:4px 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-2);font-size:10.5px;color:var(--dsw-alias-label-secondary);font-family:ui-monospace,monospace}
.tc-event{display:grid;grid-template-columns:150px 130px 1fr;gap:6px;font-size:11.5px;border-bottom:1px solid var(--dsw-alias-border-l1);padding:3px 0}
.tc-chat{display:grid;grid-template-columns:150px minmax(0,1fr);gap:10px;align-items:start}
.tc-chat-members{display:flex;flex-direction:column;gap:4px;padding:8px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.tc-chat-members h3{margin:0 0 3px;font-size:12px}
.tc-chat-member{text-align:left;font-size:11.5px}
.tc-chat-main{display:flex;flex-direction:column;gap:7px;min-width:0}
.tc-chat-input{display:flex;flex-direction:column;gap:5px}
.tc-trigger-pop{display:flex;flex-direction:column;max-height:180px;overflow:auto;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-overlay);box-shadow:0 8px 20px color-mix(in srgb,var(--dsw-alias-bg-base) 55%,transparent);padding:3px}
.tc-trigger-item{text-align:left;border:0;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;padding:4px 6px;border-radius:5px;cursor:pointer}
.tc-trigger-item--active,.tc-trigger-item:hover{background:var(--dsw-alias-bg-layer-2)}
@media (max-width:700px){.tc-chat{grid-template-columns:1fr}.tc-member-cards{grid-template-columns:1fr}.tc-event{grid-template-columns:1fr}}

/* ===== prototype visual parity: app.css tokens/layout mapped to host aliases ===== */
.tc-page{max-width:1180px;margin:0 auto;padding:24px 20px 40px;gap:18px;font-size:14px;line-height:1.6;background:var(--dsw-alias-bg-base)}
.tc-frame-wrap{height:100%;min-height:0;background:var(--dsw-alias-bg-base)}
.tc-frame-error{max-width:640px;margin:48px auto;padding:24px;border:1px solid var(--dsw-alias-state-error-primary);border-radius:12px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:14px;line-height:1.7}
.tc-frame-error h2{margin:0 0 8px;font-size:18px;color:var(--dsw-alias-state-error-primary)}
.tc-frame-error p{margin:4px 0;color:var(--dsw-alias-label-secondary)}
.tc-head{gap:12px;align-items:center;padding-bottom:4px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.tc-brand-mark{width:32px;height:32px;display:grid;place-items:center;border-radius:9px;background:var(--dsw-alias-brand-primary);color:#fff;font-size:11px;font-weight:700;letter-spacing:.04em;flex:none}
.tc-title{font-size:24px;font-weight:650;letter-spacing:-.01em}
.tc-sub{margin-top:4px;color:var(--dsw-alias-label-secondary);font-size:12px}
.tc-section-head{padding-top:4px;margin-bottom:2px}
.tc-section-head h2{font-size:18px;font-weight:650;letter-spacing:-.01em}
.tc-team-grid{grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:14px}
.tc-team-card{padding:14px 16px;gap:10px;border-radius:10px;box-shadow:0 1px 2px color-mix(in srgb,var(--dsw-alias-bg-base) 8%,transparent),0 1px 3px color-mix(in srgb,var(--dsw-alias-bg-base) 8%,transparent);transition:box-shadow .15s,border-color .15s}
.tc-team-card:hover{box-shadow:0 6px 16px color-mix(in srgb,var(--dsw-alias-bg-base) 16%,transparent)}
.tc-team-card-actions{margin-top:auto;padding-top:2px}
.tc-team-recent{padding-top:7px}
.tc-panel{padding:16px 18px;border-radius:10px;box-shadow:0 1px 2px color-mix(in srgb,var(--dsw-alias-bg-base) 7%,transparent),0 1px 3px color-mix(in srgb,var(--dsw-alias-bg-base) 7%,transparent)}
.tc-panel--tight{padding:12px 14px}
.tc-button{min-height:32px;padding:5px 12px;border-radius:7px;font-size:12.5px;font-weight:550;box-shadow:none}
.tc-button--primary{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base)}
.tc-button--primary:hover{background:var(--dsw-alias-brand-primary);opacity:.9}
.tc-button--quiet{min-height:28px;padding:3px 4px}
.tc-badge{min-height:22px;padding:1px 8px;font-weight:550;border-radius:999px}
.tc-empty,.tc-error{padding:24px;border-radius:10px;box-shadow:0 1px 2px color-mix(in srgb,var(--dsw-alias-bg-base) 7%,transparent)}
.tc-empty-title{font-size:15px}
.tc-tabs{margin-top:3px}
.tc-tab{padding:8px 12px;font-weight:550}
.tc-member-chip{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l1)}
.tc-team-card-meta{font-size:12px;gap:12px}
.tc-team-desc{font-size:12.5px}
.tc-kv-key,.tc-muted{font-size:12px}
.tc-table th{font-size:11.5px;text-transform:none;letter-spacing:0}
.tc-table td{font-size:12.5px}
.tc-filterbar{gap:8px}
.tc-input{min-height:32px;border-radius:7px}
.tc-modal{border-radius:14px;box-shadow:0 18px 48px color-mix(in srgb,var(--dsw-alias-bg-base) 42%,transparent)}
@media (max-width:900px){.tc-page{padding:16px 12px 28px}.tc-team-grid{grid-template-columns:1fr}.tc-section-head h2{font-size:17px}}
@media (max-width:900px){.tc-page{padding:16px}.tc-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.tc-team-grid{grid-template-columns:1fr}.tc-table{display:block;overflow-x:auto}}
@media (max-width:600px){.tc-metrics{grid-template-columns:1fr}}
`
