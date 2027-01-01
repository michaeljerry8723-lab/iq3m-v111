import type { Env } from "./types";
import { isPaused, setPaused, stats } from "./db";
type ScanFn = () => Promise<void>;

export async function sendTelegram(env: Env, text: string) {
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true })
  });
  if (!response.ok) throw new Error(`Telegram send failed: ${response.status}`);
}
function allowed(env: Env, userId: number): boolean {
  const ids = (env.ALLOWED_TELEGRAM_USER_IDS || "").split(",").map(x => x.trim()).filter(Boolean);
  return Number.isFinite(userId) && ids.length > 0 && ids.includes(String(userId));
}
export async function handleTelegramUpdate(env: Env, update: any, scanNow: ScanFn): Promise<string> {
  const message = update?.message, text = String(message?.text || "").trim();
  const userId = Number(message?.from?.id);
  if (!text.startsWith("/") || !message?.chat?.id) return "ignored";
  if (!allowed(env, userId)) return "unauthorized";
  const command = text.split(/\s+/)[0].split("@")[0].toLowerCase();
  if (command === "/start") {
    await sendTelegram(env, "Pocket Forex Price Action Scanner connected.\nMode: alert-only shadow scanner\nChart: 1-minute | Expiry study: 60 seconds\nCommands: /status /scan /pause /resume\nNo trades are placed automatically.");
  } else if (command === "/pause") {
    await setPaused(env, true); await sendTelegram(env, "Automatic scanning paused.");
  } else if (command === "/resume") {
    await setPaused(env, false); await sendTelegram(env, "Automatic scanning resumed.");
  } else if (command === "/status") {
    const s = await stats(env), paused = await isPaused(env);
    await sendTelegram(env, `Scanner: ${paused ? "PAUSED" : "RUNNING"}\nSettled shadow records: ${s?.total || 0}\nWins: ${s?.wins || 0} | Losses: ${s?.losses || 0} | Ties: ${s?.ties || 0}\nOutcomes currently use a one-minute candle-close proxy, not exact tick settlement.`);
  } else if (command === "/scan") {
    await sendTelegram(env, "Manual scan started. I will report any eligible candidates.");
    await scanNow();
    await sendTelegram(env, "Manual scan finished.");
  } else {
    await sendTelegram(env, "Commands: /start /status /scan /pause /resume");
  }
  return "ok";
}
