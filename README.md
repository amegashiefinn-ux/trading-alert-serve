# Trading Alert Server

24/7 Server für EUR/USD und XMR/USD Trading-Alerts via ntfy.sh.

## Setup in 5 Schritten

### 1. ntfy App auf dem Handy installieren
- iOS: https://apps.apple.com/app/ntfy/id1625396347
- Android: https://play.google.com/store/apps/details?id=io.heckel.ntfy
- Topic abonnieren: **trading-alerts-finn** (oder deinen eigenen Namen)

### 2. GitHub Repository erstellen
```bash
git init
git add .
git commit -m "Initial commit"
# Auf GitHub hochladen (neues Repo erstellen auf github.com)
git remote add origin https://github.com/DEIN-USERNAME/trading-alert-server.git
git push -u origin main
```

### 3. Railway Deployment
1. Gehe zu https://railway.app
2. "New Project" → "Deploy from GitHub repo"
3. Dein Repository auswählen
4. Railway erkennt Node.js automatisch und deployt

### 4. Environment Variables in Railway setzen
In Railway → dein Projekt → "Variables":
```
NTFY_TOPIC=trading-alerts-finn        # Dein ntfy Topic (frei wählbar)
CHECK_INTERVAL_MIN=5                   # Wie oft geprüft wird (Minuten)
PORT=3000                              # Railway setzt das automatisch
```

### 5. Server URL kopieren
Railway gibt dir eine URL wie: `https://trading-alert-server-production-xxxx.up.railway.app`
Diese URL in die Web-App eingeben unter "Einstellungen → Railway Server URL"

## API Endpoints

| Endpoint | Beschreibung |
|----------|--------------|
| `GET /` | Status & letztes Analysis-Ergebnis |
| `GET /prices` | Aktuelle Preise (CORS-frei, für Web-App) |
| `GET /analyze` | Analyse sofort triggern |

## Wie es funktioniert

Der Server prüft alle 5 Minuten:
- EUR/USD via Yahoo Finance (real-time)
- XMR via CoinGecko (real-time)
- Erkennt Long/Short Setups anhand von Support/Resistance Levels
- Schickt ntfy.sh Notification wenn Signal entdeckt (1h Cooldown pro Pair)

## Kosten
Railway hat einen kostenlosen Tier mit $5/Monat Credits — reicht für diesen Server locker.
