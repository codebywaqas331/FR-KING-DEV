# Loss-streak protection

## What it does

- Each saved signal is tracked against a market entry price and an expiry price.
- CALL/BUY wins when expiry is higher; PUT/SELL wins when expiry is lower. Equal prices are a REFUND. NO_TRADE signals do not affect the streak.
- A win resets the streak and warning-seen marker. Refunds do not change either.
- Protection is enabled by default with a 3-loss threshold and a 30-minute optional pause. The user can choose 2/3/4/5 losses and a 15/30/60-minute pause in **More → Loss-streak protection**.
- At the threshold, the dashboard requires a choice: **Stop Trading** starts the selected pause, or **Continue Anyway — My Choice** records that choice and leaves generation available. The pause can be ended early.
- Settings, results, streaks, pause end time, and choices are stored per license in MySQL. The admin panel shows usernames, current streaks, and aggregate popup/stop/continue counts.

## Deployment

1. Back up the Hostinger MySQL database.
2. Run `database/migrations/2026-12-30-loss-streak-protection.sql` against the same database used by the app. It creates `user_loss_protection` and `user_signal_history`; it does not alter existing license or signal tables.
3. Configure `TWELVE_DATA_API_KEY` in the server environment and restart/redeploy the app. The key must remain server-side.
4. Deploy the application. Check the app’s database/API health and verify a signal appears in History with a settled result after its expiry.

The app settles due signals when the dashboard synchronizes (on open, every 15 seconds, and shortly after the current signal expiry). No cron job is required for the popup to appear when a user next opens the app.

## Price-source limitation

Settlement uses Twelve Data forex quotes and one-minute candle history, not Quotex’s execution feed or OTC-specific prices. OTC pair labels are mapped to the corresponding ordinary forex symbol. This is an estimate and can differ from the broker’s price, especially for OTC symbols and short expiries. A signal remains pending if the required market data is unavailable; the dashboard reports that condition rather than inventing a result. For signals settled after the app has been closed, one-minute candles may not reproduce the exact expiry tick.

## Checks

Run the focused rules and request-contract tests with:

```powershell
npm test -- src/app/utils/lossProtection.test.ts
npm run build
```

The tests cover loss threshold/repeat warnings, win/refund/no-trade streak behavior, cooldown gating and expiry, choice submission, and restoring state from the server sync response. A live Hostinger/MySQL deployment is still required to verify the migration and cross-device persistence end-to-end.
