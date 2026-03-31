const express = require('express');
const app = express();
const PORT = process.env.PORT || 3000;

const NTFY_TOPIC = process.env.NTFY_TOPIC || 'trading-alerts-finn';
const CHECK_INTERVAL_MS = (parseInt(process.env.CHECK_INTERVAL_MIN) || 5) * 60 * 1000;

const PAIRS = {
  EURUSD: { name: 'EUR/USD', supports: [1.0950, 1.1300, 1.1480], resistances: [1.1600, 1.1795, 1.2100], dec: 5, threshold: 0.003 },
  XMRUSD: { name: 'XMR/USD', supports: [272, 312, 339], resistances: [372, 473, 513], dec: 2, threshold: 0.015 }
};

async function fetchPrices() {
  const [e, x] = await Promise.all([
    fetch('https://api.frankfurter.app/latest?from=EUR&to=USD').then(r => r.json()),
    fetch('https://api.coingecko.com/api/v3/simple/price?ids=monero&vs_currencies=usd').then(r => r.json())
  ]);
  return {
    EURUSD: e.rates.USD,
    XMRUSD: x.monero.usd
  };
}

function getSignal(price, cfg) {
  let cs = null, minDS = Infinity;
  for (const s of cfg.supports) { const d = Math.abs(price - s) / price; if (d < minDS) { minDS = d; cs = s; } }
  let cr = null, minDR = Infinity;
  for (const r of cfg.resistances) { const d = Math.abs(price - r) / price; if (d < minDR) { minDR = d; cr = r; } }
  if (price >= cs && minDS < cfg.threshold) {
    const sl = cs * (1 - cfg.threshold * 0.5), tp1 = cr;
    return { type: 'LONG', entry: price, sl, tp1, rr: ((tp1 - price) / (price - sl)).toFixed(1), level: cs, dist: (minDS * 100).toFixed(2) };
  }
  if (price <= cr && minDR < cfg.threshold) {
    const sl = cr * (1 + cfg.threshold * 0.5), tp1 = cs;
    return { type: 'SHORT', entry: price, sl, tp1, rr: ((price - tp1) / (sl - price)).toFixed(1), level: cr, dist: (minDR * 100).toFixed(2) };
  }
  return null;
}

let latestData = null;
const lastAlertTime = {};

async function runAnalysis() {
  try {
    const prices = await fetchPrices();
    const signals = {};
    const now = Date.now();
    const COOLDOWN = 60 * 60 * 1000;

    for (const [sym, cfg] of Object.entries(PAIRS)) {
      const sig = getSignal(prices[sym], cfg);
      signals[sym] = sig;
      if (sig && (!lastAlertTime[sym] || now - lastAlertTime[sym] > COOLDOWN)) {
        lastAlertTime[sym] = now;
        const emoji = sig.type === 'LONG' ? '📈' : '📉';
        await fetch(`https://ntfy.sh/${NTFY_TOPIC}`, {
          method: 'POST',
          headers: {
            'Title': `${emoji} ${sig.type} Signal — ${cfg.name}`,
            'Priority': 'high',
            'Tags': sig.type === 'LONG' ? 'chart_with_upwards_trend' : 'chart_with_downwards_trend'
          },
          body: `Entry: ${prices[sym].toFixed(cfg.dec)}\nTP: ${sig.tp1.toFixed(cfg.dec)}\nSL: ${sig.sl.toFixed(cfg.dec)}\nR/R: 1:${sig.rr}\nNähe Level: ${sig.dist}%`
        });
        console.log(`[ALERT] ${cfg.name} ${sig.type} @ ${prices[sym].toFixed(cfg.dec)}`);
      }
    }

    latestData = { prices, signals, timestamp: new Date().toISOString() };
    console.log(`[${new Date().toISOString()}] EUR/USD: ${prices.EURUSD.toFixed(5)} | XMR: ${prices.XMRUSD.toFixed(2)}`);
  } catch (err) {
    console.error('Analysis error:', err.message);
  }
}

// ── CORS ────────────────────────────────────────────────────────
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  next();
});

