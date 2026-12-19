import { Prisma, type PrismaClient } from "@prisma/client";
import type { TelegramUser } from "../lib/telegram-auth";
import { checkReviewAllowed, computeRating } from "../lib/rating";
import { AppError, forbidden, notFound } from "./errors";
import { enqueue } from "./notifications";
import type { z } from "zod";
import type { offerCreateSchema, orderCreateSchema, orderQuerySchema, orderUpdateSchema, reviewCreateSchema } from "../lib/validators";

type Db = PrismaClient;

/* ---------------- Пользователи ---------------- */

/** Регистрация / обновление по ПРОВЕРЕННОМУ Telegram-пользователю. adminRole тут не трогается никогда. */
export async function upsertTelegramUser(db: Db, tg: TelegramUser) {
  const lang = tg.language_code === "ky" ? "ky" : tg.language_code === "en" ? "en" : "ru";
  const user = await db.user.upsert({
    where: { telegramId: BigInt(tg.id) },
    create: {
      telegramId: BigInt(tg.id), firstName: tg.first_name.slice(0, 64), lastName: tg.last_name?.slice(0, 64),
      username: tg.username, avatarUrl: tg.photo_url, language: lang,
      notificationSettings: { create: {} },
    },
    update: { firstName: tg.first_name.slice(0, 64), lastName: tg.last_name?.slice(0, 64), username: tg.username, avatarUrl: tg.photo_url },
  });
  if (user.isBlocked) throw new AppError("USER_BLOCKED", 403);
  return user;
}

export const publicUserSelect = {
  id: true, username: true, firstName: true, lastName: true, avatarUrl: true, bio: true, specialization: true,
  skills: true, ratingAvg: true, ratingCount: true, completedCount: true, createdAt: true,
} satisfies Prisma.UserSelect;

/* ---------------- Заказы ---------------- */

export async function createOrder(db: Db, authorId: string, data: z.infer<typeof orderCreateSchema>) {
  const category = await db.category.findFirst({ where: { id: data.categoryId, isActive: true } });
  if (!category) throw new AppError("BAD_CATEGORY");
  const order = await db.order.create({ data: { ...data, budget: data.budget ?? null, deadline: data.deadline ?? null, authorId } });
  // уведомить подписчиков категории (кроме автора)
  const interested = await db.categoryInterest.findMany({ where: { categoryId: category.id, userId: { not: authorId } }, take: 500 });
  for (const i of interested) {
    await enqueue(db, i.userId, "NEW_ORDER", { orderId: order.id, title: order.title, category: category.nameRu, budget: order.budget }, `new_order:${order.id}:${i.userId}`);
  }
  return order;
}

export async function listOrders(db: Db, q: z.infer<typeof orderQuerySchema>) {
  const where: Prisma.OrderWhereInput = {
    deletedAt: null, isHidden: false, status: q.status ?? "OPEN",
    ...(q.category && { category: { slug: q.category } }),
    ...((q.minBudget != null || q.maxBudget != null) && { budget: { gte: q.minBudget, lte: q.maxBudget } }),
    ...(q.q && { OR: [{ title: { contains: q.q, mode: "insensitive" } }, { description: { contains: q.q, mode: "insensitive" } }, { skills: { has: q.q } }] }),
  };
  const orderBy: Prisma.OrderOrderByWithRelationInput[] =
    q.sort === "budget_desc" ? [{ budget: { sort: "desc", nulls: "last" } }, { id: "desc" }]
    : q.sort === "budget_asc" ? [{ budget: { sort: "asc", nulls: "last" } }, { id: "desc" }]
    : [{ createdAt: "desc" }, { id: "desc" }];
  const items = await db.order.findMany({
    where, orderBy, take: 21, ...(q.cursor && { cursor: { id: q.cursor }, skip: 1 }),
    include: { category: true, author: { select: publicUserSelect }, _count: { select: { offers: true } } },
  });
  const nextCursor = items.length > 20 ? items.pop()!.id : null;
  return { items, nextCursor };
}

export async function getOrder(db: Db, id: string) {
  const o = await db.order.findFirst({
    where: { id, deletedAt: null },
    include: { category: true, author: { select: publicUserSelect }, _count: { select: { offers: true } }, project: true },
  });
  if (!o || o.isHidden) throw notFound();
  return o;
}

export async function updateOrder(db: Db, userId: string, id: string, data: z.infer<typeof orderUpdateSchema>) {
  const o = await db.order.findFirst({ where: { id, deletedAt: null } });
  if (!o) throw notFound();
  if (o.authorId !== userId) throw forbidden();
  if (o.status !== "OPEN" && o.status !== "IN_REVIEW") throw new AppError("ORDER_LOCKED");
  return db.order.update({ where: { id }, data });
}

