CREATE TABLE IF NOT EXISTS signals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  symbol TEXT NOT NULL,
  candle_time TEXT NOT NULL,
  direction TEXT NOT NULL CHECK(direction IN ('CALL','PUT','NO TRADE')),
  score INTEGER NOT NULL,
  entry_reference REAL NOT NULL,
  reasons_json TEXT NOT NULL,
  warnings_json TEXT NOT NULL,
  outcome TEXT CHECK(outcome IN ('WIN','LOSS','TIE')),
  exit_reference REAL,
  evaluated_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(symbol, candle_time)
);
CREATE INDEX IF NOT EXISTS idx_signals_pending
ON signals(outcome, direction, candle_time);
CREATE TABLE IF NOT EXISTS scanner_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
