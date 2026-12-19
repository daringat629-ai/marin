import { Bot, GrammyError, HttpError, InlineKeyboard, Keyboard } from "grammy";
import { prisma } from "../src/lib/db";
import { upsertTelegramUser } from "../src/server/services";
import { confirmAppLogin } from "../src/server/app-login";

const APP = () => process.env.APP_URL || "https://example.com";
const stars = (n: number) => "★".repeat(Math.round(n)) + "☆".repeat(5 - Math.round(n));

const STATUS: Record<string, string> = {
  OPEN: "Открыт", IN_REVIEW: "Рассмотрение", IN_PROGRESS: "В работе", COMPLETED: "Завершён", CANCELLED: "Отменён",
  PENDING: "Ожидает", ACCEPTED: "Принято", REJECTED: "Отклонено", WITHDRAWN: "Отозвано",
};

function mainMenu() {
  return new InlineKeyboard()
    .webApp("Открыть биржу", APP()).row()
    .text("Найти заказы", "orders:0").text("Мои предложения", "apps").row()
    .text("Мой профиль", "profile").text("Мои отзывы", "reviews").row()
    .text("Помощь", "help");
}
const back = () => new InlineKeyboard().text("‹ Меню", "menu");

async function me(ctx: { from?: { id: number; first_name: string; last_name?: string; username?: string; language_code?: string } }) {
  if (!ctx.from) throw new Error("no from");
  // ctx.from в боте приходит от Telegram через webhook с секретом — источник доверенный
  return upsertTelegramUser(prisma, ctx.from);
}

