import type { Analysis, Candle } from "./types";
const body = (c: Candle) => Math.abs(c.close - c.open);
const range = (c: Candle) => Math.max(c.high - c.low, 1e-12);
const bullish = (c: Candle) => c.close > c.open;
const bearish = (c: Candle) => c.close < c.open;

export function analyse(symbol: string, candles: Candle[], minScore = 4): Analysis {
  if (candles.length < 30) throw new Error("At least 30 completed candles required");
  const last = candles[candles.length - 1], prev = candles[candles.length - 2];
  const reasons: string[] = [], warnings: string[] = [];
  let call = 0, put = 0;
  const older = candles.slice(-21, -11), newer = candles.slice(-11, -1);
  if (Math.max(...newer.map(c => c.high)) > Math.max(...older.map(c => c.high)) &&
      Math.min(...newer.map(c => c.low)) > Math.min(...older.map(c => c.low))) {
    call++; reasons.push("Recent structure shows higher highs and higher lows");
  } else if (Math.min(...newer.map(c => c.low)) < Math.min(...older.map(c => c.low)) &&
      Math.max(...newer.map(c => c.high)) < Math.max(...older.map(c => c.high))) {
    put++; reasons.push("Recent structure shows lower highs and lower lows");
  }
  const prior20 = candles.slice(-21, -1);
  const support = Math.min(...prior20.map(c => c.low));
  const resistance = Math.max(...prior20.map(c => c.high));
  const tolerance = Math.max((resistance - support) * 0.12, range(last) * 0.35);
  const lowerWick = Math.min(last.open, last.close) - last.low;
  const upperWick = last.high - Math.max(last.open, last.close);
  if (Math.abs(last.low - support) <= tolerance && lowerWick / range(last) >= 0.45) {
    call++; reasons.push("Lower-price rejection near recent support");
  }
  if (Math.abs(last.high - resistance) <= tolerance && upperWick / range(last) >= 0.45) {
    put++; reasons.push("Upper-price rejection near recent resistance");
  }
  if (bullish(last) && bearish(prev) && last.open <= prev.close && last.close >= prev.open) {
    call++; reasons.push("Bullish engulfing body");
  }
  if (bearish(last) && bullish(prev) && last.open >= prev.close && last.close <= prev.open) {
    put++; reasons.push("Bearish engulfing body");
  }
  const avgBody = candles.slice(-11, -1).reduce((s, c) => s + body(c), 0) / 10;
  if (bullish(last) && body(last) > avgBody * 1.25) {
    call++; reasons.push("Bullish candle body stronger than recent average");
  }
  if (bearish(last) && body(last) > avgBody * 1.25) {
    put++; reasons.push("Bearish candle body stronger than recent average");
  }
  const prior10 = candles.slice(-11, -1);
  const priorHigh = Math.max(...prior10.map(c => c.high));
  const priorLow = Math.min(...prior10.map(c => c.low));
  if (last.high > priorHigh && last.close < priorHigh) {
    put++; reasons.push("Possible buy-side liquidity sweep; close returned below prior high");
  }
  if (last.low < priorLow && last.close > priorLow) {
    call++; reasons.push("Possible sell-side liquidity sweep; close returned above prior low");
  }
  const score = Math.max(call, put);
  let direction: Analysis["direction"] = "NO TRADE";
  if (call > put && put === 0) direction = "CALL";
  else if (put > call && call === 0) direction = "PUT";
  else if (call > 0 && put > 0) warnings.push(`Conflicting evidence: CALL ${call}, PUT ${put}; filtered to NO TRADE`);
  if (call === put) warnings.push("Directional evidence is tied or absent");
  if (score < minScore) warnings.push(`Evidence score ${score}/6 is below required ${minScore}/6`);
  if (score < minScore) direction = "NO TRADE";
  if (body(last) / range(last) < 0.15) warnings.push("Very small candle body: indecision");
  return { symbol, candleTime: last.datetime, direction, score, reasons, warnings, entryReference: last.close };
}
