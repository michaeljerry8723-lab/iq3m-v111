# Pocket Option Forex Price Action Scanner

Cloudflare Worker + D1 + the existing forex-daytrader Worker as a private market-data and Telegram gateway.

## Operating scope
- Scanner only: CALL, PUT, or NO TRADE alerts.
- Regular forex pairs only; OTC instruments are excluded.
- Analysis uses completed 1-minute candles.
- Expiry under study: 60 seconds.
- Shadow/manual review only. No broker login, order placement, stake sizing, or automated execution.
- The evidence score is a heuristic score, not a probability or proven win rate.

## Existing resources reused
- Tiingo FX credentials and Telegram bot credentials remain in the existing `forex-daytrader` Worker.
- The scanner calls authenticated gateway routes on that Worker for 1-minute candles and Telegram delivery. Secrets are not exposed to the scanner source.
- The scanner uses the dedicated D1 database `pocket-price-action-db`.
- The scanner is dispatched by the existing once-per-minute `forex-daytrader` cron because the account's free-tier cron-trigger quota was already full.

## Telegram
First send `/start` to the existing Telegram bot so the current Worker registers your chat. Then use:
- `/pa status`
- `/pa scan`
- `/pa pause`
- `/pa resume`

The existing Telegram webhook remains on `forex-daytrader`; it forwards only `/pa` commands to this scanner. The scanner does not register a separate webhook or require a second bot token.

## Shadow-result limitation
The evaluator compares the signal candle close with the close of the next completed 1-minute candle. This is only a candle-close proxy for a 60-second expiry. Tiingo's quote stream, candle boundaries, spread and settlement can differ from Pocket Option's own feed, so the records are not exact broker settlement results.

## Deployment
The deployed entrypoint is `src/worker.js`. Cloudflare resources and secrets are configured directly on the connected account. The GitHub workflow validates the worker source; it does not require a new GitHub Actions Cloudflare token.
