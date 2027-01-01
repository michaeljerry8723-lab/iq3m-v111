# Pocket Option Forex Price Action Scanner

Cloudflare Worker plus the existing `forex-daytrader` Worker as an authenticated Tiingo FX and Telegram gateway.

## Operating scope
- Scanner only: CALL, PUT, or NO TRADE alerts.
- Regular forex pairs only; OTC instruments are excluded.
- Analysis uses completed 1-minute candles.
- Expiry under study: 60 seconds.
- Shadow/manual review only. No broker login, order placement, stake sizing, or automated execution.
- The evidence score is heuristic, not a probability or proven win rate.

## Existing resources reused
- Tiingo FX credentials and Telegram bot credentials remain in the existing `forex-daytrader` Worker.
- The scanner calls authenticated gateway routes for completed 1-minute candles and Telegram delivery. Secrets are not exposed in scanner source.
- Pause state, signal records, outcomes and last-scan diagnostics are stored under a dedicated key prefix in the existing `TICK_HUB` Durable Object storage.
- The scanner is dispatched by the existing once-per-minute `forex-daytrader` cron because the account's free-tier cron-trigger quota was already full.
- The D1 database was provisioned during setup but is not required by the active scanner path.

## Telegram
First send `/start` to the existing Telegram bot so the current Worker registers your chat. Then use:
- `/pa status`
- `/pa scan`
- `/pa pause`
- `/pa resume`

The existing Telegram webhook remains on `forex-daytrader`; it forwards only `/pa` commands to this scanner. No second bot token or webhook is required.

## Shadow-result limitation
The evaluator compares the signal candle close with the close of the next completed 1-minute candle. This is a candle-close proxy for a 60-second expiry, not exact tick settlement. Tiingo's quote stream, candle boundaries, spread and settlement can differ from Pocket Option's feed.

## Deployment
The deployed entrypoint is `src/worker.js`. Cloudflare resources and secrets are configured on the connected account. The GitHub workflow validates the worker source; it does not require a new GitHub Actions Cloudflare token.
