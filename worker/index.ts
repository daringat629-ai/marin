import { Api, GrammyError, InlineKeyboard } from "grammy";
import { prisma } from "../src/lib/db";
import { processBatch } from "./process";

const api = new Api(process.env.BOT_TOKEN!);
const APP = process.env.APP_URL || "https://example.com";

async function send(chatId: bigint, text: string, link?: string) {
  try {
    await api.sendMessage(Number(chatId), text, link ? { reply_markup: new InlineKeyboard().webApp("Открыть", `${APP}${link}`) } : {});
    return { ok: true as const };
  } catch (e) {
    // 403 — пользователь заблокировал бота: не повторяем
    if (e instanceof GrammyError && (e.error_code === 403 || e.error_code === 400)) return { ok: false as const, permanent: true, error: e.description };
    return { ok: false as const, permanent: false, error: String((e as Error).message) };
  }
}

async function loop() {
  console.log("[worker] started");
  for (;;) {
    try {
      const n = await processBatch(prisma, send);
      if (n === 0) await new Promise((r) => setTimeout(r, 2000));
      else await new Promise((r) => setTimeout(r, 50 * n)); // ~20 msg/s, ниже лимита Telegram
    } catch (e) {
      console.error("[worker]", e);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}
loop();
