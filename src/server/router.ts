import { readFile } from "node:fs/promises";
import path from "node:path";
import { ZodError, z } from "zod";
import { prisma } from "../lib/db";
import { rateLimit } from "../lib/rate-limit";
import { createSession, readSession } from "../lib/session";
import { InitDataError, verifyInitData } from "../lib/telegram-auth";
import * as v from "../lib/validators";
import { AppError, forbidden, notFound } from "./errors";
import { saveUpload, safeName, MAX_FILE_BYTES } from "./files";
import * as s from "./services";
import { pollAppLogin, startAppLogin } from "./app-login";

type Ctx = { req: Request; params: string[]; url: URL; ip: string };
type Handler = (c: Ctx & { userId: string }) => Promise<unknown>;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data, (_k, val) => (typeof val === "bigint" ? val.toString() : val)), {
    status, headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

async function body(req: Request) {
  const text = await req.text();
  if (text.length > 200_000) throw new AppError("BODY_TOO_LARGE", 413);
  return text ? JSON.parse(text) : {};
}

async function auth(req: Request): Promise<string> {
  const h = req.headers.get("authorization");
  const userId = await readSession(h?.startsWith("Bearer ") ? h.slice(7) : null);
  if (!userId) throw new AppError("UNAUTHORIZED", 401);
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { isBlocked: true } });
  if (!u || u.isBlocked) throw new AppError("UNAUTHORIZED", 401);
  return userId;
}

const ADMIN_LEVEL = { NONE: 0, MODERATOR: 1, ADMIN: 2, SUPERADMIN: 3 } as const;
async function requireAdmin(userId: string, min: keyof typeof ADMIN_LEVEL) {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (ADMIN_LEVEL[u.adminRole] < ADMIN_LEVEL[min]) throw forbidden();
  return u;
}
const log = (adminId: string, action: string, targetType: string, targetId: string, details?: object) =>
  prisma.adminLog.create({ data: { adminId, action, targetType, targetId, details } });