export async function deleteOrder(db: Db, userId: string, id: string, isAdmin = false) {
  const o = await db.order.findFirst({ where: { id, deletedAt: null } });
  if (!o) throw notFound();
  if (!isAdmin && o.authorId !== userId) throw forbidden();
  if (!isAdmin && o.status === "IN_PROGRESS") throw new AppError("ORDER_IN_PROGRESS");
  await db.$transaction([
    db.offer.updateMany({ where: { orderId: id, status: "PENDING" }, data: { status: "REJECTED" } }),
    db.order.update({ where: { id }, data: { deletedAt: new Date(), status: "CANCELLED" } }),
  ]);
}

export async function toggleFavorite(db: Db, userId: string, orderId: string) {
  const key = { userId_orderId: { userId, orderId } };
  const ex = await db.favorite.findUnique({ where: key });
  if (ex) { await db.favorite.delete({ where: key }); return false; }
  await getOrder(db, orderId);
  await db.favorite.create({ data: { userId, orderId } });
  return true;
}

/* ---------------- Предложения ---------------- */

export async function createOffer(db: Db, freelancerId: string, orderId: string, data: z.infer<typeof offerCreateSchema>) {
  const order = await getOrder(db, orderId);
  if (order.authorId === freelancerId) throw new AppError("OWN_ORDER");
  if (order.status !== "OPEN" && order.status !== "IN_REVIEW") throw new AppError("ORDER_CLOSED");
  try {
    const offer = await db.offer.create({
      data: { orderId, freelancerId, ...data, history: { create: { status: "PENDING", price: data.price, days: data.days } } },
    });
    if (order.status === "OPEN") await db.order.update({ where: { id: orderId }, data: { status: "IN_REVIEW" } });
    await enqueue(db, order.authorId, "NEW_OFFER", { orderId, title: order.title, price: data.price, days: data.days }, `new_offer:${offer.id}`);
    return offer;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new AppError("OFFER_EXISTS", 409);
    throw e;
  }
}

/**
 * Принятие предложения. Атомарно: условный UPDATE заказа (status IN ('OPEN','IN_REVIEW') → IN_PROGRESS)
 * гарантирует, что при гонке двух принятий пройдёт только одно.
 */
export async function acceptOffer(db: Db, clientId: string, offerId: string) {
  return db.$transaction(async (tx) => {
    const offer = await tx.offer.findUnique({ where: { id: offerId }, include: { order: true } });
    if (!offer) throw notFound();
    if (offer.order.authorId !== clientId) throw forbidden();
    if (offer.status !== "PENDING") throw new AppError("OFFER_NOT_PENDING", 409);

    const locked = await tx.order.updateMany({
      where: { id: offer.orderId, status: { in: ["OPEN", "IN_REVIEW"] }, deletedAt: null },
      data: { status: "IN_PROGRESS" },
    });
    if (locked.count !== 1) throw new AppError("ORDER_ALREADY_TAKEN", 409);

    await tx.offer.update({ where: { id: offerId }, data: { status: "ACCEPTED", history: { create: { status: "ACCEPTED", price: offer.price, days: offer.days } } } });
    const others = await tx.offer.findMany({ where: { orderId: offer.orderId, status: "PENDING", id: { not: offerId } } });
    for (const o of others) {
      await tx.offer.update({ where: { id: o.id }, data: { status: "REJECTED", history: { create: { status: "REJECTED", price: o.price, days: o.days } } } });
    }
    const project = await tx.project.create({
      data: { orderId: offer.orderId, clientId, freelancerId: offer.freelancerId, offerId, price: offer.price },
    });
    await enqueue(tx as unknown as Db, offer.freelancerId, "OFFER_ACCEPTED", { orderId: offer.orderId, title: offer.order.title, projectId: project.id }, `offer_accepted:${offerId}`);
    return project;
  }, { isolationLevel: "Serializable" });
}

export async function rejectOffer(db: Db, clientId: string, offerId: string) {
  const offer = await db.offer.findUnique({ where: { id: offerId }, include: { order: true } });
  if (!offer) throw notFound();
  if (offer.order.authorId !== clientId) throw forbidden();
  if (offer.status !== "PENDING") throw new AppError("OFFER_NOT_PENDING", 409);
  return db.offer.update({ where: { id: offerId }, data: { status: "REJECTED", history: { create: { status: "REJECTED", price: offer.price, days: offer.days } } } });
}

export async function withdrawOffer(db: Db, freelancerId: string, offerId: string) {
  const offer = await db.offer.findUnique({ where: { id: offerId } });
  if (!offer) throw notFound();
  if (offer.freelancerId !== freelancerId) throw forbidden();
  if (offer.status !== "PENDING") throw new AppError("OFFER_NOT_PENDING", 409);
  return db.offer.update({ where: { id: offerId }, data: { status: "WITHDRAWN", history: { create: { status: "WITHDRAWN", price: offer.price, days: offer.days } } } });
}

/* ---------------- Проекты ---------------- */

