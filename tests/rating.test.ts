import { describe, expect, it } from "vitest";
import { checkReviewAllowed, computeRating } from "../src/lib/rating";

describe("Расчёт рейтинга", () => {
  it("среднее с округлением до сотых", () => {
    expect(computeRating([5, 4, 4])).toEqual({ avg: 4.33, count: 3 });
    expect(computeRating([])).toEqual({ avg: 0, count: 0 });
  });
  it("игнорирует недопустимые значения", () => {
    expect(computeRating([5, 0, 6, 3.5, 1])).toEqual({ avg: 3, count: 2 });
  });
});

const base = { projectStatus: "COMPLETED" as const, clientId: "c", freelancerId: "f", authorId: "c", alreadyReviewed: false, rating: 5 };
describe("Правила отзывов", () => {
  it("заказчик оценивает исполнителя и наоборот", () => {
    expect(checkReviewAllowed(base)).toEqual({ ok: true, targetId: "f" });
    expect(checkReviewAllowed({ ...base, authorId: "f" })).toEqual({ ok: true, targetId: "c" });
  });
  it("только после завершения", () => {
    expect(checkReviewAllowed({ ...base, projectStatus: "ACTIVE" })).toMatchObject({ ok: false, error: "PROJECT_NOT_COMPLETED" });
  });
  it("посторонний не может оставить отзыв", () => {
    expect(checkReviewAllowed({ ...base, authorId: "x" })).toMatchObject({ ok: false, error: "NOT_PARTICIPANT" });
  });
  it("повторный отзыв запрещён", () => {
    expect(checkReviewAllowed({ ...base, alreadyReviewed: true })).toMatchObject({ ok: false, error: "ALREADY_REVIEWED" });
  });
  it("оценка только 1..5", () => {
    expect(checkReviewAllowed({ ...base, rating: 0 })).toMatchObject({ ok: false });
    expect(checkReviewAllowed({ ...base, rating: 6 })).toMatchObject({ ok: false });
    expect(checkReviewAllowed({ ...base, rating: 4.5 })).toMatchObject({ ok: false });
  });
  it("самооценка запрещена", () => {
    expect(checkReviewAllowed({ ...base, clientId: "c", freelancerId: "c" })).toMatchObject({ ok: false, error: "SELF_REVIEW" });
  });
});
