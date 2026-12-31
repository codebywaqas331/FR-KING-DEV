# FR-KING Upgrade — Day-Trader Skill Useful Parts

Logic adapted (not copied) from the MIT-licensed **day-trader-skill**
pack by Jake Schincariol. That pack is for US stocks in Python/Claude;
only the ideas below were ported to TypeScript for this binary
CALL/PUT signal app. Broker/Alpaca, earnings analyst, Pelosi tracker
and SEC/news parts were NOT added (not relevant here).

## What this code copy already had
Next.js app, separate `src/animations.css`, loss-streak protection,
performance work (animated SVG background, WebP images), TradingView
chart, MySQL license/admin API, and a Twelve Data candles endpoint.
**Signals were still simulated** (random direction, fake 98%+
accuracy in `marketSimulator.ts`). That generation path is now
replaced — see below. The simulator file remains only for the timer
parser + notification sound.

## What was added
1. **Real-candle signal analysis** (`src/app/utils/traderTools.ts`):
   Generate now fetches up to 300 real 1-minute candles from
   `/api/public/market/candles` (Twelve Data, server key), drops the
   still-forming candle, and computes real RSI/MACD/Stochastic/MA vote.
   If data is missing/stale/insufficient, it shows an error and
   generates **no signal** — never a fake one.
2. **Scanner setups**: range breakout, oversold bounce, overbought
   rejection, trend pullback/flag. Setup name + reasons show on the
   result card. No setup or weak indicators = **NO TRADE — WAIT**.
3. **Backtest / honest odds (Time Machine adapted)**: the same rule is
   replayed over recent candles and settled at expiry. Result card
   shows e.g. "13W/15L of 28 similar setups (46% historical) — close
   to a coin flip". Confidence is 50–78% indicator agreement, **not**
   a win rate. Fake 98.6% / 92% / 89% / 87% stats were removed.
4. **Entry confirmation**: entry is the next minute boundary (at
   least 25s ahead), based on the last **closed** candle only.
5. **Risk manager**: daily signal limit (default 20), daily loss
   limit (5), max losses in a row (3) — PASS/BLOCK with reason before
   generating. Settings in **More → Risk Manager**; counters persist
   per day in localStorage and integrate with the existing
   loss-streak popup/cooldown (Continue Anyway still works).
6. **Alerts**: browser notification + vibration when a signal is
   ready and when a result is recorded, only after the user enables
   alerts in More → Risk Manager.

## Honest limits
- Candles come from Twelve Data (underlying forex pair). **OTC mode
  is not exact Quotex OTC price** unless an exact OTC feed
  (e.g. OTCharts paid plan) is wired server-side; the result card
  labels the source plainly. Weekend OTC will differ from the flat
  underlying market.
- Backtest is history, not a promise. Small samples say so.
- `TWELVE_DATA_API_KEY` must be set on the server, otherwise Generate
  shows "not configured" instead of a signal.

## Deploy (you do this)
1. Set env vars in Hostinger (names only): `MYSQL_HOST`, `MYSQL_PORT`,
   `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_SSL`,
   `MYSQL_SSL_REJECT_UNAUTHORIZED`, `ADMIN_PASSWORD`,
   `TWELVE_DATA_API_KEY` (optional `OTCHARTS_API_KEY` etc.).
2. Deploy this zip, `npm ci`, `npm run build`, `npm run start`.
3. Check `/api/public/health`, then Generate a Live signal and compare
   strike price with the chart.

## Security
The uploaded zip's `.env.example` contained real credential values and
a nested `Personal-assistant.zip`. Both were removed/replaced with
placeholders in this package, and a hardcoded built-in license key
(with personal contact details) was removed from the frontend —
license validity is server-only now; that key's users need normal
admin-issued licenses. **Rotate** the MySQL password, admin
password and API keys that were in that file.

---

# Roman Urdu summary
Day-trader skill ke useful hisse app mein laga diye hain: real
candles par signal (fake 98% accuracy khatam), scanner setups
(breakout/bounce/pullback), backtest ki honest odds result card par,
entry sirf closed candle par next minute boundary se, risk manager
(daily limits, More screen mein settings), aur alerts. Data na mile
to signal nahi banega, error ayega — fake signal kabhi nahi. OTC
abhi underlying pair par hai, exact Quotex OTC nahi; card par source
saaf likha ayega. Deploy tum khud Hostinger mein karna, env vars set
karke, phir health check. Purani zip mein asal passwords thay —
rotate kar lena.

## 6-step signal generation flow (added 2026-12-31)
Generate now analyses 6 points **in order**, each step doing its real
computation and finishing before the next starts — the checklist is
not a timer animation:
1. **Scanning Market Data** — fetches real candles, validates count
   (60+ closed), freshness (live market) and source.
2. **Analyzing Price Action** — 20-candle range position, 5-candle
   momentum, candle body/wick structure.
3. **Checking Market Trends** — EMA20/EMA50 alignment + 10-MA vote.
4. **Detecting Patterns** — scanner setup (breakout / oversold bounce
   / overbought rejection / trend pullback) + RSI/MACD/Stochastic.
5. **Backtesting Setups** — same rule replayed on recent candles,
   honest wins/losses.
6. **Finalizing Signal** — combines all steps into CALL / PUT /
   NO TRADE with entry at the next minute boundary; risk-manager
   PASS/BLOCK is checked here too.
Each completed step shows its real result under the step name
(e.g. "214 closed candles · Twelve Data", "13W/15L of 28 setups").
If any step fails (no data, stale market, risk block), that step is
marked with a red error, the flow stops, and **no signal is
generated** — never a fake fallback. A 300ms minimum display per
step keeps the checklist readable; total generation stays fast
(about 2 seconds typical, no old 6-second fake delay).

### Roman Urdu
Signal generate karte waqt pehle 6 points ek ek karke analyse hote
hain — market data scan, price action, trend, patterns, backtest —
phir akhri step mein signal banta hai. Har step apna asal kaam
karta hai, sirf animation nahi hai; step complete hone par us ka
result bhi likha ata hai. Agar kisi step par data na mile ya risk
limit block kare, to wahi step red error dikhata hai aur signal
nahi banta — fake signal kabhi nahi ayega.