/** Завершить проект может только заказчик. */
export async function completeProject(db: Db, clientId: string, projectId: string) {
  return db.$transaction(async (tx) => {
    const p = await tx.project.findUnique({ where: { id: projectId }, include: { order: true } });
    if (!p) throw notFound();
    if (p.clientId !== clientId) throw forbidden();
    const upd = await tx.project.updateMany({ where: { id: projectId, status: "ACTIVE" }, data: { status: "COMPLETED", completedAt: new Date() } });
    if (upd.count !== 1) throw new AppError("PROJECT_NOT_ACTIVE", 409);
    await tx.order.update({ where: { id: p.orderId }, data: { status: "COMPLETED" } });
    await tx.user.update({ where: { id: p.freelancerId }, data: { completedCount: { increment: 1 } } });
    await tx.user.update({ where: { id: p.clientId }, data: { completedCount: { increment: 1 } } });
    for (const uid of [p.clientId, p.freelancerId]) {
      await enqueue(tx as unknown as Db, uid, "ORDER_COMPLETED", { projectId, title: p.order.title }, `completed:${projectId}:${uid}`);
    }
    return tx.project.findUniqueOrThrow({ where: { id: projectId } });
  });
}

/* ---------------- Отзывы и рейтинг ---------------- */

export async function recalcRating(db: Db | Prisma.TransactionClient, userId: string) {
  const rows = await db.review.findMany({ where: { targetId: userId, isHidden: false }, select: { rating: true } });
  const r = computeRating(rows.map((x) => x.rating));
  await db.user.update({ where: { id: userId }, data: { ratingAvg: r.avg, ratingCount: r.count } });
  return r;
}

export async function createReview(db: Db, authorId: string, data: z.infer<typeof reviewCreateSchema>) {
  return db.$transaction(async (tx) => {
    const p = await tx.project.findUnique({ where: { id: data.projectId } });
    if (!p) throw notFound();
    const existing = await tx.review.findUnique({ where: { projectId_authorId: { projectId: p.id, authorId } } });
    const check = checkReviewAllowed({
      projectStatus: p.status, clientId: p.clientId, freelancerId: p.freelancerId, authorId,
      alreadyReviewed: !!existing, rating: data.rating,
    });
    if (!check.ok) throw new AppError(check.error, check.error === "NOT_PARTICIPANT" ? 403 : 400);
    let review;
    try {
      review = await tx.review.create({ data: { projectId: p.id, authorId, targetId: check.targetId, rating: data.rating, text: data.text } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new AppError("ALREADY_REVIEWED", 409);
      throw e;
    }
    const r = await recalcRating(tx, check.targetId);
    await enqueue(tx as unknown as Db, check.targetId, "NEW_REVIEW", { reviewId: review.id, rating: data.rating }, `review:${review.id}`);
    await enqueue(tx as unknown as Db, check.targetId, "RATING_CHANGED", { avg: r.avg, count: r.count }, `rating:${review.id}`);
    return review;
  });
}

export async function replyToReview(db: Db, userId: string, reviewId: string, reply: string) {
  const r = await db.review.findUnique({ where: { id: reviewId } });
  if (!r) throw notFound();
  if (r.targetId !== userId) throw forbidden();
  if (r.reply) throw new AppError("ALREADY_REPLIED", 409);
  return db.review.update({ where: { id: reviewId }, data: { reply, repliedAt: new Date() } });
}

/* ---------------- Сообщения ---------------- */

export async function getOrCreateConversation(db: Db, a: string, b: string) {
  if (a === b) throw new AppError("SELF_CHAT");
  const target = await db.user.findUnique({ where: { id: b } });
  if (!target || target.isBlocked) throw notFound();
  const pairKey = [a, b].sort().join(":");
  return db.conversation.upsert({
    where: { pairKey }, update: {},
    create: { pairKey, participants: { create: [{ userId: a }, { userId: b }] } },
  });
}

export async function assertParticipant(db: Db, conversationId: string, userId: string) {
  const p = await db.conversationParticipant.findUnique({ where: { conversationId_userId: { conversationId, userId } } });
  if (!p) throw notFound(); // не раскрываем существование чужих диалогов
  return p;
}

export async function sendMessage(db: Db, senderId: string, conversationId: string, text?: string, fileId?: string) {
  await assertParticipant(db, conversationId, senderId);
  if (fileId) {
    const f = await db.storedFile.findUnique({ where: { id: fileId } });
    if (!f || f.ownerId !== senderId) throw forbidden();
  }
  const msg = await db.message.create({ data: { conversationId, senderId, text, fileId } });
  await db.conversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });
  await db.conversationParticipant.update({ where: { conversationId_userId: { conversationId, userId: senderId } }, data: { lastReadAt: msg.createdAt } });
  const sender = await db.user.findUniqueOrThrow({ where: { id: senderId } });
  const others = await db.conversationParticipant.findMany({ where: { conversationId, userId: { not: senderId } } });
  // не спамим: одно уведомление на диалог в 10 минут
  const bucket = Math.floor(Date.now() / 600_000);
  for (const o of others) {
    await enqueue(db, o.userId, "NEW_MESSAGE", { conversationId, from: sender.firstName }, `msg:${conversationId}:${o.userId}:${bucket}`);
  }
  return msg;
}
