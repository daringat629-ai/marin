import { createHmac, timingSafeEqual } from "node:crypto";

export type TelegramUser = {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  photo_url?: string;
};

export class InitDataError extends Error {}

/**
 * Проверка Telegram WebApp initData по официальному алгоритму:
 * secret = HMAC_SHA256(key="WebAppData", bot_token)
 * hash   = HMAC_SHA256(key=secret, data_check_string)
 * Данные пользователя берутся ТОЛЬКО из проверенной строки.
 */
export function verifyInitData(
  initData: string,
  botToken: string,
  maxAgeSec = 24 * 3600,
  nowSec = Math.floor(Date.now() / 1000),
): { user: TelegramUser; authDate: number } {
  if (!initData || !botToken) throw new InitDataError("empty");
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash || !/^[a-f0-9]{64}$/.test(hash)) throw new InitDataError("no hash");
  params.delete("hash");

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");

  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const expected = createHmac("sha256", secret).update(dataCheckString).digest();
  const got = Buffer.from(hash, "hex");
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) {
    throw new InitDataError("bad signature");
  }

  const authDate = Number(params.get("auth_date"));
  if (!Number.isFinite(authDate) || authDate <= 0) throw new InitDataError("no auth_date");
  if (nowSec - authDate > maxAgeSec) throw new InitDataError("expired");
  if (authDate - nowSec > 60) throw new InitDataError("future auth_date");

  const rawUser = params.get("user");
  if (!rawUser) throw new InitDataError("no user");
  let user: TelegramUser;
  try {
    user = JSON.parse(rawUser);
  } catch {
    throw new InitDataError("bad user json");
  }
  if (!Number.isSafeInteger(user.id) || user.id <= 0) throw new InitDataError("bad user id");
  return { user, authDate };
}

/** Утилита для тестов и локальной разработки — подписывает initData. */
export function signInitData(fields: Record<string, string>, botToken: string): string {
  const dcs = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const hash = createHmac("sha256", secret).update(dcs).digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
}
