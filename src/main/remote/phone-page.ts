// The phone remote page: one self-contained HTML document (no external
// assets), served with a nonce-based CSP. Big glanceable numbers and buttons
// sized for a thumb on the bars, in the CrankHog night palette (docs/BRAND.md).
// What it shows, and in what order, is the rider's layout (core/remote/layout.ts,
// Settings → Remote & mini-HUD). The CSP loads no fonts, so it uses the phone's
// own; the wordmark is outlined paths and needs none.
import { GEAR_COUNT } from '@core/control/gears'
import { DEFAULT_REMOTE_LAYOUT, type RemoteControl, type RemoteLayout, type RemoteTile } from '@core/remote/layout'
import { BRAND_COLORS, wordmarkSvg } from '@shared/brand'

export interface PhonePageOptions {
  nonce: string
  wsPath: string
  allowControl: boolean
  layout?: RemoteLayout
  /** The rider's units, for speed and distance. */
  speedUnit?: 'kmh' | 'mph'
  units?: 'metric' | 'imperial'
}

interface TileSpec {
  label: string
  unit: string
  /** The series colour on its label (power, heart rate, cadence), if it has one. */
  colour?: string
}

const tileSpecs = (speedUnit: string, distUnit: string): Record<RemoteTile, TileSpec> => ({
  power: { label: 'Power · 3 s', unit: 'W', colour: 'var(--power)' },
  hr: { label: 'Heart rate', unit: 'bpm', colour: 'var(--hr)' },
  cadence: { label: 'Cadence', unit: 'rpm', colour: 'var(--cad)' },
  interval: { label: 'Interval', unit: '' },
  elapsed: { label: 'Elapsed', unit: '' },
  speed: { label: 'Speed', unit: speedUnit },
  distance: { label: 'Distance', unit: distUnit },
  workoutLeft: { label: 'Workout left', unit: '' },
  np: { label: 'Normalized power', unit: 'W', colour: 'var(--power)' },
  load: { label: 'TSS', unit: '' },
  wbal: { label: 'W′ balance', unit: '%' },
})

