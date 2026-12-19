import { describe, expect, it } from "vitest";
import { InitDataError, signInitData, verifyInitData } from "../src/lib/telegram-auth";

const TOKEN = "123456:TEST_TOKEN";
const now = 1_766_000_000;
const user = JSON.stringify({ id: 777, first_name: "Батыр", username: "kg_bat" });
const valid = () => signInitData({ auth_date: String(now - 10), query_id: "AAA", user }, TOKEN);

describe("Telegram initData", () => {
  it("принимает корректно подписанные данные", () => {
    const r = verifyInitData(valid(), TOKEN, 86400, now);
    expect(r.user.id).toBe(777);
    expect(r.user.first_name).toBe("Батыр");
  });
  it("отклоняет подделанного пользователя (подмена ID)", () => {
    const forged = valid().replace(encodeURIComponent('"id":777'), encodeURIComponent('"id":1'));
    expect(() => verifyInitData(forged, TOKEN, 86400, now)).toThrow(InitDataError);
  });
  it("отклоняет подпись чужим токеном", () => {
    const other = signInitData({ auth_date: String(now), user }, "999:OTHER");
    expect(() => verifyInitData(other, TOKEN, 86400, now)).toThrow("bad signature");
  });
  it("отклоняет устаревший auth_date", () => {
    const old = signInitData({ auth_date: String(now - 90000), user }, TOKEN);
    expect(() => verifyInitData(old, TOKEN, 86400, now)).toThrow("expired");
  });
  it("отклоняет auth_date из будущего", () => {
    const fut = signInitData({ auth_date: String(now + 3600), user }, TOKEN);
    expect(() => verifyInitData(fut, TOKEN, 86400, now)).toThrow("future");
  });
  it("отклоняет данные без hash / без user / пустые", () => {
    expect(() => verifyInitData(`auth_date=${now}&user=${encodeURIComponent(user)}`, TOKEN, 86400, now)).toThrow("no hash");
    expect(() => verifyInitData(signInitData({ auth_date: String(now) }, TOKEN), TOKEN, 86400, now)).toThrow("no user");
    expect(() => verifyInitData("", TOKEN, 86400, now)).toThrow(InitDataError);
  });
  it("отклоняет невалидный id пользователя", () => {
    const bad = signInitData({ auth_date: String(now), user: JSON.stringify({ id: -5, first_name: "x" }) }, TOKEN);
    expect(() => verifyInitData(bad, TOKEN, 86400, now)).toThrow("bad user id");
  });
});
