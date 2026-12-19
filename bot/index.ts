import { createBot } from "./bot";

/**
 * Локальная разработка: long polling.
 * Production: BOT_MODE=webhook — скрипт только регистрирует webhook (обработка идёт в Next.js /api/bot).
 */
async function main() {
  const bot = createBot();
  await bot.api.setMyCommands([
    { command: "start", description: "Запуск" }, { command: "orders", description: "Заказы" },
    { command: "myorders", description: "Мои заказы" }, { command: "applications", description: "Мои предложения" },
    { command: "profile", description: "Профиль" }, { command: "reviews", description: "Мои отзывы" },
    { command: "rating", description: "Мой рейтинг" }, { command: "settings", description: "Уведомления" },
    { command: "help", description: "Помощь" }, { command: "support", description: "Поддержка" },
  ]);
  if (process.env.APP_URL) await bot.api.setChatMenuButton({ menu_button: { type: "web_app", text: "Биржа", web_app: { url: process.env.APP_URL } } });

  if (process.env.BOT_MODE === "webhook") {
    const url = `${process.env.APP_URL}/api/bot`;
    await bot.api.setWebhook(url, { secret_token: process.env.WEBHOOK_SECRET, drop_pending_updates: false });
    console.log("[bot] webhook set:", url);
    return;
  }
  await bot.api.deleteWebhook();
  console.log("[bot] polling started");
  await bot.start({ onStart: (i) => console.log(`[bot] @${i.username}`) });
}

main().catch((e) => { console.error(e); process.exit(1); });
