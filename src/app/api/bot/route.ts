import { webhookCallback } from "grammy";
import { createBot } from "../../../../bot/bot";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

let handler: ((req: Request) => Promise<Response>) | null = null;

/** Production: Telegram webhook (HTTPS). Секрет проверяется через X-Telegram-Bot-Api-Secret-Token. */
export async function POST(req: Request) {
  if (!handler) handler = webhookCallback(createBot(), "std/http", { secretToken: process.env.WEBHOOK_SECRET });
  return handler(req);
}
