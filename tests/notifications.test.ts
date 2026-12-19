import { describe, expect, it } from "vitest";
import { backoffMs, MAX_ATTEMPTS, renderNotification } from "../src/server/notifications";
import { processBatch, type Sender } from "../worker/process";

/** Мини-фейк Prisma для очереди уведомлений */
function fakeDb(rows: any[]) {
  const db: any = {
    notification: {
      findMany: async ({ where }: any) => rows.filter((r) => r.status === where.status && r.nextTryAt <= where.nextTryAt.lte).slice(0, 20).map((r) => ({ ...r })),
      updateMany: async ({ where, data }: any) => {
        const r = rows.find((x) => x.id === where.id && x.status === where.status && x.attempts === where.attempts);
        if (!r) return { count: 0 };
        r.attempts += data.attempts.increment; return { count: 1 };
      },
      update: async ({ where, data }: any) => Object.assign(rows.find((x) => x.id === where.id), data),
    },
  };
  return db;
}
const row = (id: string, extra: any = {}) => ({ id, type: "NEW_OFFER", payload: { orderId: "o1", title: "Сайт", price: 5000, days: 3 }, status: "PENDING", attempts: 0, nextTryAt: new Date(0), user: { telegramId: 42n, isBlocked: false }, ...extra });

describe("Очередь уведомлений", () => {
  it("отправляет и помечает SENT", async () => {
    const rows = [row("n1")]; const sent: string[] = [];
    const send: Sender = async (_c, text) => { sent.push(text); return { ok: true }; };
    await processBatch(fakeDb(rows), send);
    expect(rows[0].status).toBe("SENT");
    expect(sent[0]).toContain("Новое предложение");
  });
  it("временная ошибка — повтор с задержкой, затем FAILED после лимита", async () => {
    const rows = [row("n1")]; const send: Sender = async () => ({ ok: false, permanent: false, error: "timeout" });
    const now = new Date(1_000_000);
    await processBatch(fakeDb(rows), send, now);
    expect(rows[0].status).toBe("PENDING");
    expect(rows[0].attempts).toBe(1);
    expect((rows[0] as any).nextTryAt.getTime()).toBe(now.getTime() + backoffMs(1));
    for (let i = 1; i < MAX_ATTEMPTS; i++) { (rows[0] as any).nextTryAt = new Date(0); await processBatch(fakeDb(rows), send, now); }
    expect(rows[0].status).toBe("FAILED");
  });
  it("постоянная ошибка (бот заблокирован) — без повторов", async () => {
    const rows = [row("n1")];
    await processBatch(fakeDb(rows), async () => ({ ok: false, permanent: true, error: "Forbidden" }));
    expect(rows[0].status).toBe("FAILED"); expect(rows[0].attempts).toBe(1);
  });
  it("заблокированному пользователю не отправляем", async () => {
    const rows = [row("n1", { user: { telegramId: 1n, isBlocked: true } })]; let calls = 0;
    await processBatch(fakeDb(rows), async () => { calls++; return { ok: true }; });
    expect(calls).toBe(0); expect(rows[0].status).toBe("FAILED");
  });
  it("одна запись не отправляется дважды при гонке воркеров", async () => {
    const rows = [row("n1")]; let calls = 0;
    const send: Sender = async () => { calls++; await new Promise((r) => setTimeout(r, 5)); return { ok: true }; };
    const db = fakeDb(rows);
    await Promise.all([processBatch(db, send), processBatch(db, send)]);
    expect(calls).toBe(1);
  });
  it("тексты уведомлений без эмодзи", () => {
    const t = renderNotification("NEW_REVIEW", { rating: 4 });
    expect(t).toBe("Новый отзыв: ★★★★☆");
    expect(/\p{Extended_Pictographic}/u.test(renderNotification("OFFER_ACCEPTED", { title: "x" }))).toBe(false);
  });
});
