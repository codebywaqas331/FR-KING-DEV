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

## FIXES — live-test issues (2026-12-31)
Root cause of the stale strike: the freshness window allowed a latest
closed candle up to 5 minutes old, the server cached 1m candles for
60s, and candle order from the provider was trusted. Combined, a
strike minutes away from the chart could pass as "live".
1. Freshness: Live signals now reject data whose latest closed candle
   finished >150s ago (clear error, no signal). Server 1m cache cut
   to 15s; candles sorted + deduped server- and client-side; strike =
   latest closed candle close, with candle time + data age on the card.
2. Direction guard: CALL blocked (NO TRADE) in strong downtrend
   (EMA20<EMA50, MA consensus ≤2/10) with Stochastic >85; mirror PUT.
3. "98% Accuracy" / "High Accuracy" claims removed → "Real-Time
   Signals · Honest Backtest Odds". Performance/History fake rates
   replaced with tracked outcomes only.
4. Labels: Live Markets signal no longer tagged "Quotex OTC"; OTC
   shows "OTC · underlying data".
5. Expiry: sub-minute timers removed; 1/2/3/5 minutes, default 1.
   Countdown label shows entry wait vs expiry.
6. Outcome: after expiry the signal auto-settles WIN/LOSS/REFUND
   against real candles (history + loss-streak/risk counters);
   unavailable data = "result pending", never invented.
7. 6-step checklist verified in this code (pipeline states drive UI);
   AI Analysis nav now scrolls to the signal generator/checklist.

### Roman Urdu summary
Strike purani candle se aa rahi thi kyunke stale data 5 minute tak
allow tha aur cache 60 second ka tha. Ab data 150 second se purana ho
to signal nahi banega, strike latest closed candle ki hogi aur card
par data ki age bhi likhi ayegi. Ulti direction wala CALL/PUT guard
se NO TRADE ho jayega. 98% accuracy wala dawa hata diya hai. Expiry
ab kam se kam 1 minute hai. Expiry ke baad result khud WIN/LOSS
record hoga asal candles se.

### Deploy / GitHub note
The deployed hostingersite build is OLDER than this zip — deploy THIS
zip (set env vars in Hostinger yourself, build/start, check
/api/public/health, then generate a Live EUR/USD signal and compare
strike vs chart). GitHub repo codebywaqas331/FR-KING-DEV was not
publicly accessible from here (clone asked for credentials), so
nothing was pushed. To update the repo: upload this zip's contents
to the repo yourself, or add a collaborator / use a secure token
flow — never share password/token in chat.

## NO TRADE popup (2026-12-31)
- English: NO TRADE no longer shows the big result card. After the 6 steps, a small popup shows only "⏸ WAIT — NO TRADE", one short line (e.g. "No clear setup. Trade after 15 minutes."), and an OK button. The 15 minutes is guidance text only — no lock/cooldown; closing it (OK, backdrop tap, or Escape) returns to the generate screen and the user can generate again. CALL/PUT cards are unchanged.
- Roman Urdu: NO TRADE par ab bara result card nahi ayega. 6 steps ke baad sirf chota popup ayega: "⏸ WAIT — NO TRADE", ek short line "Trade after 15 minutes.", aur OK button. Ye sirf text guidance hai, koi lock nahi — OK dabane par wapas generate screen aa jayegi.

## AI Market + News Analysis (2026-12-31)
- English: Before a signal is finalized, the backend now analyses the
  whole market and checks economic news. Endpoint:
  GET /api/public/market-context?pair=EUR/USD&market=live — it reads a
  7-pair major basket (EUR/USD, GBP/USD, USD/JPY, AUD/USD, USD/CAD,
  USD/CHF, NZD/USD) from Twelve Data 5-minute candles (cached 120s,
  shared across users, to protect the free quota) and computes USD
  strength, risk mood, volatility level and trading session. News comes
  from the free ForexFactory weekly calendar (no key, cached 30 min);
  if it cannot be fetched, the result honestly says "news check
  unavailable" — events are never invented. Rules: high-impact news
  for the pair's currencies within 15 minutes before/after → NO TRADE
  popup "High-impact news soon. Trade after 15 minutes."; extreme
  volatility with a weak setup → NO TRADE; whole-market bias strongly
  against the direction → NO TRADE (weak confidence) or confidence
  reduced by 5. The check runs inside step 3 (Checking Market Trends)
  of the 6 steps, its result shows in the step detail and as a
  "Market: ..." line on the result card. Toggle: More → "AI Market +
  News Analysis" (ON by default). No new API key/env var needed.
  Limits: free calendar is a weekly file (times can shift), basket
  refresh costs up to 7 Twelve Data calls per 2 minutes when uncached,
  and context is a risk filter, not a guarantee.
