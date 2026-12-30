# FR-KING AURA Performance Report (pre-Next.js baseline)

The bundle measurements below were captured before the Next.js migration and
are historical. Next.js changes asset URLs, caching, and build output; rerun
the performance checks before treating these measurements as current.

## Before / after build measurements

| Metric | Before | After | Change |
|---|---:|---:|---:|
| Main app chunk | 115.49 kB (28.90 kB gzip) | 55.21 kB (14.19 kB gzip) | -52.2% raw |
| Largest framework chunk | 379.38 kB (121.28 kB gzip) | 380.34 kB (121.64 kB gzip) | - |
| Main CSS | 103.74 kB (19.02 kB gzip) | 103.74 kB (19.01 kB gzip) | - |
| Animation CSS | not linked | 13.68 kB (3.31 kB gzip) | +13.68 kB |
| Logo | 1,069,412 bytes | 44,626 bytes WebP | -95.8% |
| Background poster | 1,783,264 bytes PNG | 104,486 bytes WebP | -94.1% |
| Background MP4 | 2,722,271 bytes | 332,783 bytes optimized MP4 | -87.8% |
| Background WebM | none | 612,862 bytes WebP9 | new optional source |
| Google Fonts request | 16 styles | 8 styles | -50% |

The largest new secondary chunks are:

- Admin: 23.50 kB (6.09 kB gzip)
- Auth settings: 6.73 kB (2.42 kB gzip)
- Performance: 3.81 kB (1.15 kB gzip)
- History: 2.88 kB (1.15 kB gzip)
- Pair chart: 1.97 kB (0.88 kB gzip)
- Support: 2.18 kB (0.95 kB gzip)

## Initial-load estimate

Excluding the TradingView iframe and background video, the initial raw asset estimate is approximately 700 kB:

- Framework/index JavaScript: 380.34 kB
- App JavaScript: 55.21 kB
- Main CSS: 103.74 kB
- Animation CSS: 13.68 kB
- Poster: 104.49 kB
- Logo: 44.63 kB

The background video is no longer downloaded on mobile, save-data connections, slow connections, or reduced-motion sessions. Desktop video starts only after load/idle.

## Hostinger settings

1. Open **Hostinger hPanel -> Websites -> [site] -> Web Hosting -> Advanced -> Node.js**.
2. Set the Node.js version to 22 or newer and use `npm run start` as the startup command.
4. Enable **HTTPS/Force HTTPS**.
5. In **Websites -> Advanced -> Cache Manager**, enable static-file caching if available.
6. In **Websites -> Advanced -> GZIP Compression**, enable Gzip. If Brotli is shown, enable Brotli too.
7. Do not enable HTML caching that ignores the application `no-cache` header.
8. Keep the deployment environment variables for MySQL, `ADMIN_PASSWORD`, and provider API keys configured in the Hostinger Node.js panel.

## Verify after deployment

### PageSpeed Insights

1. Open https://pagespeed.web.dev/
2. Enter `https://frking.eu/`
3. Test both **Mobile** and **Desktop**.
4. Run in an incognito window after deployment.
5. Compare LCP, INP, TBT, CLS, and the mobile Performance score.

### GTmetrix

1. Open https://gtmetrix.com/
2. Run `https://frking.eu/` from a mobile/Slow 4G location.
3. Confirm the video, chart, and secondary views are not present in the initial request waterfall.
4. Re-run after clearing GTmetrix and browser caches.

### Next.js response checks

- Static files are served under `/_next/static/`; verify caching headers on the deployed Next.js build.
- Verify `/api/public/health` and market-candle responses against the deployed environment rather than relying on the previous `/assets/` cache behavior.

## Previous-framework verification (historical)

- Tests: 2 test files passed, 2 tests passed.
- Production build: passed.
- Local smoke test: HTML returned 200; `/assets/` returned 200 with one-year immutable caching.

## Next.js migration validation

- Tests: 4 test files passed, 11 tests passed.
- TypeScript check: passed.
- Production build: passed.
- Smoke test: `/` returned 200 and an invalid market-candle request returned 400.

## Mobile hang fixes

- Mobile widths below 768 px return before assigning video sources.
- Slow, 2G/3G, and data-saver connections avoid video download.
- Poster remains as a 104 KB WebP.
- Six backdrop-blur declarations are overridden with solid/mobile-safe backgrounds at widths below 768 px.
- TradingView now loads only after intersection with the chart area or a user tap.
- Countdown, trade expiry, loss cooldown, and loading steps own their 1-second intervals and do not re-render the whole dashboard.
- Dashboard and PairChart components use memoization.
- Below-the-fold blocks use `content-visibility: auto` on mobile.
- Hidden tabs pause CSS animation and background video; IntersectionObserver pauses animations on off-screen elements.
- Mobile CSS disables aurora/starfield pseudo-layers and keeps only live-dot/generate activity.
