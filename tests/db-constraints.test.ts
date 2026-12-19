/**
 * Проверка гарантий на уровне PostgreSQL по реальной миграции.
 * Запуск: TEST_PG_URL=postgresql://... npm test  (без переменной — пропускается)
 */
import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_PG_URL;
const d = url ? describe : describe.skip;

d("PostgreSQL: целостность данных", () => {
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  const q = (s: string, p: unknown[] = []) => pool.query(s, p);

  beforeAll(async () => {
    await q("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    await q(readFileSync("prisma/migrations/20261219000000_init/migration.sql", "utf8"));
    await q(`INSERT INTO "User"(id,"telegramId","firstName","updatedAt") VALUES ('c',1,'Client',now()),('f1',2,'F1',now()),('f2',3,'F2',now()),('x',4,'X',now())`);
    await q(`INSERT INTO "Category"(id,slug,"nameRu","nameKy","nameEn") VALUES ('cat','dev','Разработка','Иштеп чыгуу','Dev')`);
    await q(`INSERT INTO "Order"(id,title,description,"categoryId","authorId",skills,"updatedAt",status) VALUES ('o1','Сайт','Нужен сайт для кофейни','cat','c','{}',now(),'IN_REVIEW')`);
    await q(`INSERT INTO "Offer"(id,"orderId","freelancerId",price,days,message,"updatedAt") VALUES ('of1','o1','f1',5000,3,'Сделаю',now()),('of2','o1','f2',4000,5,'Сделаю',now())`);
  });
  afterAll(() => pool.end());

  it("один фрилансер — одно предложение на заказ", async () => {
    await expect(q(`INSERT INTO "Offer"(id,"orderId","freelancerId",price,days,message,"updatedAt") VALUES ('dup','o1','f1',1,1,'x',now())`)).rejects.toThrow(/unique/);
  });

  it("гонка двух принятий: условный UPDATE пропускает только одно", async () => {
    const accept = async (offerId: string) => {
      const c = await pool.connect();
      try {
        await c.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
        const r = await c.query(`UPDATE "Order" SET status='IN_PROGRESS' WHERE id='o1' AND status IN ('OPEN','IN_REVIEW') AND "deletedAt" IS NULL`);
        if (r.rowCount !== 1) { await c.query("ROLLBACK"); return "taken"; }
        await c.query(`UPDATE "Offer" SET status='ACCEPTED' WHERE id=$1`, [offerId]);
        const fl = await c.query(`SELECT "freelancerId" FROM "Offer" WHERE id=$1`, [offerId]);
        await c.query(`INSERT INTO "Project"(id,"orderId","clientId","freelancerId","offerId",price) VALUES ($1,'o1','c',$2,$1,1)`, ["p_" + offerId, fl.rows[0].freelancerId]);
        await c.query("COMMIT"); return "ok";
      } catch { await c.query("ROLLBACK"); return "conflict"; } finally { c.release(); }
    };
    const res = await Promise.all([accept("of1"), accept("of2")]);
    expect(res.filter((x) => x === "ok")).toHaveLength(1);
    expect((await q(`SELECT count(*)::int n FROM "Project" WHERE "orderId"='o1'`)).rows[0].n).toBe(1);
  });

  it("второй проект на тот же заказ невозможен", async () => {
    await expect(q(`INSERT INTO "Project"(id,"orderId","clientId","freelancerId","offerId",price) VALUES ('p9','o1','c','f2','of2',1)`)).rejects.toThrow(/unique/);
  });

  it("отзывы: один на участника по проекту, оценка 1..5, без самооценки", async () => {
    const p = (await q(`SELECT id,"freelancerId" FROM "Project" LIMIT 1`)).rows[0];
    await q(`INSERT INTO "Review"(id,"projectId","authorId","targetId",rating,text) VALUES ('r1',$1,'c',$2,5,'Отлично')`, [p.id, p.freelancerId]);
    await expect(q(`INSERT INTO "Review"(id,"projectId","authorId","targetId",rating,text) VALUES ('r2',$1,'c',$2,1,'Ещё раз')`, [p.id, p.freelancerId])).rejects.toThrow(/unique/);
    await expect(q(`INSERT INTO "Review"(id,"projectId","authorId","targetId",rating,text) VALUES ('r3',$1,$2,'c',7,'x')`, [p.id, p.freelancerId])).rejects.toThrow(/check/);
    await expect(q(`INSERT INTO "Review"(id,"projectId","authorId","targetId",rating,text) VALUES ('r4',$1,$2,$2,5,'x')`, [p.id, p.freelancerId])).rejects.toThrow(/check/);
  });

  it("уведомления не дублируются по dedupeKey", async () => {
    await q(`INSERT INTO "Notification"(id,"userId",type,payload,"dedupeKey") VALUES ('n1','c','NEW_OFFER','{}','new_offer:of1') ON CONFLICT ("dedupeKey") DO NOTHING`);
    await q(`INSERT INTO "Notification"(id,"userId",type,payload,"dedupeKey") VALUES ('n2','c','NEW_OFFER','{}','new_offer:of1') ON CONFLICT ("dedupeKey") DO NOTHING`);
    expect((await q(`SELECT count(*)::int n FROM "Notification"`)).rows[0].n).toBe(1);
  });

  it("одна жалоба от пользователя на объект", async () => {
    await q(`INSERT INTO "Complaint"(id,"authorId","targetType","targetId",reason) VALUES ('cm1','x','ORDER','o1','спам')`);
    await expect(q(`INSERT INTO "Complaint"(id,"authorId","targetType","targetId",reason) VALUES ('cm2','x','ORDER','o1','спам')`)).rejects.toThrow(/unique/);
  });
});