export function createBot() {
  const bot = new Bot(process.env.BOT_TOKEN!);

  // анти-флуд: не больше 20 апдейтов в 10 секунд от пользователя
  const hits = new Map<number, number[]>();
  bot.use(async (ctx, next) => {
    const id = ctx.from?.id;
    if (id) {
      const now = Date.now();
      const arr = (hits.get(id) ?? []).filter((t) => now - t < 10_000);
      arr.push(now); hits.set(id, arr);
      if (arr.length > 20) return;
    }
    await next();
  });

  const sendMenu = async (ctx: any, edit = false) => {
    const u = await me(ctx);
    const text = `Freelance Hub\n\n${u.firstName}, добро пожаловать на биржу фриланса Кыргызстана и Центральной Азии.\nВсе базовые функции бесплатны.`;
    return edit ? ctx.editMessageText(text, { reply_markup: mainMenu() }) : ctx.reply(text, { reply_markup: mainMenu() });
  };

  // Вход в APK: /start login_<code> → подтверждение кнопкой (защита от входа по чужой ссылке)
  bot.command("start", async (ctx, next) => {
    const m = ctx.match?.match(/^login_([A-Za-z0-9_-]{8,40})$/);
    if (!m) return next();
    await me(ctx);
    await ctx.reply("Вход в приложение Freelance Hub.\n\nПодтвердите, только если вы сами нажали «Войти через Telegram» в приложении. Код действует 5 минут.",
      { reply_markup: new InlineKeyboard().text("Подтвердить вход", `applogin:${m[1]}`).row().text("Это не я", "applogin_no") });
  });
  bot.callbackQuery(/^applogin:([A-Za-z0-9_-]{8,40})$/, async (ctx) => {
    const u = await me(ctx);
    const ok = await confirmAppLogin(prisma, ctx.match[1], u.id);
    await ctx.answerCallbackQuery(ok ? "Готово" : "Код устарел");
    await ctx.editMessageText(ok ? "Вход подтверждён. Вернитесь в приложение." : "Код устарел или уже использован. Начните вход в приложении заново.");
  });
  bot.callbackQuery("applogin_no", async (ctx) => { await ctx.answerCallbackQuery(); await ctx.editMessageText("Вход отклонён. Никто не получил доступ к вашему аккаунту."); });

  bot.command("start", async (ctx) => {
    await sendMenu(ctx);
    await ctx.reply("Быстрый доступ:", { reply_markup: new Keyboard().webApp("Биржа", APP()).resized().persistent() });
  });
  bot.callbackQuery("menu", async (ctx) => { await ctx.answerCallbackQuery(); await sendMenu(ctx, true); });

  const help = "Команды:\n/orders — заказы\n/myorders — мои заказы\n/applications — мои предложения\n/profile — профиль\n/reviews — отзывы\n/rating — рейтинг\n/settings — уведомления\n/support — поддержка\n\nОсновная работа — в Mini App: кнопка «Открыть биржу».";
  bot.command("help", (ctx) => ctx.reply(help, { reply_markup: back() }));
  bot.callbackQuery("help", async (ctx) => { await ctx.answerCallbackQuery(); await ctx.editMessageText(help, { reply_markup: back() }); });

  bot.command("support", (ctx) => ctx.reply(`Поддержка: ${process.env.SUPPORT_CONTACT || "@support"}\nОпишите проблему одним сообщением — мы ответим.`));

  const profileText = async (ctx: any) => {
    const u = await me(ctx);
    return `${u.firstName}${u.username ? ` (@${u.username})` : ""}\n${u.specialization ?? "Специализация не указана"}\n\nРейтинг: ${u.ratingCount ? `${stars(u.ratingAvg)} ${u.ratingAvg.toFixed(2)}` : "нет отзывов"}\nОтзывов: ${u.ratingCount}\nЗавершено заказов: ${u.completedCount}\nНа платформе с ${u.createdAt.toLocaleDateString("ru-RU")}`;
  };
  const profileKb = () => new InlineKeyboard().webApp("Редактировать", `${APP()}/profile`).row().text("‹ Меню", "menu");
  bot.command("profile", async (ctx) => ctx.reply(await profileText(ctx), { reply_markup: profileKb() }));
  bot.callbackQuery("profile", async (ctx) => { await ctx.answerCallbackQuery(); await ctx.editMessageText(await profileText(ctx), { reply_markup: profileKb() }); });

  bot.command("rating", async (ctx) => {
    const u = await me(ctx);
    await ctx.reply(u.ratingCount ? `Ваш рейтинг: ${stars(u.ratingAvg)} ${u.ratingAvg.toFixed(2)} из 5\nНа основе ${u.ratingCount} отзывов` : "У вас пока нет отзывов. Завершите первый заказ.");
  });

  const ordersPage = async (page: number) => {
    const items = await prisma.order.findMany({ where: { status: { in: ["OPEN", "IN_REVIEW"] }, deletedAt: null, isHidden: false }, orderBy: { createdAt: "desc" }, skip: page * 5, take: 6, include: { category: true } });
    const has = items.length > 5; const list = items.slice(0, 5);
    const kb = new InlineKeyboard();
    list.forEach((o) => kb.webApp(`${o.title.slice(0, 40)} · ${o.budget ? `${o.budget} KGS` : "договорной"}`, `${APP()}/orders/${o.id}`).row());
    if (page > 0) kb.text("‹ Назад", `orders:${page - 1}`);
    if (has) kb.text("Далее ›", `orders:${page + 1}`);
    kb.row().text("‹ Меню", "menu");
    return { text: list.length ? `Открытые заказы · стр. ${page + 1}` : "Пока нет открытых заказов.", kb };
  };
  bot.command("orders", async (ctx) => { const p = await ordersPage(0); await ctx.reply(p.text, { reply_markup: p.kb }); });
  bot.callbackQuery(/^orders:(\d{1,4})$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const p = await ordersPage(Number(ctx.match[1]));
    await ctx.editMessageText(p.text, { reply_markup: p.kb });
  });

  bot.command("myorders", async (ctx) => {
    const u = await me(ctx);
    const list = await prisma.order.findMany({ where: { authorId: u.id, deletedAt: null }, orderBy: { createdAt: "desc" }, take: 10, include: { _count: { select: { offers: true } } } });
    const kb = new InlineKeyboard();
    list.forEach((o) => kb.webApp(`${STATUS[o.status]} · ${o.title.slice(0, 32)} · ${o._count.offers} откл.`, `${APP()}/orders/${o.id}`).row());
    kb.webApp("Создать заказ", `${APP()}/orders/new`);
    await ctx.reply(list.length ? "Мои заказы:" : "У вас нет заказов.", { reply_markup: kb });
  });

  const appsText = async (ctx: any) => {
    const u = await me(ctx);
    const list = await prisma.offer.findMany({ where: { freelancerId: u.id }, orderBy: { createdAt: "desc" }, take: 10, include: { order: true } });
    return list.length ? "Мои предложения:\n\n" + list.map((o) => `${STATUS[o.status]} — ${o.order.title}\n${o.price} KGS · ${o.days} дн.`).join("\n\n") : "Вы ещё не отправляли предложений.";
  };
  bot.command("applications", async (ctx) => ctx.reply(await appsText(ctx), { reply_markup: back() }));
  bot.callbackQuery("apps", async (ctx) => { await ctx.answerCallbackQuery(); await ctx.editMessageText(await appsText(ctx), { reply_markup: back() }); });

  const reviewsText = async (ctx: any) => {
    const u = await me(ctx);
    const list = await prisma.review.findMany({ where: { targetId: u.id, isHidden: false }, orderBy: { createdAt: "desc" }, take: 5, include: { author: true } });
    return list.length ? "Последние отзывы о вас:\n\n" + list.map((r) => `${stars(r.rating)} — ${r.author.firstName}\n${r.text.slice(0, 200)}`).join("\n\n") : "Отзывов пока нет.";
  };
  bot.command("reviews", async (ctx) => ctx.reply(await reviewsText(ctx), { reply_markup: back() }));
  bot.callbackQuery("reviews", async (ctx) => { await ctx.answerCallbackQuery(); await ctx.editMessageText(await reviewsText(ctx), { reply_markup: back() }); });

  const KEYS = [["newOrders", "Новые заказы"], ["newOffers", "Новые отклики"], ["offerAccepted", "Принятие предложения"], ["newMessages", "Сообщения"], ["orderCompleted", "Завершение заказа"], ["newReviews", "Отзывы"], ["ratingChanged", "Изменение рейтинга"]] as const;
  const settingsKb = async (userId: string) => {
    const s = await prisma.notificationSettings.upsert({ where: { userId }, create: { userId }, update: {} });
    const kb = new InlineKeyboard();
    KEYS.forEach(([k, label]) => kb.text(`${(s as any)[k] ? "[вкл]" : "[выкл]"} ${label}`, `set:${k}`).row());
    return kb.text("‹ Меню", "menu");
  };
  bot.command("settings", async (ctx) => { const u = await me(ctx); await ctx.reply("Уведомления:", { reply_markup: await settingsKb(u.id) }); });
  bot.callbackQuery(/^set:(\w+)$/, async (ctx) => {
    const key = ctx.match[1];
    if (!KEYS.some(([k]) => k === key)) return ctx.answerCallbackQuery();
    const u = await me(ctx);
    const s = await prisma.notificationSettings.upsert({ where: { userId: u.id }, create: { userId: u.id }, update: {} });
    await prisma.notificationSettings.update({ where: { userId: u.id }, data: { [key]: !(s as any)[key] } });
    await ctx.answerCallbackQuery("Сохранено");
    await ctx.editMessageReplyMarkup({ reply_markup: await settingsKb(u.id) });
  });

  bot.catch((err) => {
    const e = err.error;
    if (e instanceof GrammyError) console.error("[bot] telegram error:", e.description);
    else if (e instanceof HttpError) console.error("[bot] network error:", e.message);
    else console.error("[bot] error:", e);
  });

  return bot;
}