/* Таблица маршрутов: "METHOD /path/:param" */
const routes: Record<string, Handler> = {
  "GET /me": async ({ userId }) =>
    prisma.user.findUnique({ where: { id: userId }, include: { notificationSettings: true, portfolio: true, interests: true } }),
  "PATCH /me": async ({ req, userId }) => {
    const d = v.profileUpdateSchema.parse(await body(req));
    const { interests, ...rest } = d;
    if (interests) {
      await prisma.categoryInterest.deleteMany({ where: { userId } });
      const cats = await prisma.category.findMany({ where: { id: { in: interests } } });
      await prisma.categoryInterest.createMany({ data: cats.map((c) => ({ userId, categoryId: c.id })) });
    }
    return prisma.user.update({ where: { id: userId }, data: rest });
  },
  "PATCH /me/notifications": async ({ req, userId }) => {
    const d = v.notificationSettingsSchema.parse(await body(req));
    return prisma.notificationSettings.upsert({ where: { userId }, create: { userId, ...d }, update: d });
  },
  "POST /me/portfolio": async ({ req, userId }) => {
    if ((await prisma.portfolioItem.count({ where: { userId } })) >= 30) throw new AppError("PORTFOLIO_LIMIT");
    return prisma.portfolioItem.create({ data: { userId, ...v.portfolioSchema.parse(await body(req)) } });
  },
  "DELETE /me/portfolio/:id": async ({ params: [id], userId }) => {
    const r = await prisma.portfolioItem.deleteMany({ where: { id, userId } });
    if (!r.count) throw notFound();
    return { ok: true };
  },
  "GET /me/orders": async ({ userId }) =>
    prisma.order.findMany({ where: { authorId: userId, deletedAt: null }, orderBy: { createdAt: "desc" }, include: { category: true, project: true, _count: { select: { offers: true } } } }),
  "GET /me/offers": async ({ userId }) =>
    prisma.offer.findMany({ where: { freelancerId: userId }, orderBy: { createdAt: "desc" }, include: { order: { include: { project: true } }, history: { orderBy: { createdAt: "asc" } } } }),
  "GET /me/favorites": async ({ userId }) =>
    prisma.favorite.findMany({ where: { userId }, include: { order: { include: { category: true } } } }),
  "GET /me/projects": async ({ userId }) =>
    prisma.project.findMany({ where: { OR: [{ clientId: userId }, { freelancerId: userId }] }, orderBy: { createdAt: "desc" },
      include: { order: true, client: { select: s.publicUserSelect }, freelancer: { select: s.publicUserSelect }, reviews: true } }),

  "GET /categories": async () => prisma.category.findMany({ where: { isActive: true }, orderBy: { nameRu: "asc" } }),

  "GET /orders": async ({ url }) => s.listOrders(prisma, v.orderQuerySchema.parse(Object.fromEntries(url.searchParams))),
  "POST /orders": async ({ req, userId }) => {
    if (!rateLimit(`order:${userId}`, 10, 3600_000)) throw new AppError("RATE_LIMIT", 429);
    return s.createOrder(prisma, userId, v.orderCreateSchema.parse(await body(req)));
  },
  "GET /orders/:id": async ({ params: [id], userId }) => {
    const o = await s.getOrder(prisma, id);
    const fav = await prisma.favorite.findUnique({ where: { userId_orderId: { userId, orderId: id } } });
    const myOffer = await prisma.offer.findUnique({ where: { orderId_freelancerId: { orderId: id, freelancerId: userId } } });
    return { ...o, isFavorite: !!fav, myOffer };
  },
  "PATCH /orders/:id": async ({ req, params: [id], userId }) => s.updateOrder(prisma, userId, id, v.orderUpdateSchema.parse(await body(req))),
  "DELETE /orders/:id": async ({ params: [id], userId }) => { await s.deleteOrder(prisma, userId, id); return { ok: true }; },
  "POST /orders/:id/favorite": async ({ params: [id], userId }) => ({ favorite: await s.toggleFavorite(prisma, userId, id) }),
  "GET /orders/:id/offers": async ({ params: [id], userId }) => {
    const o = await s.getOrder(prisma, id);
    if (o.authorId !== userId) throw forbidden(); // предложения видит только автор
    return prisma.offer.findMany({ where: { orderId: id }, orderBy: { createdAt: "desc" }, include: { freelancer: { select: s.publicUserSelect } } });
  },
  "POST /orders/:id/offers": async ({ req, params: [id], userId }) => {
    if (!rateLimit(`offer:${userId}`, 30, 3600_000)) throw new AppError("RATE_LIMIT", 429);
    return s.createOffer(prisma, userId, id, v.offerCreateSchema.parse(await body(req)));
  },
  "POST /offers/:id/accept": async ({ params: [id], userId }) => s.acceptOffer(prisma, userId, id),
  "POST /offers/:id/reject": async ({ params: [id], userId }) => s.rejectOffer(prisma, userId, id),
  "POST /offers/:id/withdraw": async ({ params: [id], userId }) => s.withdrawOffer(prisma, userId, id),
  "POST /projects/:id/complete": async ({ params: [id], userId }) => s.completeProject(prisma, userId, id),

  "GET /users/:id": async ({ params: [id] }) => {
    const u = await prisma.user.findFirst({ where: { id, isBlocked: false }, select: { ...s.publicUserSelect, portfolio: true } });
    if (!u) throw notFound();
    return u;
  },
  "GET /users/:id/reviews": async ({ params: [id] }) =>
    prisma.review.findMany({ where: { targetId: id, isHidden: false }, orderBy: { createdAt: "desc" },
      include: { author: { select: s.publicUserSelect }, project: { select: { clientId: true, order: { select: { title: true } } } } } }),
  "POST /reviews": async ({ req, userId }) => s.createReview(prisma, userId, v.reviewCreateSchema.parse(await body(req))),
  "POST /reviews/:id/reply": async ({ req, params: [id], userId }) => s.replyToReview(prisma, userId, id, v.reviewReplySchema.parse(await body(req)).reply),

  "POST /complaints": async ({ req, userId }) => {
    if (!rateLimit(`complaint:${userId}`, 10, 86400_000)) throw new AppError("RATE_LIMIT", 429);
    const d = v.complaintSchema.parse(await body(req));
    return prisma.complaint.upsert({ where: { authorId_targetType_targetId: { authorId: userId, targetType: d.targetType, targetId: d.targetId } }, create: { authorId: userId, ...d }, update: {} });
  },

  "GET /conversations": async ({ userId }) => {
    const parts = await prisma.conversationParticipant.findMany({
      where: { userId }, orderBy: { conversation: { updatedAt: "desc" } },
      include: { conversation: { include: {
        participants: { include: { user: { select: s.publicUserSelect } } },
        messages: { orderBy: { createdAt: "desc" }, take: 1 } } } },
    });
    return Promise.all(parts.map(async (p) => ({
      id: p.conversationId,
      peer: p.conversation.participants.find((x) => x.userId !== userId)?.user,
      last: p.conversation.messages[0] ?? null,
      unread: await prisma.message.count({ where: { conversationId: p.conversationId, senderId: { not: userId }, createdAt: { gt: p.lastReadAt } } }),
    })));
  },
  "POST /conversations": async ({ req, userId }) => s.getOrCreateConversation(prisma, userId, z.object({ userId: z.string().max(40) }).parse(await body(req)).userId),
  "GET /conversations/:id/messages": async ({ params: [id], userId, url }) => {
    await s.assertParticipant(prisma, id, userId);
    const after = url.searchParams.get("after");
    const msgs = await prisma.message.findMany({
      where: { conversationId: id, ...(after && { createdAt: { gt: new Date(after) } }) },
      orderBy: { createdAt: "asc" }, take: 200, include: { file: { select: { id: true, name: true, mime: true, size: true } } },
    });
    await prisma.conversationParticipant.update({ where: { conversationId_userId: { conversationId: id, userId } }, data: { lastReadAt: new Date() } });
    const peer = await prisma.conversationParticipant.findFirst({ where: { conversationId: id, userId: { not: userId } } });
    return { messages: msgs, peerReadAt: peer?.lastReadAt };
  },
  "POST /conversations/:id/messages": async ({ req, params: [id], userId }) => {
    if (!rateLimit(`msg:${userId}`, 60, 60_000)) throw new AppError("RATE_LIMIT", 429);
    const d = v.messageSchema.parse(await body(req));
    return s.sendMessage(prisma, userId, id, d.text, d.fileId);
  },
  "POST /files": async ({ req, userId }) => {
    if (!rateLimit(`file:${userId}`, 20, 3600_000)) throw new AppError("RATE_LIMIT", 429);
    const len = Number(req.headers.get("content-length") || 0);
    if (len > MAX_FILE_BYTES + 10_000) throw new AppError("FILE_TOO_LARGE", 413);
    const form = await req.formData();
    const f = form.get("file");
    if (!(f instanceof File)) throw new AppError("NO_FILE");
    const buf = Buffer.from(await f.arrayBuffer());
    try {
      const saved = await saveUpload(buf);
      return prisma.storedFile.create({ data: { ownerId: userId, name: safeName(f.name), mime: saved.mime, size: buf.length, path: saved.path }, select: { id: true, name: true, mime: true, size: true } });
    } catch (e) { throw new AppError((e as Error).message); }
  },

  /* ---------- Админ ---------- */
  "GET /admin/stats": async ({ userId }) => {
    await requireAdmin(userId, "MODERATOR");
    const [users, orders, offers, projects, reviews, complaints] = await Promise.all([
      prisma.user.count(), prisma.order.count({ where: { deletedAt: null } }), prisma.offer.count(),
      prisma.project.count(), prisma.review.count(), prisma.complaint.count({ where: { status: "OPEN" } }),
    ]);
    return { users, orders, offers, projects, reviews, openComplaints: complaints };
  },
  "GET /admin/users": async ({ userId, url }) => {
    await requireAdmin(userId, "MODERATOR");
    const q = url.searchParams.get("q") ?? "";
    return prisma.user.findMany({ where: q ? { OR: [{ username: { contains: q, mode: "insensitive" } }, { firstName: { contains: q, mode: "insensitive" } }] } : {}, take: 100, orderBy: { createdAt: "desc" } });
  },
  "POST /admin/users/:id/block": async ({ req, params: [id], userId }) => {
    const admin = await requireAdmin(userId, "MODERATOR");
    const { blocked, reason } = z.object({ blocked: z.boolean(), reason: z.string().max(500).optional() }).parse(await body(req));
    const target = await prisma.user.findUniqueOrThrow({ where: { id } });
    if (ADMIN_LEVEL[target.adminRole] >= ADMIN_LEVEL[admin.adminRole]) throw forbidden();
    await prisma.user.update({ where: { id }, data: { isBlocked: blocked, blockedReason: reason ?? null } });
    await log(userId, blocked ? "BLOCK_USER" : "UNBLOCK_USER", "USER", id, { reason });
    return { ok: true };
  },
  "POST /admin/users/:id/role": async ({ req, params: [id], userId }) => {
    await requireAdmin(userId, "SUPERADMIN");
    const { role } = z.object({ role: z.enum(["NONE", "MODERATOR", "ADMIN"]) }).parse(await body(req));
    if (id === userId) throw forbidden();
    await prisma.user.update({ where: { id }, data: { adminRole: role } });
    await log(userId, "SET_ROLE", "USER", id, { role });
    return { ok: true };
  },
  "GET /admin/orders": async ({ userId }) => {
    await requireAdmin(userId, "MODERATOR");
    return prisma.order.findMany({ take: 100, orderBy: { createdAt: "desc" }, include: { author: { select: s.publicUserSelect }, category: true, _count: { select: { offers: true } } } });
  },
  "POST /admin/orders/:id/hide": async ({ req, params: [id], userId }) => {
    await requireAdmin(userId, "MODERATOR");
    const { hidden } = z.object({ hidden: z.boolean() }).parse(await body(req));
    await prisma.order.update({ where: { id }, data: { isHidden: hidden } });
    await log(userId, hidden ? "HIDE_ORDER" : "SHOW_ORDER", "ORDER", id);
    return { ok: true };
  },
  "GET /admin/offers": async ({ userId }) => {
    await requireAdmin(userId, "MODERATOR");
    return prisma.offer.findMany({ take: 100, orderBy: { createdAt: "desc" }, include: { order: { select: { title: true } }, freelancer: { select: s.publicUserSelect } } });
  },
  "GET /admin/reviews": async ({ userId }) => {
    await requireAdmin(userId, "MODERATOR");
    return prisma.review.findMany({ take: 100, orderBy: { createdAt: "desc" }, include: { author: { select: s.publicUserSelect }, target: { select: s.publicUserSelect } } });
  },
  /** Модерация отзыва только при наличии жалобы на него. Отзыв скрывается, но остаётся в истории. */
  "POST /admin/reviews/:id/hide": async ({ req, params: [id], userId }) => {
    await requireAdmin(userId, "MODERATOR");
    const { hidden, reason } = z.object({ hidden: z.boolean(), reason: z.string().min(3).max(500) }).parse(await body(req));
    if (hidden && !(await prisma.complaint.findFirst({ where: { targetType: "REVIEW", targetId: id } }))) throw new AppError("NO_COMPLAINT");
    const r = await prisma.review.update({ where: { id }, data: { isHidden: hidden, hiddenReason: reason } });
    await s.recalcRating(prisma, r.targetId);
    await log(userId, hidden ? "HIDE_REVIEW" : "SHOW_REVIEW", "REVIEW", id, { reason });
    return { ok: true };
  },
  "GET /admin/complaints": async ({ userId }) => {
    await requireAdmin(userId, "MODERATOR");
    return prisma.complaint.findMany({ orderBy: [{ status: "asc" }, { createdAt: "desc" }], take: 200, include: { author: { select: s.publicUserSelect } } });
  },
  "POST /admin/complaints/:id/resolve": async ({ req, params: [id], userId }) => {
    await requireAdmin(userId, "MODERATOR");
    const d = z.object({ status: z.enum(["RESOLVED", "REJECTED"]), resolution: z.string().max(1000).optional() }).parse(await body(req));
    await prisma.complaint.update({ where: { id }, data: d });
    await log(userId, "RESOLVE_COMPLAINT", "COMPLAINT", id, d);
    return { ok: true };
  },
  "GET /admin/categories": async ({ userId }) => { await requireAdmin(userId, "ADMIN"); return prisma.category.findMany({ orderBy: { nameRu: "asc" } }); },
  "POST /admin/categories": async ({ req, userId }) => {
    await requireAdmin(userId, "ADMIN");
    const d = z.object({ slug: z.string().regex(/^[a-z0-9-]{2,40}$/), nameRu: z.string().min(2).max(60), nameKy: z.string().min(2).max(60), nameEn: z.string().min(2).max(60) }).parse(await body(req));
    const c = await prisma.category.create({ data: d });
    await log(userId, "CREATE_CATEGORY", "CATEGORY", c.id, d);
    return c;
  },
  "POST /admin/categories/:id/toggle": async ({ params: [id], userId }) => {
    await requireAdmin(userId, "ADMIN");
    const c = await prisma.category.findUniqueOrThrow({ where: { id } });
    await prisma.category.update({ where: { id }, data: { isActive: !c.isActive } });
    await log(userId, "TOGGLE_CATEGORY", "CATEGORY", id, { isActive: !c.isActive });
    return { ok: true };
  },
  "GET /admin/logs": async ({ userId }) => {
    await requireAdmin(userId, "ADMIN");
    return prisma.adminLog.findMany({ take: 200, orderBy: { createdAt: "desc" }, include: { admin: { select: { firstName: true, username: true } } } });
  },
};

