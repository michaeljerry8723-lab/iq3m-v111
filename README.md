# Pocket Option Forex Price Action Scanner

Cloudflare Worker + D1 + Telegram. Alert-only scanner for regular forex pairs.

## Fixed operating scope
- Forex pairs only; no OTC.
- Analysis uses completed 1-minute candles.
- Studies a 60-second expiry.
- Alerts are CALL, PUT, or NO TRADE.
- Shadow/manual review only. No broker login, order placement, or automated execution.

## Important limitations
The initial feed is Twelve Data, not Pocket Option's own quote stream. Candle prices,
spread, timestamps and settlement may differ. The shadow evaluator uses the next
completed one-minute candle close as a proxy; it is not an exact 60-second tick result.
Do not interpret the evidence score as a probability or proven win rate.

## Setup
1. Create a Cloudflare D1 database named `pocket-price-action`.
2. Put its database ID in `wrangler.toml` in place of the placeholder.
3. Add GitHub Actions secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
4. Add Worker secrets: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`,
   `TELEGRAM_WEBHOOK_SECRET`, `TWELVE_DATA_API_KEY`, and
   `ALLOWED_TELEGRAM_USER_IDS` (your numeric Telegram user ID).
5. Apply D1 migration: `npx wrangler d1 migrations apply pocket-price-action --remote`.
6. Deploy from the `pocket-price-action-scanner` branch.
7. Set the Telegram webhook URL to
   `https://<worker-subdomain>.workers.dev/telegram/webhook` and set Telegram's
   `secret_token` to the exact same value as `TELEGRAM_WEBHOOK_SECRET`.
8. Send `/start` to your Telegram bot.

## Commands
`/start`, `/status`, `/scan`, `/pause`, `/resume`.

The scanner runs every minute. API credits and concurrency limits depend on your
Twelve Data plan and watchlist size. Verify data delivery, candle timing and Telegram
alerts before relying on shadow statistics. The initial shadow result is a candle-close
proxy, not exact Pocket Option expiry settlement.
