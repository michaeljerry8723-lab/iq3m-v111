import type { Analysis, Env } from "./types";
export async function hasSignal(env: Env, symbol: string, candleTime: string): Promise<boolean> {
  return !!(await env.DB.prepare("SELECT id FROM signals WHERE symbol=? AND candle_time=?")
    .bind(symbol, candleTime).first());
}
export async function saveSignal(env: Env, a: Analysis): Promise<void> {
  await env.DB.prepare(`INSERT OR IGNORE INTO signals
    (symbol,candle_time,direction,score,entry_reference,reasons_json,warnings_json)
    VALUES(?,?,?,?,?,?,?)`).bind(a.symbol, a.candleTime, a.direction, a.score, a.entryReference,
    JSON.stringify(a.reasons), JSON.stringify(a.warnings)).run();
}
export async function pendingSignals(env: Env) {
  const result = await env.DB.prepare(`SELECT id,symbol,candle_time,direction,entry_reference
    FROM signals WHERE direction IN ('CALL','PUT') AND outcome IS NULL`).all<any>();
  return result.results || [];
}
export async function settleSignal(env: Env, id: number, outcome: string, exit: number) {
  await env.DB.prepare("UPDATE signals SET outcome=?,exit_reference=?,evaluated_at=? WHERE id=? AND outcome IS NULL")
    .bind(outcome, exit, new Date().toISOString(), id).run();
}
export async function stats(env: Env) {
  return env.DB.prepare(`SELECT COUNT(*) AS total,
    SUM(CASE WHEN outcome='WIN' THEN 1 ELSE 0 END) AS wins,
    SUM(CASE WHEN outcome='LOSS' THEN 1 ELSE 0 END) AS losses,
    SUM(CASE WHEN outcome='TIE' THEN 1 ELSE 0 END) AS ties
    FROM signals WHERE outcome IS NOT NULL`).first<any>();
}
export async function isPaused(env: Env): Promise<boolean> {
  const row = await env.DB.prepare("SELECT value FROM scanner_state WHERE key='paused'").first<any>();
  return row?.value === "true";
}
export async function setPaused(env: Env, paused: boolean) {
  await env.DB.prepare(`INSERT INTO scanner_state(key,value,updated_at) VALUES('paused',?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`)
    .bind(String(paused), new Date().toISOString()).run();
}
