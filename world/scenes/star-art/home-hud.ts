// Keep the formal scene quiet. The standalone studies retain their original captions.
export const HOME_HUD = `
  :host { font-family:var(--font-atlas-sans),var(--font-atlas-serif),sans-serif; }
  :host, canvas { -webkit-user-select:none; user-select:none; -webkit-touch-callout:none; }
  :host([data-arriving]) :is(.top,.bottom,.instruction,#cursor) { opacity:0; pointer-events:none; }
  :host([data-instrument]) :is(.top,.bottom,.instruction,#cursor,#debug,.land-label) { display:none!important; }
  .land-label { position:absolute; z-index:4; transform:translate(-8px,-50%); color:#eed9b8; text-align:left; padding:10px 8px;
    font:500 13px/1.4 var(--font-atlas-sans),var(--font-atlas-serif),sans-serif; letter-spacing:.1em; text-shadow:0 0 8px #050507, 0 2px 4px #000; }
  .land-label::before { content:""; position:absolute; left:-10px; top:50%; width:12px; height:1px; background:#d6af78; }
  .land-label[data-placement="left"]::before { left:auto; right:-10px; }
  .land-label[data-placement="above"]::before { left:50%; top:auto; bottom:-10px; width:1px; height:12px; }
  .land-label[data-placement="below"]::before { left:50%; top:-10px; width:1px; height:12px; }
  .land-label:focus-visible,.land-label:hover { color:#fff1db; }
  .land-label[hidden] { display:none; }
  :host([data-state="finale"]) :is(.instruction,.center-label,#caption) { opacity:0; pointer-events:none; }
  .top { left:clamp(20px,3vw,46px); top:max(26px,env(safe-area-inset-top)); }
  .identity { font-size:11px; letter-spacing:.42em; color:#e0ded6; }
  .identity svg,.identity small,.edition,.center-label,#caption,.chapter,.instruction .line { display:none; }
  .instruction { bottom:11.5%; gap:9px; }
  #prompt { font-size:12px; letter-spacing:.24em; color:#d8d7cf; }
  #subprompt { font-size:11px; letter-spacing:.12em; color:#a0a3a3; text-align:center; line-height:1.7; }
  .bottom { justify-content:flex-end; bottom:max(17px,env(safe-area-inset-bottom)); right:clamp(20px,3vw,46px); }
  .control { min-height:40px; color:#a9adad; }
  #replay .hud-icon { width:1em; height:1em; margin-left:.55em; vertical-align:-.12em; overflow:visible; }
  :host([data-state="land"]) :is(.instruction,.top) { display:none; }
  :host([data-state="land"]) .bottom { bottom:max(14px,env(safe-area-inset-bottom)); }
  :host([data-state="transit"]) .top, :host([data-state="transit"]) .bottom { opacity:.55; }
  @media(max-width:600px) { .top { top:24px; } .instruction { bottom:15%; } #subprompt { max-width:90%; font-size:10px; } .bottom { bottom:max(11px,env(safe-area-inset-bottom)); } }
`;
