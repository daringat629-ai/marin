import type { Prisma, PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

export type NotificationType =
  | "NEW_ORDER" | "NEW_OFFER" | "OFFER_ACCEPTED" | "NEW_MESSAGE"
  | "ORDER_COMPLETED" | "NEW_REVIEW" | "RATING_CHANGED";

const settingKey: Record<NotificationType, string> = {
  NEW_ORDER: "newOrders", NEW_OFFER: "newOffers", OFFER_ACCEPTED: "offerAccepted",
  NEW_MESSAGE: "newMessages", ORDER_COMPLETED: "orderCompleted", NEW_REVIEW: "newReviews",
  RATING_CHANGED: "ratingChanged",
};

/**
 * Ставит уведомление в очередь. dedupeKey уникален — повторное событие не создаст дубль.
 * Учитывает пользовательские настройки. Отправку делает worker.
 */
export async function enqueue(db: Db, userId: string, type: NotificationType, payload: Record<string, unknown>, dedupeKey: string) {
  const s = await db.notificationSettings.findUnique({ where: { userId } });
  const enabled = s ? (s as unknown as Record<string, boolean>)[settingKey[type]] : type !== "RATING_CHANGED";
  if (!enabled) return null;
  return db.notification.upsert({
    where: { dedupeKey },
    create: { userId, type, payload: payload as Prisma.InputJsonValue, dedupeKey },
    update: {},
  });
}

/** Экспоненциальная задержка повторов: 30с, 2м, 8м, 32м... максимум 5 попыток. */
export const MAX_ATTEMPTS = 5;
export function backoffMs(attempt: number) {
  return 30_000 * 4 ** Math.max(0, attempt - 1);
}

export function renderNotification(type: string, p: Record<string, any>): string {
  switch (type) {
    case "NEW_ORDER": return `Новый заказ в категории «${p.category}»\n${p.title}\nБюджет: ${p.budget ?? "договорной"}`;
    case "NEW_OFFER": return `Новое предложение к заказу «${p.title}»\n${p.price} KGS · ${p.days} дн.`;
    case "OFFER_ACCEPTED": return `Ваше предложение принято\nЗаказ: «${p.title}»`;
    case "NEW_MESSAGE": return `Новое сообщение от ${p.from}`;
    case "ORDER_COMPLETED": return `Заказ «${p.title}» завершён. Оставьте отзыв.`;
    case "NEW_REVIEW": return `Новый отзыв: ${"★".repeat(p.rating)}${"☆".repeat(5 - p.rating)}`;
    case "RATING_CHANGED": return `Ваш рейтинг: ${p.avg} (${p.count} отзывов)`;
    default: return "Уведомление";
  }
}
