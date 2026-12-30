# FR-KING AURA — Animation CSS applied to this code

## What was done
- All animation/theme CSS is in ONE separate file: `src/animations.css`.
  The existing `src/styles.css` was not modified (your starfield
  background on #market-chart / #signal-generator is preserved).
- It is loaded after styles.css from `src/routes/__root.tsx`
  (one import + one stylesheet link).
- Small class hooks were added in `DashboardView.tsx` only:
  `signal-result` (+ `data-direction`), `signal-hero` /
  `signal-hero-buy` / `signal-hero-sell`, `direction-orb`,
  `signal-arrow-buy/sell`, `strike-price`, `scan-step`, `scan-check`,
  and an animated accuracy bar whose width comes from the displayed
  accuracy %. No signal, auth, or license logic was changed.

## Animations included
Aurora teal/aqua/violet/gold background drift, fade-up stagger
entrances, card hover lift + glow, chart accent line, generate-button
pulse + shine, generating scan line + step checkmark pop, signal
result reveal (CALL emerald glow / PUT rose glow), direction orb
ring, arrow float, strike-price flash, animated accuracy bar,
live-dot pulse, sidebar/bottom-nav glow, logo float, modal pop.
`prefers-reduced-motion` is respected.

## How to disable
Remove the `animationsCss` import and its stylesheet link in
`src/routes/__root.tsx` (one place), or delete `src/animations.css`.
Nothing else depends on it.

## IMPORTANT — signal engine note
This code copy still contains the OLD simulated signal engine
(`src/app/utils/marketSimulator.ts`). Animations only were applied,
as asked. It does NOT include the real multi-API signal engine
(OTCharts / Twelve Data / FCS / Yahoo fallback) built earlier —
that version, with the same animations already included, is
`fr_king_aura_real_signals.zip`. Use that zip if you want real
signals + animations together.

## Security note
The uploaded zip's `.env.example` contained real values (database,
API keys). It has been replaced with placeholder-only values in
this package. Rotate those credentials/keys, since the file was
shared in chat, and set real values only in Hostinger environment
variables.
