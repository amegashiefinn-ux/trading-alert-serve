const express = require('express');
const app = express();
const PORT = process.env.PORT || 3000;

const NTFY_TOPIC = process.env.NTFY_TOPIC || 'trading-alerts-finn';
const CHECK_INTERVAL_MS = (parseInt(process.env.CHECK_INTERVAL_MIN) || 5) * 60 * 1000;

const PAIRS = {
  EURUSD: {
    name: 'EUR/USD',
    supports: [1.0950, 1.1300, 1.1480],
    resistances: [1.1600, 1.1795, 1.2100],
    dec: 5,
    threshold: 0.003
  },
  XMRUSD: {
    name: 'XMR/USD',
    supports: [272, 312, 339],
    resistances: [372, 473, 513],
    dec: 2,
    threshold: 0.015
  }
};

// ── Price fetchers ──────────────────────────────────────────────
async function fetchEURUSD() {
  const res = await fetch(
    'https://query1.finance.yahoo.com/v8/finance/chart/EURUSD=X?interval=1m&range=1d',
    { headers: { 'User-Agent': 'Mozilla/5.0' } }
  );
  const data = await res.json();
  return data.chart.result[0].meta.regularMarketPrice;
}

async function fetchXMR() {
  const res = await fetch(
    'https://api.coingecko.com/api/v3/simple/price?ids=monero&vs_currencies=usd'
  );
  const data = await res.json();
  return data.monero.usd;
}

// ── Signal analysis ─────────────────────────────────────────────
function getSignal(price, cfg) {
  let closestSupport = null, minDS = Infinity;
  for (const s of cfg.supports) {
    const d = Math.abs(price - s) / price;
    if (d < minDS) { minDS = d; closestSupport = s; }
  }

  let closestResistance = null, minDR = Infinity;
  for (const r of cfg.resistances) {
    const d = Math.abs(price - r) / price;
    if (d < minDR) { minDR = d; closestResistance = r; }
  }

  if (price >= closestSupport && minDS < cfg.threshold) {
    const sl = closestSupport * (1 - cfg.threshold * 0.5);
    const tp1 = closestResistance;
    const rr = ((tp1 - price) / (price - sl)).toFixed(1);
    return { type: 'LONG', entry: price, sl, tp1, rr, level: closestSupport, dist: (minDS * 100).toFixed(2) };
  }

  if (price <= closestResistance && minDR < cfg.threshold) {
    const sl = closestResistance * (1 + cfg.threshold * 0.5);
    const tp1 = closestSupport;
    const rr = ((price - tp1) / (sl - price)).toFixed(1);
    return { type: 'SHORT', entry: price, sl, tp1, rr, level: closestResistance, dist: (minDR * 100).toFixed(2) };
  }

  return null;
}

// ── ntfy.sh notification ────────────────────────────────────────
async function sendAlert(name, price, sig, dec) {
  const emoji = sig.type === 'LONG' ? '📈' : '📉';
  const body =
    `Entry:  ${price.toFixed(dec)}\n` +
    `TP:     ${sig.tp1.toFixed(dec)}\n` +
    `SL:     ${sig.sl.toFixed(dec)}\n` +
    `R/R:    1:${sig.rr}\n` +
    `Level:  ${sig.level.toFixed(dec)} (${sig.dist}% entfernt)`;

  await fetch(`https://ntfy.sh/${NTFY_TOPIC}`, {
    method: 'POST',
    headers: {
      'Title': `${emoji} ${sig.type} Signal — ${name}`,
      'Priority': 'high',
      'Tags': sig.type === 'LONG' ? 'chart_with_upwards_trend' : 'chart_with_downwards_trend'
    },
    body
  });
  console.log(`[ALERT] ${name} ${sig.type} @ ${price.toFixed(dec)}`);
}

// ── Main analysis loop ─────────────────────────────────────────
let latestData = null;
const lastAlertTime = {};

async function runAnalysis() {
  try {
    const [eurPrice, xmrPrice] = await Promise.all([fetchEURUSD(), fetchXMR()]);
    const prices = { EURUSD: eurPrice, XMRUSD: xmrPrice };
    const signals = {};
    const now = Date.now();
    const COOLDOWN = 60 * 60 * 1000; // 1 hour between same-pair alerts

    for (const [sym, cfg] of Object.entries(PAIRS)) {
      const sig = getSignal(prices[sym], cfg);
      signals[sym] = sig;
      if (sig && (!lastAlertTime[sym] || now - lastAlertTime[sym] > COOLDOWN)) {
        lastAlertTime[sym] = now;
        await sendAlert(cfg.name, prices[sym], sig, cfg.dec);
      }
    }

    latestData = { prices, signals, timestamp: new Date().toISOString() };
    console.log(`[${new Date().toISOString()}] EUR/USD: ${eurPrice.toFixed(5)} | XMR: ${xmrPrice.toFixed(2)}`);
    return latestData;
  } catch (err) {
    console.error('Analysis error:', err.message);
    return null;
  }
}

// ── Routes ─────────────────────────────────────────────────────
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  next();
});

app.get('/', (req, res) => {
  res.json({
    status: 'running',
    ntfy_topic: NTFY_TOPIC,
    check_interval: `${CHECK_INTERVAL_MS / 60000} minutes`,
    latest: latestData
  });
});

app.get('/prices', async (req, res) => {
  try {
    const [eur, xmr] = await Promise.all([fetchEURUSD(), fetchXMR()]);
    res.json({ EURUSD: eur, XMRUSD: xmr, timestamp: new Date().toISOString() });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/analyze', async (req, res) => {
  const data = await runAnalysis();
  res.json(data || { error: 'Analysis failed' });
});

// ── Start ──────────────────────────────────────────────────────
runAnalysis();
setInterval(runAnalysis, CHECK_INTERVAL_MS);

app.listen(PORT, () => {
  console.log(`Trading Alert Server running on port ${PORT}`);
  console.log(`ntfy topic: ${NTFY_TOPIC}`);
  console.log(`Check interval: ${CHECK_INTERVAL_MS / 60000} minutes`);
});