// Small line icons (24 × 24, drawn with currentColor), so the page needs nothing from outside.
const icon = (paths: string) =>
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`
const ICONS = {
  pause: icon('<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>'),
  skip: icon('<path d="M5 5l10 7-10 7z"/><path d="M19 5v14"/>'),
  back: icon('<path d="M19 5L9 12l10 7z"/><path d="M5 5v14"/>'),
  extend: icon('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5"/><path d="M9 2h6"/>'),
  lap: icon('<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>'),
  mute: icon('<path d="M11 5L6 9H3v6h3l5 4z"/><path d="M22 9l-6 6"/><path d="M16 9l6 6"/>'),
}

const button = (cmd: object, cls: string, body: string, aria?: string) =>
  `<button data-cmd='${JSON.stringify(cmd)}' class="btn ${cls}"${aria ? ` aria-label="${aria}"` : ''}>${body}</button>`

function controlHtml(id: RemoteControl): string {
  switch (id) {
    case 'shift':
      return `<div class="shifter">
      ${button({ type: 'shift', direction: 'down' }, 'shift', '<span class="sign">−</span><span class="cap">Easier</span>', 'Shift easier')}
      <div class="gear"><div class="label">Gear</div><div class="num" id="gear">—</div><div class="ticks" id="ticks">${'<i></i>'.repeat(GEAR_COUNT)}</div><div class="hint" id="gearsub">Shift like a Click</div></div>
      ${button({ type: 'shift', direction: 'up' }, 'shift', '<span class="sign">+</span><span class="cap">Harder</span>', 'Shift harder')}
    </div>`
    case 'pause':
      return button({ type: 'togglePause' }, 'wide primary', `${ICONS.pause}<span id="pause">Pause</span>`)
    case 'intensity':
      return button({ type: 'intensity', deltaPct: -1 }, 'half', '−1 %') + button({ type: 'intensity', deltaPct: 1 }, 'half', '+1 %')
    case 'skip':
      return button({ type: 'skip' }, 'third', `${ICONS.skip}<span>Skip</span>`)
    case 'back':
      return button({ type: 'back' }, 'third', `${ICONS.back}<span>Back</span>`)
    case 'extend':
      return button({ type: 'extend', seconds: 30 }, 'third', `${ICONS.extend}<span>+30 s</span>`)
    case 'lap':
      return button({ type: 'lap' }, 'third', `${ICONS.lap}<span>Lap</span>`)
    case 'mute':
      return button({ type: 'muteCoach' }, 'third', `${ICONS.mute}<span>Mute</span>`)
  }
}

function tileHtml(id: RemoteTile, spec: TileSpec, hero: boolean): string {
  const dot = spec.colour ? `<i style="background:${spec.colour}"></i>` : ''
  const bar = id === 'interval' || (hero && id === 'power') ? `<div class="bar"><span id="${id}-bar"></span></div>` : ''
  return `<section class="tile${hero ? ' hero' : ''}" data-tile="${id}">
    <div class="label">${dot}${spec.label}</div>
    <div class="reading"><span class="value" id="${id}">—</span>${spec.unit ? `<span class="unit">${spec.unit}</span>` : ''}</div>
    <div class="sub" id="${id}-sub"></div>${bar}
  </section>`
}

export function phonePage(opts: PhonePageOptions): string {
  const layout = opts.layout ?? DEFAULT_REMOTE_LAYOUT
  const mph = opts.speedUnit === 'mph'
  const miles = opts.units === 'imperial'
  const specs = tileSpecs(mph ? 'mph' : 'km/h', miles ? 'mi' : 'km')
  const tiles = layout.tiles.map((id, i) => tileHtml(id, specs[id], i === 0)).join('\n')
  const controls = opts.allowControl
    ? layout.controls.length
      ? `<div class="controls">${layout.controls.map(controlHtml).join('\n')}</div>`
      : ''
    : `<p class="note">View only. Turn on Allow control on the Mac to use buttons.</p>`

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#111d36">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<title>CrankHog remote</title>
<style>
  :root { color-scheme: dark; --bg:#111d36; --bg2:#16264a; --panel:#182740; --panel2:#1f2f49; --line:rgba(189,204,222,.12); --ink:#eff4fa; --dim:#bdccde; --faint:#9aadc4; --accent:#77c3ff; --on-accent:#111d36; --power:#cf8020; --hr:#dc374f; --cad:#348dd7; --good:#6add88; --warn:#f2b84b; --r:18px; }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  html { background: var(--bg); }
  body { margin:0; min-height:100vh; color:var(--ink); font:16px ui-rounded, -apple-system, system-ui, sans-serif; touch-action: manipulation; -webkit-user-select:none; user-select:none;
    background: radial-gradient(120% 60% at 50% -10%, var(--bg2), var(--bg) 70%) fixed;
    padding: max(14px, env(safe-area-inset-top)) max(14px, env(safe-area-inset-right)) max(20px, env(safe-area-inset-bottom)) max(14px, env(safe-area-inset-left)); }
  header { display:flex; justify-content:space-between; align-items:center; gap:12px; margin-bottom:14px; }
  .brand { display:flex; align-items:center; gap:10px; min-width:0; } .brand svg { height:24px; width:auto; display:block; flex:none; }
  .ride { color:var(--dim); font-size:13px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .pill { flex:none; display:inline-flex; align-items:center; gap:7px; font-size:12px; font-weight:700; letter-spacing:.04em; color:var(--dim); background:var(--panel); border:1px solid var(--line); border-radius:999px; padding:6px 11px; }
  .pill i { width:8px; height:8px; border-radius:50%; background:var(--warn); }
  .pill.live i { background:var(--good); box-shadow:0 0 0 0 rgba(106,221,136,.6); animation: pulse 2s infinite; }
  @keyframes pulse { 70% { box-shadow:0 0 0 7px rgba(106,221,136,0); } 100% { box-shadow:0 0 0 0 rgba(106,221,136,0); } }
  @media (prefers-reduced-motion: reduce) { .pill.live i { animation:none; } .btn:active, .btn.hit { transform:none; } .bar span { transition:none; } }
  main { display:grid; gap:14px; }
  .tiles { display:grid; grid-template-columns: 1fr 1fr; gap:10px; }
  .tile { position:relative; overflow:hidden; background:linear-gradient(180deg, rgba(255,255,255,.035), rgba(255,255,255,0)), var(--panel); border:1px solid var(--line); border-radius:var(--r); padding:12px 14px 13px; min-width:0; }
  .tile.hero { grid-column: span 2; padding:16px 18px 18px; }
  .tile:last-child:nth-child(even) { grid-column: span 2; }
  .label { display:flex; align-items:center; gap:7px; font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:.1em; color:var(--faint); }
  .label i { display:inline-block; width:8px; height:8px; border-radius:50%; }
  .reading { display:flex; align-items:baseline; gap:5px; margin-top:4px; }
  .value { font-weight:800; font-variant-numeric: tabular-nums; font-size:38px; line-height:1; letter-spacing:-.02em; }
  .hero .value { font-size:84px; letter-spacing:-.04em; }
  .unit { font-size:14px; color:var(--dim); font-weight:600; }
  .hero .unit { font-size:20px; }
  .sub { font-size:13px; color:var(--dim); margin-top:6px; min-height:1.2em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .hero .sub:not(:empty) { display:inline-block; background:rgba(119,195,255,.12); color:var(--accent); border-radius:999px; padding:4px 10px; font-weight:700; }
  .bar { position:absolute; left:0; right:0; bottom:0; height:4px; background:rgba(255,255,255,.05); }
  .bar span { display:block; height:100%; width:0; background:var(--accent); border-radius:0 4px 4px 0; transition: width .5s linear; }
  .controls { display:flex; flex-wrap:wrap; gap:10px; }
  .btn { flex:1 1 calc(33.333% - 10px); min-height:64px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:4px; font:inherit; font-size:14px; font-weight:700; color:var(--ink); background:var(--panel2); border:1px solid var(--line); border-radius:16px; padding:10px 8px; transition: transform .08s, background .15s, opacity .2s; }
  .btn svg { opacity:.9; }
  .btn:active, .btn.hit { transform: scale(.96); background:#2a3c5a; }
  .btn.half { flex-basis: calc(50% - 10px); font-size:18px; }
  .btn.wide { flex-basis:100%; flex-direction:row; gap:10px; min-height:58px; font-size:18px; }
  .btn.primary { background:var(--accent); border-color:transparent; color:var(--on-accent); }
  .btn.primary:active, .btn.primary.hit { background:#9cd4ff; }
  .offline .btn { opacity:.45; }
  .shifter { flex-basis:100%; display:grid; grid-template-columns: 1fr 1.1fr 1fr; gap:10px; }
  .btn.shift { min-height:120px; border-radius:22px; background:linear-gradient(180deg, #24375a, var(--panel2)); }
  .btn.shift .sign { font-size:56px; font-weight:500; line-height:.9; }
  .btn.shift .cap { font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:.1em; color:var(--faint); }
  .gear { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:6px; background:var(--panel); border:1px solid var(--line); border-radius:22px; padding:10px 8px; text-align:center; }
  .gear .num { font-weight:800; font-size:44px; line-height:1; font-variant-numeric: tabular-nums; letter-spacing:-.02em; }
  .gear .hint { font-size:11px; color:var(--faint); line-height:1.25; }
  .ticks { display:flex; gap:2px; height:10px; align-items:flex-end; }
  .ticks i { width:3px; height:5px; border-radius:1px; background:rgba(255,255,255,.14); }
  .ticks i.on { background:var(--accent); height:10px; }
  .ticks.off { visibility:hidden; }
  .coach { font-size:15px; font-style:italic; color:var(--dim); min-height:1.4em; margin:0; padding:0 4px; }
  .note { color:var(--dim); text-align:center; font-size:14px; margin:4px 0 0; }
  @media (orientation: landscape) and (min-width: 640px) {
    main { grid-template-columns: 1.15fr 1fr; align-items:start; }
    .controls, .coach, .note { grid-column: 2; } .tiles { grid-row: 1 / span 3; }
    .hero .value { font-size:72px; }
  }
</style>
</head>
<body class="offline">
<header><div class="brand">${wordmarkSvg(BRAND_COLORS.chalk)}<span class="ride" id="ride">remote</span></div><div class="pill" id="status"><i></i><span id="statustext">Connecting</span></div></header>
<main>
<div class="tiles">
${tiles}
</div>
${controls}
${layout.coachLine ? '<p class="coach" id="coach"></p>' : ''}
</main>
<script nonce="${opts.nonce}">
(() => {
  const $ = (id) => document.getElementById(id);
  const set = (id, text) => { const el = $(id); if (el) el.textContent = text; };
  const fmt = (s) => { if (s == null) return '—'; s = Math.max(0, Math.round(s)); const h = Math.floor(s/3600), m = Math.floor(s%3600/60), x = s%60; return (h ? h + ':' + String(m).padStart(2,'0') : m) + ':' + String(x).padStart(2,'0'); };
  const MPH = ${mph}, MILES = ${miles}, GEARS = ${GEAR_COUNT}, LOAD_TILE = ${layout.tiles.includes('load')};
  let ws, retry = 0, seg = null, segTotal = 0;
  const status = (live, text) => { $('status').classList.toggle('live', live); set('statustext', text); document.body.classList.toggle('offline', !live); };
  const tiles = {
    power: (f) => [f.power3s ?? '—', f.trainer.targetW != null ? 'Target ' + f.trainer.targetW + ' W · ' + f.trainer.intensityPct + ' %' : (f.trainer.gradePct != null ? 'Grade ' + f.trainer.gradePct.toFixed(1) + ' %' : '')],
    hr: (f) => [f.hr ?? '—', ''],
    cadence: (f) => [f.cadence ?? '—', ''],
    interval: (f, r) => [r ? fmt(r.segmentRemainingS) : '—', r && r.segmentLabel ? r.segmentLabel + (r.nextLabel ? ' → ' + r.nextLabel : '') : ''],
    elapsed: (f, r) => [r ? fmt(r.movingS) : '—', r && r.tss != null && !LOAD_TILE ? 'TSS ' + Math.round(r.tss) + ' · ' + Math.round(r.kj) + ' kJ' : ''],
    speed: (f) => [f.speedKmh == null ? '—' : (MPH ? f.speedKmh / 1.609344 : f.speedKmh).toFixed(1), ''],
    distance: (f, r) => [r ? (r.distanceM / (MILES ? 1609.344 : 1000)).toFixed(2) : '—', ''],
    workoutLeft: (f, r) => [r && r.workoutRemainingS != null ? fmt(r.workoutRemainingS) : '—', ''],
    np: (f, r) => [r && r.np != null ? Math.round(r.np) : '—', ''],
    load: (f, r) => [r && r.tss != null ? Math.round(r.tss) : '—', r ? Math.round(r.kj) + ' kJ' : ''],
    wbal: (f, r) => [r && r.wbalPct != null ? Math.round(r.wbalPct) : '—', ''],
  };
  const bar = (id, frac) => { const el = $(id + '-bar'); if (el) el.style.width = (frac == null ? 0 : Math.max(0, Math.min(1, frac)) * 100) + '%'; };
  function render(d) {
    const f = d.frame, r = d.ride;
    for (const el of document.querySelectorAll('[data-tile]')) {
      const id = el.dataset.tile, fn = tiles[id]; if (!fn) continue;
      const [v, sub] = fn(f, r); set(id, v); set(id + '-sub', sub);
    }
    set('ride', r && r.name ? r.name : 'remote');
    // the interval's bar: how much of it has gone, from the most time left seen since it began
    const key = r ? r.segmentLabel + '|' + r.nextLabel : null;
    if (key !== seg) { seg = key; segTotal = 0; }
    if (r && r.segmentRemainingS != null) { segTotal = Math.max(segTotal, r.segmentRemainingS); bar('interval', segTotal ? 1 - r.segmentRemainingS / segTotal : 0); } else bar('interval', null);
    // the big power's bar: power against the target, full at 125 %
    bar('power', f.trainer.targetW && f.power3s != null ? f.power3s / f.trainer.targetW / 1.25 : null);
    if (r) set('coach', r.coachLine ? '“' + r.coachLine + '”' : '');
    if ($('gear')) {
      const g = f.trainer.gear, erg = f.trainer.mode === 'erg';
      set('gear', g != null ? g : erg ? 'ERG' : '—');
      set('gearsub', g != null ? 'of ' + GEARS : erg ? '+ and − change the target' : 'Shift like a Click');
      $('ticks').classList.toggle('off', g == null);
      $('ticks').querySelectorAll('i').forEach((t, i) => t.classList.toggle('on', g != null && i < g));
    }
    set('pause', r ? (r.state === 'waiting' ? 'Start now' : r.state === 'paused' ? 'Resume' : 'Pause') : 'Pause');
  }
  function connect() {
    ws = new WebSocket('ws://' + location.host + ${JSON.stringify(opts.wsPath)});
    ws.onopen = () => { retry = 0; status(true, 'Live'); };
    ws.onclose = () => { status(false, 'Reconnecting'); setTimeout(connect, Math.min(5000, 500 * ++retry)); };
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.type === 'reload') return location.reload();
      if (m.type === 'live') render(m.data);
    };
  }
  document.querySelectorAll('button[data-cmd]').forEach((b) => b.addEventListener('click', () => {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ cmd: JSON.parse(b.dataset.cmd) }));
    b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 120);
    if (navigator.vibrate) navigator.vibrate(12);
  }));
  connect();
})();
</script>
</body>
</html>`
}
