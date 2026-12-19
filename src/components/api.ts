"use client";

let token: string | null = null;

declare global {
  interface Window { Telegram?: { WebApp: any } }
}
export const tg = () => (typeof window !== "undefined" ? window.Telegram?.WebApp : undefined);

const store = {
  get: () => { try { return localStorage.getItem("fh-token"); } catch { return null; } },
  set: (t: string | null) => { try { t ? localStorage.setItem("fh-token", t) : localStorage.removeItem("fh-token"); } catch {} },
};
export const logout = () => { token = null; store.set(null); };

export async function login(): Promise<any> {
  const initData = tg()?.initData;
  if (!initData) {
    // APK / браузер: пробуем сохранённую сессию
    const saved = store.get();
    if (!saved) throw new Error("NEED_APP_LOGIN");
    token = saved;
    try { return (await api("/auth/session")).user; }
    catch (e) { if ((e as Error).message === "UNAUTHORIZED") { logout(); throw new Error("NEED_APP_LOGIN"); } throw e; }
  }
  if (typeof navigator !== "undefined" && !navigator.onLine) { setNet("offline"); throw new Error("OFFLINE"); }
  let r: Response;
  try { r = await fetch("/api/auth/telegram", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ initData }), signal: AbortSignal.timeout(15000) }); }
  catch { setNet(navigator.onLine ? "server" : "offline"); throw new Error(navigator.onLine ? "SERVER_DOWN" : "OFFLINE"); }
  if (r.status >= 500) { setNet("server"); throw new Error("SERVER_DOWN"); }
  setNet("online");
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "AUTH_FAILED");
  token = d.token;
  return d.user;
}

/** Вход в APK через бота */
export async function appLoginStart(): Promise<{ code: string; secret: string; botUrl: string; tgUrl: string }> {
  return api("/auth/app/start", { method: "POST" });
}
export async function appLoginPoll(code: string, secret: string): Promise<"pending" | "expired" | any> {
  const r = await api("/auth/app/poll", { body: { code, secret } });
  if (r.status === "ok") { token = r.token; store.set(r.token); return r.user; }
  return r.status;
}

export const fileUrl = (id: string) => `/api/files/${id}?t=${encodeURIComponent(token ?? "")}`;

/* ---- Состояние сети: офлайн, если браузер так говорит или сервер недоступен ---- */
type NetState = "online" | "offline" | "server";
let net: NetState = typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "online";
const subs = new Set<(s: NetState) => void>();
export const netState = () => net;
export const onNet = (f: (s: NetState) => void) => { subs.add(f); return () => { subs.delete(f); }; };
function setNet(s: NetState) { if (s !== net) { net = s; subs.forEach((f) => f(s)); } }
if (typeof window !== "undefined") {
  window.addEventListener("offline", () => setNet("offline"));
  window.addEventListener("online", () => { setNet("online"); ping(); });
}
/** Проверка, что наш сервер (Docker-шлюз) отвечает */
export async function ping() {
  try {
    const r = await fetch("/api/health", { cache: "no-store", signal: AbortSignal.timeout(5000) });
    setNet(r.ok ? "online" : "server");
  } catch { setNet(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "server"); }
  return net;
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  if (typeof navigator !== "undefined" && !navigator.onLine) { setNet("offline"); throw new Error("OFFLINE"); }
  let r: Response;
  try {
    r = await fetch(`/api${path}`, {
    method: opts.method ?? (opts.body || opts.form ? "POST" : "GET"),
    headers: { authorization: `Bearer ${token}`, ...(opts.body ? { "content-type": "application/json" } : {}) },
    body: opts.form ?? (opts.body ? JSON.stringify(opts.body) : undefined),
    signal: AbortSignal.timeout(opts.form ? 60000 : 15000),
  });
  } catch {
    // сеть оборвалась или сервер не отвечает
    setNet(navigator.onLine ? "server" : "offline");
    throw new Error(navigator.onLine ? "SERVER_DOWN" : "OFFLINE");
  }
  if (r.status >= 502 && r.status <= 504) { setNet("server"); throw new Error("SERVER_DOWN"); }
  setNet("online");
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(d.error || "ERROR", d.issues);
  return d;
}

export class ApiError extends Error {
  constructor(public code: string, public issues?: { path: string[]; message: string }[]) { super(code); }
}

const MSG: Record<string, string> = {
  RATE_LIMIT: "Слишком часто. Подождите немного.", VALIDATION: "Проверьте поля формы.", FORBIDDEN: "Нет доступа.",
  NOT_FOUND: "Не найдено.", OFFER_EXISTS: "Вы уже отправили предложение.", OWN_ORDER: "Это ваш заказ.",
  ORDER_CLOSED: "Заказ закрыт.", ORDER_ALREADY_TAKEN: "Исполнитель уже выбран.", ALREADY_REVIEWED: "Вы уже оставили отзыв.",
  FILE_TOO_LARGE: "Файл больше 10 МБ.", FILE_TYPE_NOT_ALLOWED: "Разрешены PNG, JPG, WEBP, PDF, ZIP.", USER_BLOCKED: "Аккаунт заблокирован.",
  INVALID_INIT_DATA: "Не удалось подтвердить вход через Telegram.", NO_TELEGRAM: "Откройте приложение через Telegram-бота.",
  OFFLINE: "Нет подключения к интернету.", SERVER_DOWN: "Сервер временно недоступен. Попробуйте позже.",
  ORDER_LOCKED: "Заказ уже в работе — редактирование недоступно.", NO_COMPLAINT: "Нет жалобы на этот отзыв.",
};
export const errText = (e: unknown) => MSG[(e as Error)?.message] ?? "Что-то пошло не так.";
