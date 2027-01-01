import type { Env } from "./types";
import { getCandles, completedCandles } from "./market-data";
import { analyse } from "./strategy";
import { hasSignal, saveSignal, pendingSignals, settleSignal, isPaused } from "./db";
import { sendTelegram } from "./telegram";
function watchlist(env: Env): string[] {
  return (env.WATCHLIST || "EUR/USD,GBP/USD,USD/JPY,AUD/USD").split(",")
    .map(x => x.trim().toUpperCase()).filter(Boolean);
}
export async function runScan(env: Env): Promise<void> {
  if (await isPaused(env)) return;
  const configured = Number(env.MIN_SIGNAL_SCORE || 4);
  const minScore = Number.isFinite(configured) ? Math.max(1, Math.min(6, configured)) : 4;
  for (const symbol of watchlist(env)) {
    try {
      const candles = completedCandles(await getCandles(env, symbol));
      if (candles.length < 30) continue;
      const last = candles[candles.length - 1];
      const age = Date.now() - (last.timestamp + 60_000);
      if (age > 150_000 || age < 0 || await hasSignal(env, symbol, last.datetime)) continue;
      const result = analyse(symbol, candles, minScore);
      await saveSignal(env, result);
      if (result.direction !== "NO TRADE") {
        await sendTelegram(env, `🔎 PRICE-ACTION CANDIDATE — ${result.symbol}\nDirection: ${result.direction}\nExpiry under study: 60 seconds\nChart: 1-minute candles\nEvidence: ${result.score}/6 (heuristic, not probability)\nReference close: ${result.entryReference}\nCandle UTC: ${result.candleTime}\n\nEvidence:\n${result.reasons.map(x => "• " + x).join("\n")}\n${result.warnings.map(x => "⚠️ " + x).join("\n")}\n\nSHADOW MODE — no trade is placed. Third-party quotes may differ from Pocket Option.`);
      }
    } catch (error) { console.error(`Scan failed for ${symbol}`, error); }
  }
  await settleDueSignals(env);
}
async function settleDueSignals(env: Env) {
  // Approximation only: the next completed 1m candle close proxies a 60s expiry.
  // Exact validation requires timestamped quotes/ticks matching Pocket Option.
  const pending = await pendingSignals(env);
  for (const row of pending) {
    try {
      const candles = completedCandles(await getCandles(env, row.symbol, 8));
      const target = Date.parse(row.candle_time) + 60_000;
      const exitCandle = candles.find(c => c.timestamp >= target);
      if (!exitCandle) continue;
      const exit = exitCandle.close, direction = row.direction as "CALL" | "PUT";
      const outcome = exit === row.entry_reference ? "TIE" :
        ((direction === "CALL" && exit > row.entry_reference) ||
         (direction === "PUT" && exit < row.entry_reference)) ? "WIN" : "LOSS";
      await settleSignal(env, row.id, outcome, exit);
    } catch (error) { console.error("Shadow settlement failed", row.id, error); }
  }
}