const compiled = Object.entries(routes).map(([key, handler]) => {
  const [method, pattern] = key.split(" ");
  const re = new RegExp("^" + pattern.replace(/:[a-z]+/g, "([A-Za-z0-9_-]{1,40})") + "$");
  return { method, re, handler };
});

export async function handle(req: Request, path: string): Promise<Response> {
  const url = new URL(req.url);
  const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  try {
    if (!rateLimit(`ip:${ip}`, 300, 60_000)) throw new AppError("RATE_LIMIT", 429);

    if (path === "/health" && req.method === "GET") {
      await prisma.$queryRaw`SELECT 1`; // заодно проверяем, что база жива
      const r = json({ ok: true });
      r.headers.set("access-control-allow-origin", "*");
      return r;
    }
    // Вход в APK через бота
    if (path === "/auth/app/start" && req.method === "POST") {
      if (!rateLimit(`applogin:${ip}`, 10, 60_000)) throw new AppError("RATE_LIMIT", 429);
      const { code, secret } = await startAppLogin(prisma);
      const bot = process.env.BOT_USERNAME;
      if (!bot) throw new AppError("BOT_USERNAME_NOT_SET", 500);
      return json({ code, secret, botUrl: `https://t.me/${bot}?start=login_${code}`, tgUrl: `tg://resolve?domain=${bot}&start=login_${code}` });
    }
    if (path === "/auth/app/poll" && req.method === "POST") {
      if (!rateLimit(`apppoll:${ip}`, 120, 60_000)) throw new AppError("RATE_LIMIT", 429);
      const { code, secret } = z.object({ code: z.string().max(40), secret: z.string().max(80) }).parse(await body(req));
      const r = await pollAppLogin(prisma, code, secret);
      if (typeof r === "string") return json({ status: r });
      const user = await prisma.user.findUnique({ where: { id: r.userId } });
      if (!user || user.isBlocked) throw new AppError("USER_BLOCKED", 403);
      return json({ status: "ok", token: await createSession(user.id), user });
    }
    // Проверка сохранённой сессии в APK
    if (path === "/auth/session" && req.method === "GET") {
      const userId = await auth(req);
      return json({ user: await prisma.user.findUnique({ where: { id: userId } }) });
    }
    // Вход: проверка initData на сервере → JWT сессия
    if (path === "/auth/telegram" && req.method === "POST") {
      if (!rateLimit(`auth:${ip}`, 20, 60_000)) throw new AppError("RATE_LIMIT", 429);
      const { initData } = z.object({ initData: z.string().max(4096) }).parse(await body(req));
      const { user: tg } = verifyInitData(initData, process.env.BOT_TOKEN!, Number(process.env.INIT_DATA_MAX_AGE || 86400));
      const user = await s.upsertTelegramUser(prisma, tg);
      return json({ token: await createSession(user.id), user });
    }
    // Отдача файла только участникам диалога, где он отправлен (или владельцу)
    const fm = path.match(/^\/files\/([A-Za-z0-9_-]{1,40})$/);
    if (fm && req.method === "GET") {
      const userId = await readSession(url.searchParams.get("t"));
      if (!userId) throw new AppError("UNAUTHORIZED", 401);
      const f = await prisma.storedFile.findUnique({ where: { id: fm[1] }, include: { messages: { select: { conversationId: true } } } });
      if (!f) throw notFound();
      if (f.ownerId !== userId) {
        const ok = await prisma.conversationParticipant.findFirst({ where: { userId, conversationId: { in: f.messages.map((m) => m.conversationId) } } });
        if (!ok) throw notFound();
      }
      const data = await readFile(path_join(f.path));
      return new Response(data, { headers: { "content-type": f.mime, "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`, "x-content-type-options": "nosniff" } });
    }

    for (const r of compiled) {
      if (r.method !== req.method) continue;
      const m = path.match(r.re);
      if (!m) continue;
      const userId = await auth(req);
      return json(await r.handler({ req, params: m.slice(1), url, ip, userId }));
    }
    throw notFound();
  } catch (e) {
    if (e instanceof AppError) return json({ error: e.code }, e.status);
    if (e instanceof InitDataError) return json({ error: "INVALID_INIT_DATA" }, 401);
    if (e instanceof ZodError) return json({ error: "VALIDATION", issues: e.issues.map((i) => ({ path: i.path, message: i.message })) }, 400);
    if (e instanceof SyntaxError) return json({ error: "BAD_JSON" }, 400);
    console.error("[api]", req.method, path, e);
    return json({ error: "INTERNAL" }, 500);
  }
}

function path_join(rel: string) {
  const base = path.resolve(process.env.UPLOAD_DIR || "./uploads");
  const full = path.resolve(base, rel);
  if (!full.startsWith(base + path.sep)) throw forbidden();
  return full;
}
