import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { PrismaClient } from "@prisma/client";

const TTL_MS = 5 * 60_000;
const sha = (s: string) => createHash("sha256").update(s).digest();

/** Шаг 1 (APK): создать код. code уходит в ссылку на бота, secret остаётся только в приложении. */
export async function startAppLogin(db: PrismaClient) {
  const code = randomBytes(12).toString("base64url"); // 16 символов, подходит для /start
  const secret = randomBytes(24).toString("base64url");
  await db.loginCode.create({ data: { code, secretHash: sha(secret).toString("hex"), expiresAt: new Date(Date.now() + TTL_MS) } });
  return { code, secret };
}

/** Шаг 2 (бот): пользователь нажал «Подтвердить». */
export async function confirmAppLogin(db: PrismaClient, code: string, userId: string) {
  const r = await db.loginCode.updateMany({ where: { code, userId: null, usedAt: null, expiresAt: { gt: new Date() } }, data: { userId } });
  return r.count === 1;
}

/** Шаг 3 (APK): опрос. Код одноразовый, без secret выдать сессию нельзя. */
export async function pollAppLogin(db: PrismaClient, code: string, secret: string): Promise<"pending" | "expired" | { userId: string }> {
  const lc = await db.loginCode.findUnique({ where: { code } });
  if (!lc) return "expired";
  const a = Buffer.from(lc.secretHash, "hex"), b = sha(secret);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return "expired";
  if (lc.usedAt || lc.expiresAt < new Date()) return "expired";
  if (!lc.userId) return "pending";
  const used = await db.loginCode.updateMany({ where: { code, usedAt: null }, data: { usedAt: new Date() } });
  return used.count === 1 ? { userId: lc.userId } : "expired";
}
