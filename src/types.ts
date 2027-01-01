export interface Env {
  DB: D1Database;
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_CHAT_ID: string;
  TELEGRAM_WEBHOOK_SECRET: string;
  TWELVE_DATA_API_KEY: string;
  ALLOWED_TELEGRAM_USER_IDS: string;
  WATCHLIST?: string;
  MIN_SIGNAL_SCORE?: string;
  SHADOW_MODE?: string;
}
export interface Candle {
  datetime: string;
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
}
export interface Analysis {
  symbol: string;
  candleTime: string;
  direction: "CALL" | "PUT" | "NO TRADE";
  score: number;
  reasons: string[];
  warnings: string[];
  entryReference: number;
}
