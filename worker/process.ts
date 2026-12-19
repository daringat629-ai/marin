import type { PrismaClient } from "@prisma/client";
import { MAX_ATTEMPTS, backoffMs, renderNotification } from "../src/server/notifications";

export type Sender = (chatId: bigint, text: string, link?: string) =>
  Promise<{ ok: true } | { ok: false; permanent: boolean; error: string }>;

function linkFor(type: string, p: Record<string, any>) {
  if (p.orderId) return `/orders/${p.orderId}`;
  if (p.conversationId) return `/messages/${p.conversationId}`;
  if (type === "ORDER_COMPLETED") return `/projects`;
  if (type === "NEW_REVIEW" || type === "RATING_CHANGED") return `/reviews`;
  return undefined;
}

/** Обрабатывает пачку уведомлений. Возвращает количество обработанных. */
export async function processBatch(db: PrismaClient, send: Sender, now = new Date()) {
  const batch = await db.notification.findMany({
    where: { status: "PENDING", nextTryAt: { lte: now } }, orderBy: { createdAt: "asc" }, take: 20, include: { user: true },
  });
  for (const n of batch) {
    // "захват" записи: защищает от двойной отправки при нескольких воркерах
    const claim = await db.notification.updateMany({ where: { id: n.id, status: "PENDING", attempts: n.attempts }, data: { attempts: { increment: 1 } } });
    if (claim.count !== 1) continue;
    if (n.user.isBlocked) { await db.notification.update({ where: { id: n.id }, data: { status: "FAILED", lastError: "user blocked" } }); continue; }
    const p = n.payload as Record<string, any>;
    const r = await send(n.user.telegramId, renderNotification(n.type, p), linkFor(n.type, p));
    const attempts = n.attempts + 1;
    if (r.ok) await db.notification.update({ where: { id: n.id }, data: { status: "SENT", sentAt: new Date() } });
    else if (r.permanent || attempts >= MAX_ATTEMPTS) await db.notification.update({ where: { id: n.id }, data: { status: "FAILED", lastError: r.error } });
    else await db.notification.update({ where: { id: n.id }, data: { lastError: r.error, nextTryAt: new Date(now.getTime() + backoffMs(attempts)) } });
  }
  return batch.length;
}
