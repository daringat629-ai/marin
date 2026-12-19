import { describe, expect, it } from "vitest";
import { detectMime, safeName } from "../src/server/files";
import { rateLimit } from "../src/lib/rate-limit";
import { offerCreateSchema, orderCreateSchema, portfolioSchema } from "../src/lib/validators";

describe("Загрузка файлов", () => {
  it("определяет тип по сигнатуре, а не по имени", () => {
    expect(detectMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))?.mime).toBe("image/png");
    expect(detectMime(Buffer.from("%PDF-1.7 hello world"))?.mime).toBe("application/pdf");
    expect(detectMime(Buffer.from("<script>alert(1)</script>"))).toBeNull();
    expect(detectMime(Buffer.from("MZ\x90\x00 executable...."))).toBeNull();
  });
  it("очищает имя файла", () => {
    expect(safeName("../../etc/passwd")).not.toContain("/");
    expect(safeName("отчёт <x>.pdf")).toBe("отчёт _x_.pdf");
  });
});

describe("Rate limiting", () => {
  it("блокирует после лимита и отпускает после окна", () => {
    const k = "t:" + Math.random();
    for (let i = 0; i < 3; i++) expect(rateLimit(k, 3, 1000, 1000)).toBe(true);
    expect(rateLimit(k, 3, 1000, 1500)).toBe(false);
    expect(rateLimit(k, 3, 1000, 2100)).toBe(true);
  });
});

describe("Валидация входных данных", () => {
  const order = { title: "Лендинг для кофейни", description: "Нужен одностраничный сайт с меню и картой", categoryId: "c1", budget: 15000, skills: ["Figma"] };
  it("принимает корректный заказ, валюта по умолчанию KGS", () => {
    expect(orderCreateSchema.parse(order).currency).toBe("KGS");
  });
  it("отклоняет короткие и слишком длинные поля, отрицательный бюджет", () => {
    expect(() => orderCreateSchema.parse({ ...order, title: "abc" })).toThrow();
    expect(() => orderCreateSchema.parse({ ...order, description: "x".repeat(5001) })).toThrow();
    expect(() => orderCreateSchema.parse({ ...order, budget: -1 })).toThrow();
  });
  it("предложение: цена и срок — положительные целые", () => {
    expect(() => offerCreateSchema.parse({ price: 0, days: 3, message: "Сделаю качественно" })).toThrow();
    expect(() => offerCreateSchema.parse({ price: 100, days: 1.5, message: "Сделаю качественно" })).toThrow();
    expect(offerCreateSchema.parse({ price: 100, days: 3, message: "Сделаю качественно" }).price).toBe(100);
  });
  it("портфолио: запрещает javascript: ссылки (XSS)", () => {
    expect(() => portfolioSchema.parse({ title: "x", url: "javascript:alert(1)" })).toThrow();
    expect(portfolioSchema.parse({ title: "x", url: "https://behance.net/a" }).url).toBe("https://behance.net/a");
  });
});
