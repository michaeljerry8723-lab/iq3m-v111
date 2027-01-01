import type { Candle, Env } from "./types";
const API_URL = "https://api.twelvedata.com/time_series";

export async function getCandles(env: Env, symbol: string, outputsize = 80): Promise<Candle[]> {
  const url = new URL(API_URL);
  url.searchParams.set("symbol", symbol);
  url.searchParams.set("interval", "1min");
  url.searchParams.set("outputsize", String(outputsize));
  url.searchParams.set("timezone", "UTC");
  url.searchParams.set("order", "ASC");
  url.searchParams.set("apikey", env.TWELVE_DATA_API_KEY);
  const response = await fetch(url.toString());
  if (!response.ok) throw new Error(`Market data HTTP ${response.status}`);
  const payload: any = await response.json();
  if (payload.status === "error" || !Array.isArray(payload.values)) {
    throw new Error(payload.message || `No candles returned for ${symbol}`);
  }
  const candles: Candle[] = payload.values.map((v: any) => {
    const timestamp = Date.parse(`${String(v.datetime).replace(" ", "T")}Z`);
    return { datetime: new Date(timestamp).toISOString(), timestamp,
      open: Number(v.open), high: Number(v.high), low: Number(v.low), close: Number(v.close) };
  }).filter((c: Candle) => Number.isFinite(c.timestamp) &&
    [c.open, c.high, c.low, c.close].every(Number.isFinite))
    .sort((a: Candle, b: Candle) => a.timestamp - b.timestamp);
  if (candles.length < 30) throw new Error(`Only ${candles.length} usable candles for ${symbol}`);
  return candles;
}
export function completedCandles(candles: Candle[], now = Date.now()): Candle[] {
  return candles.filter(c => c.timestamp + 60_000 <= now);
}