// ── API Routes ──────────────────────────────────────────────────
app.get('/prices', async (req, res) => {
  try { res.json(await fetchPrices()); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/analyze', async (req, res) => {
  await runAnalysis();
  res.json(latestData || { error: 'No data yet' });
});

app.get('/status', (req, res) => {
  res.json({ status: 'running', ntfy_topic: NTFY_TOPIC, interval: `${CHECK_INTERVAL_MS / 60000} min`, latest: latestData });
});

// ── Frontend ────────────────────────────────────────────────────
app.get('/', (req, res) => {
  const baseUrl = `${req.protocol}://${req.get('host')}`;
  res.send(`<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Trading Alerts">
<meta name="theme-color" content="#0f0f0f">
<title>Trading Alerts</title>
<style>
  :root {
    --bg: #0f0f0f; --bg2: #1a1a1a; --bg3: #242424;
    --text: #f0f0f0; --text2: #9a9a9a; --text3: #666;
    --green: #22c55e; --red: #ef4444; --amber: #f59e0b;
    --green-bg: rgba(34,197,94,.12); --red-bg: rgba(239,68,68,.12); --amber-bg: rgba(245,158,11,.12);
    --border: rgba(255,255,255,.08); --border2: rgba(255,255,255,.14);
    --radius: 12px; --radius-sm: 8px;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
  body { background: var(--bg); color: var(--text); font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif; min-height: 100vh; padding: 0; }
  .app { max-width: 480px; margin: 0 auto; padding: 16px 14px 40px; }
  .header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px; padding-top: 8px; }
  .header-title { font-size: 20px; font-weight: 600; letter-spacing: -.3px; }
  .status-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--green); display: inline-block; margin-right: 6px; animation: blink 2s infinite; }
  @keyframes blink { 0%,100%{opacity:1} 50%{opacity:.3} }
  .status-line { font-size: 11px; color: var(--text2); margin-top: 2px; display: flex; align-items: center; gap: 6px; }
  .icon-btn { background: var(--bg2); border: 0.5px solid var(--border2); border-radius: var(--radius-sm); width: 36px; height: 36px; display: flex; align-items: center; justify-content: center; cursor: pointer; font-size: 16px; color: var(--text2); }
  .pair-grid { display: grid; gap: 10px; margin-bottom: 14px; }
  .pair-card { background: var(--bg2); border: 0.5px solid var(--border); border-radius: var(--radius); padding: 14px 16px; transition: border-color .2s; }
  .pair-card.long { border-color: var(--green); }
  .pair-card.short { border-color: var(--red); }
  .pair-header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 10px; }
  .pair-name { font-size: 12px; color: var(--text2); margin-bottom: 2px; }
  .pair-price { font-size: 28px; font-weight: 600; letter-spacing: -.5px; }
  .badge { font-size: 11px; font-weight: 600; padding: 3px 10px; border-radius: 20px; }
  .badge-long { background: var(--green-bg); color: var(--green); }
  .badge-short { background: var(--red-bg); color: var(--red); }
  .badge-none { background: var(--bg3); color: var(--text2); }
  .setup-box { background: var(--bg3); border-radius: var(--radius-sm); padding: 10px 12px; margin: 10px 0; }
  .setup-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .setup-item-label { font-size: 10px; color: var(--text2); text-transform: uppercase; letter-spacing: .4px; margin-bottom: 2px; }
  .setup-item-val { font-size: 14px; font-weight: 600; }
  .setup-item-val.green { color: var(--green); }
  .setup-item-val.red { color: var(--red); }
  .setup-divider { height: 0.5px; background: var(--border); margin: 8px 0; }
  .near-label { font-size: 11px; color: var(--text2); }
  .levels { font-size: 11px; color: var(--text2); line-height: 2.2; }
  .level-chip { display: inline-block; padding: 1px 7px; border-radius: 8px; margin-right: 4px; font-size: 11px; background: var(--bg3); }
  .level-chip.near-r { background: var(--red-bg); color: var(--red); }
  .level-chip.near-s { background: var(--green-bg); color: var(--green); }
  .section { background: var(--bg2); border: 0.5px solid var(--border); border-radius: var(--radius); padding: 14px 16px; margin-bottom: 12px; }
  .section-title { font-size: 13px; font-weight: 600; margin-bottom: 10px; display: flex; justify-content: space-between; align-items: center; }
  .action-btn { background: var(--bg3); border: 0.5px solid var(--border2); border-radius: var(--radius-sm); padding: 6px 12px; font-size: 12px; color: var(--text); cursor: pointer; font-weight: 500; }
  .action-btn:active { opacity: .7; }
  .ai-text { font-size: 13px; line-height: 1.7; color: var(--text2); white-space: pre-wrap; }
  .log-item { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 0.5px solid var(--border); font-size: 12px; gap: 8px; }
  .log-item:last-child { border-bottom: none; }
  .log-detail { color: var(--text2); font-size: 11px; margin-top: 2px; }
  .refresh-spin { animation: spin .8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .ntfy-banner { background: var(--amber-bg); border: 0.5px solid var(--amber); border-radius: var(--radius-sm); padding: 10px 12px; font-size: 12px; color: var(--amber); margin-bottom: 12px; line-height: 1.6; display: flex; gap: 8px; align-items: flex-start; }
  .ntfy-icon { font-size: 18px; flex-shrink: 0; }
  #countdown { font-size: 11px; color: var(--text3); }
  .settings-panel { background: var(--bg2); border: 0.5px solid var(--border); border-radius: var(--radius); padding: 14px 16px; margin-bottom: 12px; display: none; }
  .settings-panel.open { display: block; }
  .input-label { font-size: 11px; color: var(--text2); margin-bottom: 4px; margin-top: 10px; }
  input[type=text], input[type=number] { width: 100%; background: var(--bg3); border: 0.5px solid var(--border2); border-radius: var(--radius-sm); padding: 8px 10px; font-size: 13px; color: var(--text); font-family: inherit; }
  .save-btn { margin-top: 10px; background: var(--green-bg); border: 0.5px solid var(--green); border-radius: var(--radius-sm); padding: 8px 14px; font-size: 13px; color: var(--green); cursor: pointer; font-weight: 600; width: 100%; }
  .pulse { animation: pulse 1.5s infinite; }
  @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:.4} }
</style>
</head>
<body>
<div class="app">

  <div class="header">
    <div>
      <div class="header-title">📊 Trading Alerts</div>
      <div class="status-line">
        <span><span class="status-dot"></span><span id="status-txt">Verbinde...</span></span>
        <span id="countdown"></span>
      </div>
    </div>
    <div style="display:flex;gap:8px;">
      <div class="icon-btn" onclick="toggleSettings()">⚙️</div>
      <div class="icon-btn" id="refresh-icon" onclick="runCheck()">↻</div>
    </div>
  </div>

  <div class="ntfy-banner">
    <span class="ntfy-icon">📱</span>
    <span>Handy-Alerts aktiv via <strong>ntfy</strong> → Topic: <strong>trading-alerts-finn</strong></span>
  </div>

  <div class="settings-panel" id="settings">
    <div style="font-size:13px;font-weight:600;margin-bottom:4px;">Einstellungen</div>
    <div class="input-label">Check-Interval (Minuten)</div>
    <input type="number" id="cfg-interval" value="2" min="1" max="60">
    <div class="input-label">ntfy Topic</div>
    <input type="text" id="cfg-ntfy" value="trading-alerts-finn">
    <button class="save-btn" onclick="saveSettings()">Speichern & neu starten</button>
  </div>

  <div class="pair-grid" id="pair-grid">
    <div class="pair-card"><div class="pair-name">EUR/USD</div><div class="pair-price pulse">—</div></div>
    <div class="pair-card"><div class="pair-name">XMR/USD</div><div class="pair-price pulse">—</div></div>
  </div>

  <div class="section">
    <div class="section-title">
      <span>KI-Analyse</span>
      <button class="action-btn" id="ai-btn" onclick="runAI()">↗ Analysieren</button>
    </div>
    <div class="ai-text" id="ai-out" style="color:var(--text2);font-size:12px;">Tippe auf "Analysieren" für eine aktuelle KI-Einschätzung beider Pairs.</div>
  </div>

  <div class="section" id="log-section" style="display:none;">
    <div class="section-title">Alert Log</div>
    <div id="alert-log"></div>
  </div>

  <div style="font-size:11px;color:var(--text3);text-align:center;margin-top:8px;line-height:1.8;">
    Server läuft 24/7 auf Railway · Alerts via ntfy.sh<br>
    ⚠️ Nur Paper Trading / Lernzwecke
  </div>
</div>

<script>
const BASE = '${baseUrl}';
const PAIRS = {
  EURUSD: { name:'EUR/USD', supports:[1.0950,1.1300,1.1480], resistances:[1.1600,1.1795,1.2100], dec:5, threshold:0.003 },
  XMRUSD: { name:'XMR/USD', supports:[272,312,339], resistances:[372,473,513], dec:2, threshold:0.015 }
};
let prices = {}, timerID = null, nextIn = 0, countdownID = null, settingsOpen = false;
const lastAlerts = {};

function toggleSettings() {
  settingsOpen = !settingsOpen;
  document.getElementById('settings').classList.toggle('open', settingsOpen);
}

function saveSettings() {
  restartTimer();
  toggleSettings();
}

function getSignal(price, c) {
  let cs=null,minDS=Infinity;
  for(const s of c.supports){const d=Math.abs(price-s)/price;if(d<minDS){minDS=d;cs=s;}}
  let cr=null,minDR=Infinity;
  for(const r of c.resistances){const d=Math.abs(price-r)/price;if(d<minDR){minDR=d;cr=r;}}
  if(price>=cs&&minDS<c.threshold){const sl=cs*(1-c.threshold*0.5),tp1=cr;return{type:'LONG',entry:price,sl,tp1,rr:((tp1-price)/(price-sl)).toFixed(1),level:cs,dist:(minDS*100).toFixed(2)};}
  if(price<=cr&&minDR<c.threshold){const sl=cr*(1+c.threshold*0.5),tp1=cs;return{type:'SHORT',entry:price,sl,tp1,rr:((price-tp1)/(sl-price)).toFixed(1),level:cr,dist:(minDR*100).toFixed(2)};}
  return null;
}

function renderCard(sym, price, sig) {
  const c = PAIRS[sym];
  const el = document.createElement('div');
  el.className = 'pair-card' + (sig ? (sig.type==='LONG'?' long':' short') : '');
  const setupHTML = sig ? \`
    <div class="setup-box">
      <div class="setup-grid">
        <div><div class="setup-item-label">Entry</div><div class="setup-item-val">\${price.toFixed(c.dec)}</div></div>
        <div><div class="setup-item-label">R/R</div><div class="setup-item-val">1:\${sig.rr}</div></div>
        <div><div class="setup-item-label">Stop Loss</div><div class="setup-item-val red">\${sig.sl.toFixed(c.dec)}</div></div>
        <div><div class="setup-item-label">Take Profit</div><div class="setup-item-val green">\${sig.tp1.toFixed(c.dec)}</div></div>
      </div>
      <div class="setup-divider"></div>
      <div class="near-label">\${sig.dist}% vom Level \${sig.level.toFixed(c.dec)}</div>
    </div>\` : '';
  const levHtml = (label, arr, type) => arr.map(v => {
    const near = Math.abs(v-price)/price < c.threshold;
    return \`<span class="level-chip \${near?(type==='r'?'near-r':'near-s'):''}">\${v}</span>\`;
  }).join('');
  el.innerHTML = \`
    <div class="pair-header">
      <div><div class="pair-name">\${c.name}</div><div class="pair-price">\${price.toFixed(c.dec)}</div></div>
      <span class="badge \${sig?(sig.type==='LONG'?'badge-long':'badge-short'):'badge-none'}">\${sig?(sig.type==='LONG'?'📈 LONG':'📉 SHORT'):'Kein Setup'}</span>
    </div>
    \${setupHTML}
    <div class="levels">
      <div>R: \${levHtml('R:', c.resistances,'r')}</div>
      <div>S: \${levHtml('S:', c.supports,'s')}</div>
    </div>\`;
  return el;
}

function playBeep(type) {
  try {
    const ctx = new (window.AudioContext||window.webkitAudioContext)();
    const osc=ctx.createOscillator(),g=ctx.createGain();
    osc.connect(g);g.connect(ctx.destination);
    osc.frequency.value=type==='LONG'?523:349;
    g.gain.setValueAtTime(0.3,ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001,ctx.currentTime+0.7);
    osc.start();osc.stop(ctx.currentTime+0.7);
  }catch(e){}
}

async function runCheck() {
  const icon = document.getElementById('refresh-icon');
  icon.classList.add('refresh-spin');
  try {
    const [eur, xmr] = await Promise.all([
      fetch('https://api.frankfurter.app/latest?from=EUR&to=USD').then(r=>r.json()),
      fetch('https://api.coingecko.com/api/v3/simple/price?ids=monero&vs_currencies=usd').then(r=>r.json())
    ]);
    prices = { EURUSD: eur.rates.USD, XMRUSD: xmr.monero.usd };
    const now = new Date();
    document.getElementById('status-txt').textContent = 'Update ' + now.toLocaleTimeString('de-DE');
    const grid = document.getElementById('pair-grid');
    grid.innerHTML = '';
    for(const [sym,c] of Object.entries(PAIRS)){
      const price = prices[sym];
      const sig = getSignal(price, c);
      grid.appendChild(renderCard(sym, price, sig));
      if(!sig) continue;
      const nowMs = Date.now();
      if(lastAlerts[sym] && nowMs-lastAlerts[sym] < 30*60*1000) continue;
      lastAlerts[sym] = nowMs;
      playBeep(sig.type);
      try {
        if(typeof Notification!=='undefined'&&Notification.permission==='granted'){
          new Notification(\`\${sig.type==='LONG'?'📈':'📉'} \${sig.type} — \${c.name}\`,{
            body:\`Entry \${price.toFixed(c.dec)} · TP \${sig.tp1.toFixed(c.dec)} · SL \${sig.sl.toFixed(c.dec)} · R/R 1:\${sig.rr}\`
          });
        }
      }catch(e){}
      const topic = document.getElementById('cfg-ntfy')?.value || 'trading-alerts-finn';
      fetch(\`https://ntfy.sh/\${topic}\`,{
        method:'POST',
        headers:{'Title':\`\${sig.type==='LONG'?'📈':'📉'} \${sig.type} — \${c.name}\`,'Priority':'high','Tags':sig.type==='LONG'?'chart_with_upwards_trend':'chart_with_downwards_trend'},
        body:\`Entry: \${price.toFixed(c.dec)}\\nTP: \${sig.tp1.toFixed(c.dec)}\\nSL: \${sig.sl.toFixed(c.dec)}\\nR/R: 1:\${sig.rr}\`
      }).catch(()=>{});
      addLog(sym, c, price, sig, now);
    }
  } catch(e) {
    document.getElementById('status-txt').textContent = 'Fehler: ' + e.message;
  }
  icon.classList.remove('refresh-spin');
}

function addLog(sym, c, price, sig, time) {
  const section = document.getElementById('log-section');
  const log = document.getElementById('alert-log');
  section.style.display = 'block';
  const el = document.createElement('div');
  el.className = 'log-item';
  el.innerHTML = \`
    <div>
      <div style="font-weight:600;">\${sig.type==='LONG'?'📈':'📉'} \${c.name} \${sig.type}</div>
      <div class="log-detail">Entry \${price.toFixed(c.dec)} · TP \${sig.tp1.toFixed(c.dec)} · SL \${sig.sl.toFixed(c.dec)} · 1:\${sig.rr}</div>
    </div>
    <div style="color:var(--text3);white-space:nowrap;font-size:11px;">\${time.toLocaleTimeString('de-DE')}</div>\`;
  log.prepend(el);
  if(log.children.length>15) log.removeChild(log.lastChild);
}

function startCountdown(mins) {
  let secs = mins * 60;
  if(countdownID) clearInterval(countdownID);
  countdownID = setInterval(() => {
    secs--;
    if(secs <= 0) { secs = mins * 60; runCheck(); }
    const m = Math.floor(secs/60), s = secs%60;
    document.getElementById('countdown').textContent = \`nächstes Update in \${m}:\${s.toString().padStart(2,'0')}\`;
  }, 1000);
}

function restartTimer() {
  const mins = parseInt(document.getElementById('cfg-interval')?.value) || 2;
  if(timerID) clearInterval(timerID);
  timerID = setInterval(runCheck, mins*60*1000);
  startCountdown(mins);
}

async function runAI() {
  if(!prices.EURUSD){document.getElementById('ai-out').textContent='Erst Refresh klicken.';return;}
  const btn = document.getElementById('ai-btn');
  btn.textContent = '⟳'; btn.disabled = true;
  const out = document.getElementById('ai-out');
  out.textContent = 'KI analysiert...';
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({
        model:'claude-sonnet-4-20250514',max_tokens:900,
        messages:[{role:'user',content:
          \`Du bist ein erfahrener Forex & Crypto Trader. Aktuelle Kurse:\\n\\nEUR/USD: \${prices.EURUSD?.toFixed(5)}\\nXMR/USD: \${prices.XMRUSD?.toFixed(2)}\\n\\nEUR/USD Key Levels — Supports: 1.0950 | 1.1300 | 1.1480 · Resistances: 1.1600 | 1.1795 | 1.2100\\nXMR Key Levels — Supports: 272 | 312 | 339 · Resistances: 372 | 473 | 513\\n\\nGib für JEDES Pair:\\n1. Marktlage (1-2 Sätze)\\n2. Ausblick 1-3 Tage\\n3. Trade-Setup (Entry, TP, SL, R/R) ODER "Kein Setup"\\n\\nMax 200 Wörter. Auf Deutsch.\`
        }]
      })
    });
    const d = await res.json();
    out.textContent = d.content?.[0]?.text || 'Keine Antwort.';
  }catch(e){out.textContent='Fehler: '+e.message;}
  btn.textContent='↗ Analysieren'; btn.disabled=false;
}

// Notification permission
if(typeof Notification!=='undefined'&&Notification.permission==='default'){
  Notification.requestPermission();
}

// Init
runCheck();
restartTimer();
</script>
</body>
</html>`);
});

// ── Start ───────────────────────────────────────────────────────
runAnalysis();
setInterval(runAnalysis, CHECK_INTERVAL_MS);

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Frontend: http://localhost:${PORT}`);
  console.log(`ntfy topic: ${NTFY_TOPIC}`);
});