- Roman Urdu: Signal finalize hone se pehle backend ab puri market
  analyse karta hai aur economic news check karta hai. 7 major pairs
  se USD strength, volatility aur session nikalta hai, aur
  ForexFactory calendar se high-impact news dekhta hai. Agar pair ki
  currency ki high-impact news 15 minute ke andar hai to NO TRADE
  popup ayega: "High-impact news soon. Trade after 15 minutes."
  News na mile to saaf likha ayega "news check unavailable", jhooti
  news kabhi nahi banegi. Ye option More screen mein "AI Market +
  News Analysis" toggle se band bhi ho sakta hai. Koi nayi API key
  nahi chahiye.

## CSS FIX PASS (2026-12-31)

- English: Full CSS audit + fix. Biggest find: `src/animations.css`
  was never imported in the Next.js layout, so no animations were
  loading at all — now imported after `styles.css` in
  `src/app/layout.tsx` (still a separate file; remove that one import
  to disable). Added proper viewport (`device-width`,
  `viewport-fit=cover`) so safe-area insets work. All `100vh` →
  `100dvh` (mobile browser chrome no longer cuts content). Bottom
  nav and page padding respect the iPhone home-indicator safe area.
  Tap targets raised to 40px+ (admin filters, close/eye buttons,
  tabs, FAQ, bottom nav, generate 48px). Inputs are 16px on mobile
  (no iOS auto-zoom). Smallest 7-8px labels bumped to 9px. Loss
  popup is now a mobile bottom sheet like the NO TRADE popup.
  Activation features go 4→2→1 columns on small phones. 360px
  layout tightened (status icons hide, padding shrinks). Mobile
  perf: no backdrop-blur anywhere on mobile, aurora background is
  one static layer on mobile, starfield drop-shadow filters removed,
  `background-attachment: fixed` removed. Global reduced-motion
  coverage added. Focus-visible outlines everywhere. ~530 lines of
  dead CSS removed (old chart toolbar/OHLC/canvas, old result ring,
  unused signal-hero/confidence hooks). Z-index scale defined
  (sidebar 20, bottom nav 30, modal 100, popups 120).
- Roman Urdu: Puri app ki CSS check karke fix kar di hai. Sab se
  bara masla ye tha ke animations.css app mein load hi nahi ho rahi
  thi — ab layout mein import kar di hai, file alag hi rakhi hai.
  Mobile par bottom nav ab home-indicator se takrayegi nahi, buttons
  ungli se asani se dabenge (40px+), input par tap karne se iPhone
  zoom nahi karega, choti 7-8px wali writing bari kar di hai, aur
  mobile par blur/extra animation band karke app halki kar di hai
  taake hang kam ho. Purani fazool CSS (~530 lines) hata di hai.
  Theme (teal/aqua/gold) aur saara function waisa hi hai.

## Unlimited signals (daily limit fix)

- "RISK BLOCK: Daily signal limit reached (20/20)" is gone. Max signals/day now defaults to **Unlimited** — signal count never blocks generation. Today's count is still shown in More → Risk Manager for stats.
- Existing users: settings saved with the old default (20) are migrated to Unlimited automatically on first load after deploy — a user stuck at 20/20 can generate again immediately, no settings change or cache clear needed.
- A limit can still be chosen in More → Risk Manager (20 / 50 / 100 per day); a chosen limit is kept and still blocks when reached.
- Other protections unchanged: daily loss limit, 3-losses-in-a-row popup/cooldown, high-impact news NO TRADE popup.
- Note: unlimited signals still use market-data API quota (Twelve Data free: 800 calls/day, cached/shared) — see setup guide.

Roman Urdu: Ab rozana signal ki koi limit nahi — 20/20 par block nahi hoga. Purane users ki setting khud Unlimited ho jayegi, kuch karne ki zaroorat nahi. Agar limit chahiye to More → Risk Manager mein 20/50/100 chun sakte ho. Loss wali protection (daily loss, 3 loss popup, news popup) waisi hi hai.
