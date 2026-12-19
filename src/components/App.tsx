"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api, appLoginPoll, appLoginStart, errText, fileUrl, login, logout, netState, onNet, ping, tg } from "./api";
import { CAT_ART, I, Stars } from "./icons";

/* ================= Навигация ================= */
type Nav = { path: string; go: (p: string) => void; back: () => void; me: any; setMe: (u: any) => void; toast: (t: string) => void; theme: "light" | "dark"; setTheme: (t: "light" | "dark") => void };
const NavCtx = createContext<Nav>(null as any);
const useNav = () => useContext(NavCtx);

const STATUS: Record<string, string> = {
  OPEN: "Открыт", IN_REVIEW: "Рассмотрение", IN_PROGRESS: "В работе", COMPLETED: "Завершён", CANCELLED: "Отменён",
  PENDING: "Ожидает", ACCEPTED: "Принято", REJECTED: "Отклонено", WITHDRAWN: "Отозвано", ACTIVE: "Активен",
};
const CUR: Record<string, string> = { KGS: "сом", USD: "$", RUB: "₽", KZT: "₸" };
const money = (n?: number | null, c = "KGS") => (n == null ? "Договорной" : `${n.toLocaleString("ru-RU")} ${CUR[c] ?? c}`);
const date = (d: string) => new Date(d).toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
const time = (d: string) => new Date(d).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
const haptic = (t: "light" | "medium" = "light") => tg()?.HapticFeedback?.impactOccurred(t);

function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const reload = useCallback(() => { setErr(null); fn().then(setData).catch((e) => setErr(errText(e))); }, deps); // eslint-disable-line
  useEffect(reload, [reload]);
  return { data, err, reload, setData };
}

export default function App() {
  const [path, setPath] = useState("/");
  const [stack, setStack] = useState<string[]>([]);
  const [me, setMe] = useState<any>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [toastText, setToast] = useState<string | null>(null);
  const [theme, setThemeState] = useState<"light" | "dark">("light");

  const applyTheme = (t: "light" | "dark") => {
    setThemeState(t); document.documentElement.dataset.theme = t;
    const w = tg(); const bg = t === "light" ? "#f3f5f4" : "#0a0d0c";
    w?.setHeaderColor?.(bg); w?.setBackgroundColor?.(bg);
  };
  const setTheme = (t: "light" | "dark") => { applyTheme(t); try { localStorage.setItem("fh-theme", t); } catch {} };

  useEffect(() => {
    const w = tg();
    let saved: string | null = null; try { saved = localStorage.getItem("fh-theme"); } catch {}
    applyTheme(saved === "dark" || saved === "light" ? saved : w?.colorScheme === "dark" ? "dark" : "light");
    if (w) {
      w.ready(); w.expand();
      w.onEvent?.("themeChanged", () => { let s: string | null = null; try { s = localStorage.getItem("fh-theme"); } catch {} if (!s) applyTheme(w.colorScheme === "dark" ? "dark" : "light"); });
    }
    setPath(window.location.pathname || "/");
    let logged = false;
    const tryLogin = () => login().then((u) => { logged = true; setFatal(null); setMe(u); }).catch((e) => {
      const m = (e as Error).message;
      setFatal(m === "OFFLINE" || m === "SERVER_DOWN" ? "NET" : m === "NEED_APP_LOGIN" ? "LOGIN" : errText(e));
    });
    tryLogin();
    // вход не удался из-за сети — повторяем сами, когда связь вернётся
    return onNet((s) => { if (s === "online" && !logged) tryLogin(); });
  }, []); // eslint-disable-line

  const go = useCallback((p: string) => { haptic(); setStack((s) => [...s, path]); setPath(p); window.history.replaceState(null, "", p); window.scrollTo(0, 0); }, [path]);
  const back = useCallback(() => {
    setStack((s) => { const prev = s[s.length - 1] ?? "/"; setPath(prev); window.history.replaceState(null, "", prev); return s.slice(0, -1); });
  }, []);
  const toast = useCallback((t: string) => { setToast(t); setTimeout(() => setToast(null), 2200); }, []);

  useEffect(() => {
    const bb = tg()?.BackButton; if (!bb) return;
    if (stack.length) { bb.show(); bb.onClick(back); } else bb.hide();
    return () => bb.offClick(back);
  }, [stack, back]);

  if (fatal === "LOGIN") return <AppLogin onDone={(u) => { setFatal(null); setMe(u); }} theme={theme} setTheme={setTheme} />;
  if (fatal === "NET") return <div className="safe-top pt-10"><div className="flex justify-center"><Logo /></div><NetGuard>{null}</NetGuard></div>;
  if (fatal) return <Center><Logo big /><p className="mt-6 mute text-center px-8">{fatal}</p></Center>;
  if (!me) return <Center><div className="animate-pulse"><Logo big /></div></Center>;

  return (
    <NavCtx.Provider value={{ path, go, back, me, setMe, toast, theme, setTheme }}>
      <div className="md:flex md:gap-6 md:p-6 max-w-[1400px] mx-auto">
        <Sidebar />
        <main className="flex-1 min-w-0 min-h-screen safe-top pb-28 md:pb-6">
          <TopBar />
          <NetGuard><div key={path} className="fade"><Router path={path} /></div></NetGuard>
        </main>
      </div>
      <TabBar />
      {toastText && <div className="fixed left-4 right-4 bottom-24 z-50 rise flex justify-center"><div className="btn-p rounded-xl px-4 py-3 text-sm text-center shadow-xl">{toastText}</div></div>}
    </NavCtx.Provider>
  );
}

/* ================= Вход в APK через Telegram-бота ================= */
function AppLogin({ onDone, theme, setTheme }: { onDone: (u: any) => void; theme: "light" | "dark"; setTheme: (t: "light" | "dark") => void }) {
  const [st, setSt] = useState<"idle" | "wait" | "expired" | "error">("idle");
  const [err, setErr] = useState(""); const ses = useRef<{ code: string; secret: string; botUrl: string; tgUrl: string } | null>(null);
  useEffect(() => {
    if (st !== "wait") return;
    const t = setInterval(async () => {
      if (!ses.current) return;
      try {
        const r = await appLoginPoll(ses.current.code, ses.current.secret);
        if (r === "expired") setSt("expired"); else if (r !== "pending") { haptic("medium"); onDone(r); }
      } catch {}
    }, 2000);
    const stop = setTimeout(() => setSt((s) => (s === "wait" ? "expired" : s)), 5 * 60_000);
    return () => { clearInterval(t); clearTimeout(stop); };
  }, [st, onDone]);
  const start = async () => {
    setErr("");
    try {
      ses.current = await appLoginStart(); setSt("wait");
      // t.me откроет приложение Telegram (или браузер, если Telegram не установлен)
      window.open(ses.current.botUrl, "_blank") || (window.location.href = ses.current.botUrl);
    } catch (e) { setErr(errText(e)); setSt("error"); }
  };
  return (
    <div className="min-h-screen safe-top flex flex-col px-6 pb-8">
      <div className="flex justify-between items-center pt-5"><Logo /><ThemeSwitch theme={theme} setTheme={setTheme} /></div>
      <div className="flex-1 flex flex-col justify-center rise">
        <div className="hero rounded-3xl p-7">
          <h1 className="text-[30px] font-extrabold leading-[1.1]"><span style={{ color: "var(--acc)" }}>Биржа фриланса</span><br />Кыргызстана</h1>
          <p className="opacity-80 mt-3">Заказы, исполнители, отзывы и чат. Базовые функции бесплатны.</p>
        </div>
        <div className="mt-8">
          {st === "wait" ? (
            <div className="card p-5 text-center rise">
              <div className="w-10 h-10 rounded-full border-[3px] mx-auto animate-spin" style={{ borderColor: "var(--acc-soft)", borderTopColor: "var(--acc2)" }} />
              <p className="font-semibold mt-4">Подтвердите вход в боте</p>
              <p className="text-sm mute mt-1">Нажмите «Подтвердить вход» в Telegram и вернитесь сюда — вход произойдёт сам.</p>
              <button className="btn btn-o w-full mt-4" onClick={() => { if (ses.current) window.location.href = ses.current.botUrl; }}>Открыть бота ещё раз</button>
            </div>
          ) : (
            <>
              <button className="btn btn-p w-full py-4 text-[16px]" onClick={start}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M21.9 4.6 18.7 19.7c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.3-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.2 13.4l-4.8-1.5c-1-.3-1.1-1 .2-1.5L20.5 3.2c.9-.3 1.6.2 1.4 1.4z" /></svg>
                Войти через Telegram
              </button>
              {st === "expired" && <p className="text-sm mute text-center mt-3">Время входа истекло. Нажмите ещё раз.</p>}
              {err && <p className="text-sm text-center mt-3" style={{ color: "var(--danger)" }}>{err}</p>}
            </>
          )}
          <p className="text-xs mute text-center mt-5">Мы получаем только имя и username из Telegram. Пароль не нужен.</p>
        </div>
      </div>
    </div>
  );
}

/* ================= Офлайн-режим ================= */
function useNet() {
  const [s, setS] = useState(netState());
  useEffect(() => onNet(setS), []);
  // пока нет связи — проверяем сервер каждые 5 секунд
  useEffect(() => { if (s === "online") return; const t = setInterval(ping, 5000); return () => clearInterval(t); }, [s]);
  return s;
}

function NetGuard({ children }: { children: React.ReactNode }) {
  const s = useNet(); const [checking, setChecking] = useState(false);
  const [back, setBack] = useState(false); const prev = useRef(s);
  useEffect(() => { if (prev.current !== "online" && s === "online") { setBack(true); setTimeout(() => setBack(false), 2500); } prev.current = s; }, [s]);
  if (s === "online") return <>{children}{back && <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 rise"><div className="btn-p rounded-full px-4 py-2 text-sm flex items-center gap-2 whitespace-nowrap shadow-lg"><I.check width={16} />Подключение восстановлено</div></div>}</>;
  const offline = s === "offline";
  return (
    <div className="min-h-[70vh] flex flex-col items-center justify-center text-center px-8 rise">
      <div className="relative">
        <div className="absolute inset-0 rounded-full animate-ping" style={{ background: "var(--acc-soft)" }} />
        <div className="relative rounded-full p-6" style={{ background: "var(--acc-soft)" }}>
          <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className="acc">
            {offline ? <><path d="M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0" opacity=".35" /><path d="M12 19h.01M3 3l18 18" /></>
              : <><rect x="3" y="4" width="18" height="7" rx="2" /><rect x="3" y="13" width="18" height="7" rx="2" /><path d="M7 7.5h.01M7 16.5h.01M3 3l18 18" /></>}
          </svg>
        </div>
      </div>
      <h2 className="text-xl font-bold mt-6">{offline ? "Нет подключения к интернету" : "Сервер недоступен"}</h2>
      <p className="mute mt-2 max-w-[320px]">{offline ? "Каталог заказов, сообщения и профиль недоступны. Проверьте мобильный интернет или Wi-Fi." : "Каталог временно недоступен — идут технические работы или сбой связи с сервером."}</p>
      <p className="text-xs mute mt-2">Подключимся автоматически, как только связь появится.</p>
      <button className="btn btn-p mt-6" disabled={checking} onClick={async () => { setChecking(true); await ping(); setChecking(false); }}>{checking ? "Проверяем…" : "Повторить"}</button>
    </div>
  );
}

function useUnread() {
  const [n, setN] = useState(0);
  useEffect(() => { const f = () => api("/conversations").then((c: any[]) => setN(c.reduce((a, x) => a + x.unread, 0))).catch(() => {}); f(); const t = setInterval(f, 15000); return () => clearInterval(t); }, []);
  return n;
}

function Sidebar() {
  const { path, go, theme, setTheme } = useNav();
  const unread = useUnread(); const [premium, setPremium] = useState(false);
  const items = [["/", "Главная", I.home], ["/orders", "Заказы", I.calendar], ["/messages", "Сообщения", I.chat], ["/profile", "Профиль", I.user], ["/reviews", "Отзывы", I.star], ["/settings", "Настройки", I.gear]] as const;
  const on = (p: string) => (p === "/" ? path === "/" : path.startsWith(p));
  return (
    <aside className="hidden md:flex flex-col w-60 shrink-0 card p-4 sticky top-6 h-[calc(100vh-48px)]">
      <button onClick={() => go("/")} className="px-2 pt-1 pb-5"><Logo /></button>
      <nav className="space-y-1">
        {items.map(([p, l, Icon]) => (
          <button key={p} onClick={() => go(p)} className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl press transition-colors ${on(p) ? "nav-on" : "hover:bg-[var(--bg)]"}`}>
            <Icon width={20} /><span className="font-medium text-sm">{l}</span>
            {p === "/messages" && unread > 0 && <span className="ml-auto rounded-full text-[11px] text-white min-w-[20px] h-5 px-1.5 flex items-center justify-center" style={{ background: "var(--danger)" }}>{unread}</span>}
          </button>))}
      </nav>
      <div className="mt-auto hero rounded-2xl p-4">
        <div className="flex justify-between items-center"><b>Премиум</b><I.crown style={{ color: "var(--star)" }} /></div>
        <p className="text-sm opacity-80 mt-1">Больше возможностей для вашего роста</p>
        <button className="btn mt-3 py-2 px-3 text-sm" style={{ background: "var(--acc)", color: "#04130a" }} onClick={() => setPremium(true)}>Узнать больше <I.arrowR width={16} /></button>
      </div>
      <ThemeSwitch theme={theme} setTheme={setTheme} className="mt-4" />
      <Sheet open={premium} onClose={() => setPremium(false)}>
        <h3 className="text-lg font-bold">Премиум скоро</h3>
        <p className="mute text-sm mt-2">Сейчас все функции платформы бесплатны: заказы, отклики, чат, отзывы и портфолио. Позже появятся продвижение заказов и профиля и расширенная аналитика.</p>
        <button className="btn btn-p w-full mt-5" onClick={() => setPremium(false)}>Понятно</button>
      </Sheet>
    </aside>
  );
}

function ThemeSwitch({ theme, setTheme, className = "" }: { theme: string; setTheme: (t: "light" | "dark") => void; className?: string }) {
  return (
    <div className={`inline-flex p-1 rounded-xl border line ${className}`} style={{ background: "var(--bg)" }}>
      {(["light", "dark"] as const).map((t) => (
        <button key={t} onClick={() => { haptic(); setTheme(t); }} aria-label={t === "light" ? "Светлая тема" : "Тёмная тема"}
          className="px-3 py-1.5 rounded-lg transition-all" style={theme === t ? { background: "var(--card)", boxShadow: "0 1px 4px rgba(0,0,0,.12)" } : {}}>
          {t === "light" ? <I.sun width={18} /> : <I.moon width={18} />}
        </button>))}
    </div>
  );
}

function TopBar() {
  const { me, go, path } = useNav(); const [q, setQ] = useState("");
  return (
    <>
      <div className="hidden md:flex items-center gap-4 card px-4 py-3 mb-6">
        <form className="flex-1 relative" onSubmit={(e) => { e.preventDefault(); go(`/orders?q=${encodeURIComponent(q)}`); }}>
          <I.search className="absolute left-3 top-2.5 mute" width={20} />
          <input className="inp pl-10 py-2.5" style={{ background: "var(--bg)" }} placeholder="Поиск заказов…" value={q} onChange={(e) => setQ(e.target.value)} />
        </form>
        <button className="p-2 press" onClick={() => go("/settings")} aria-label="Уведомления"><I.bell /></button>
        <button className="press" onClick={() => go("/profile")}><Avatar u={me} size={36} /></button>
      </div>
      {path === "/" && (
        <div className="md:hidden flex items-center justify-between px-4 pt-4 pb-3">
          <Logo />
          <button className="p-2 press" onClick={() => go("/settings")} aria-label="Уведомления"><I.bell /></button>
        </div>)}
    </>
  );
}
function Router({ path }: { path: string }) {
  const seg = path.split("?")[0].split("/").filter(Boolean);
  const [a, b, c] = seg;
  if (!a) return <Home />;
  if (a === "orders" && !b) return <Orders />;
  if (a === "orders" && b === "new") return <OrderForm />;
  if (a === "orders" && c === "edit") return <OrderForm id={b} />;
  if (a === "orders") return <OrderDetail id={b} />;
  if (a === "offers") return <MyWork />;
  if (a === "projects") return <MyWork initial="projects" />;
  if (a === "messages" && b) return <Chat id={b} />;
  if (a === "messages") return <Conversations />;
  if (a === "profile") return <MyProfile />;
  if (a === "users" && b) return <PublicProfile id={b} />;
  if (a === "reviews") return <MyReviews />;
  if (a === "settings") return <Settings />;
  if (a === "admin") return <Admin />;
  return <Center><p className="mute">Страница не найдена</p></Center>;
}

/* ================= UI-примитивы ================= */
function Center({ children }: { children: React.ReactNode }) { return <div className="min-h-screen flex flex-col items-center justify-center">{children}</div>; }
function Logo({ big }: { big?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 select-none">
      <svg width={big ? 64 : 34} height={big ? 44 : 24} viewBox="0 0 48 32" aria-hidden>
                <path d="M8 2h14l-1.6 6H14l-1 4h7l-1.6 6H11.4L8.5 30H1.5z" fill="currentColor" />
        <path d="M27 2h7l-2.8 11h7L41 2h7l-7 28h-7l2.9-11h-7L27 30h-7z" fill="#22c55e" />
      </svg>
      {!big && <span className="font-bold text-[17px] tracking-tight">Freelance Hub</span>}
    </span>
  );
}
function Header({ title, right }: { title: string; right?: React.ReactNode }) {
  return <div className="flex items-center justify-between px-4 pt-4 pb-3"><h1 className="text-2xl font-bold tracking-tight">{title}</h1>{right}</div>;
}
function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return <div className="pg mt-6"><div className="flex justify-between items-baseline mb-2"><h2 className="text-xs uppercase tracking-widest mute">{title}</h2>{action}</div>{children}</div>;
}
function Skeleton({ n = 3 }: { n?: number }) { return <div className="pg space-y-3">{Array.from({ length: n }, (_, i) => <div key={i} className="skel h-24" />)}</div>; }
function Empty({ text, action }: { text: string; action?: React.ReactNode }) { return <div className="text-center py-12 mute rise"><p>{text}</p>{action && <div className="mt-4">{action}</div>}</div>; }
function Err({ text, retry }: { text: string; retry: () => void }) { return <div className="text-center py-12 rise"><p className="mute">{text}</p><button className="btn btn-o mt-4" onClick={retry}>Повторить</button></div>; }
function Avatar({ u, size = 40 }: { u: any; size?: number }) {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [u?.avatarUrl]);
  return u?.avatarUrl && !bad
    ? <img src={u.avatarUrl} alt="" width={size} height={size} referrerPolicy="no-referrer" onError={() => setBad(true)} className="rounded-full object-cover shrink-0" style={{ width: size, height: size }} />
    : <div className="rounded-full flex items-center justify-center font-semibold acc shrink-0" style={{ width: size, height: size, background: "var(--acc-soft)", fontSize: size * 0.4 }}>{u?.firstName?.[0] ?? "?"}</div>;
}
function Badge({ s }: { s: string }) { return <span className={`chip ${s === "OPEN" || s === "ACCEPTED" || s === "ACTIVE" ? "chip-on" : ""}`}>{STATUS[s] ?? s}</span>; }
function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return <label className="block mb-4"><span className="text-xs uppercase tracking-widest mute">{label}</span><div className="mt-1.5">{children}</div>{hint && <span className="text-xs mute">{hint}</span>}</label>;
}
function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 fade" onClick={onClose} style={{ background: "rgba(0,0,0,.6)" }}>
      <div className="absolute bottom-0 left-0 right-0 rounded-t-3xl p-5 safe-bottom rise" style={{ background: "var(--bg)", borderTop: "1px solid var(--line)" }} onClick={(e) => e.stopPropagation()}>
        <div className="w-10 h-1 rounded-full mx-auto mb-4" style={{ background: "var(--line)" }} />{children}
      </div>
    </div>
  );
}

function TabBar() {
  const { path, go } = useNav();
  const tabs = [["/", "Главная", I.home], ["/orders", "Заказы", I.calendar], ["/orders/new", "", I.plus], ["/messages", "Сообщения", I.chat], ["/profile", "Профиль", I.user]] as const;
  const active = (p: string) => (p === "/" ? path === "/" : p === "/orders" ? path === "/orders" || (path.startsWith("/orders/") && path !== "/orders/new") : path.startsWith(p));
  return (
    <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t line safe-bottom" style={{ background: "var(--card)" }}>
      <div className="flex justify-around items-end pt-2">
        {tabs.map(([p, label, Icon]) => p === "/orders/new" ? (
          <button key={p} onClick={() => go(p)} className="press -mt-5" aria-label="Создать заказ">
            <span className="btn-p rounded-full w-14 h-14 flex items-center justify-center shadow-lg" style={{ boxShadow: "0 8px 20px rgba(22,163,74,.4)" }}><I.plus width={26} height={26} /></span>
          </button>
        ) : (
          <button key={p} onClick={() => go(p)} className={`flex flex-col items-center gap-0.5 px-2 py-1 press transition-colors ${active(p) ? "acc" : "mute"}`}>
            <Icon /><span className="text-[10px] font-medium">{label}</span>
          </button>
        ))}
      </div>
    </nav>
  );
}

function OrderCard({ o, i = 0, compact }: { o: any; i?: number; compact?: boolean }) {
  const { go } = useNav();
  const art = CAT_ART[o.category?.slug] ?? CAT_ART.other; const Icon = I[art.icon];
  const days = o.deadline ? Math.max(1, Math.ceil((new Date(o.deadline).getTime() - Date.now()) / 86400000)) : null;
  return (
    <button onClick={() => go(`/orders/${o.id}`)} className="card overflow-hidden w-full text-left press lift rise block" style={{ animationDelay: `${i * 50}ms` }}>
      <div className="relative h-32 overflow-hidden" style={{ background: art.g }}>
        <div className="absolute -right-6 -bottom-8 w-40 h-40 rounded-full" style={{ background: "rgba(255,255,255,.12)" }} />
        <div className="absolute right-6 top-6 float text-white/90" style={{ ["--r" as any]: "-8deg" }}><Icon width={64} height={64} strokeWidth={1.3} /></div>
        <span className="tag absolute left-3 top-3">{o.category?.nameRu}</span>
      </div>
      <div className="p-4">
        <h3 className="font-semibold leading-snug line-clamp-2 min-h-[2.6em]">{o.title}</h3>
        <p className="font-bold acc mt-1.5">{money(o.budget, o.currency)}</p>
        {!compact && <p className="text-xs mute mt-1">{days ? `${days} дн.` : "Без срока"} · {o.category?.nameRu} · {o._count?.offers ?? 0} откл.</p>}
        <div className="flex items-center gap-2 mt-3">
          <Avatar u={o.author} size={24} />
          <span className="text-xs flex items-center gap-1"><I.star width={14} filled style={{ color: "var(--star)" }} />{o.author?.ratingCount ? o.author.ratingAvg.toFixed(1) : "новый"}</span>
          <span className="text-xs mute ml-auto">{date(o.createdAt)}</span>
        </div>
      </div>
    </button>
  );
}

function Home() {
  const { me, go } = useNav();
  const { data } = useLoad(() => api("/orders"), []);
  const cats = useLoad(() => api("/categories"), []);
  const [q, setQ] = useState("");
  return (
    <div>
      <div className="pg">
        <div className="hero rounded-3xl p-6 md:p-10 relative overflow-hidden rise">
          <div className="relative z-10 max-w-[560px]">
            <h1 className="text-[28px] md:text-[40px] font-extrabold leading-[1.1] tracking-tight"><span style={{ color: "var(--acc)" }}>Найдите идеального</span><br />фрилансера или заказ</h1>
            <p className="mt-3 opacity-80">Быстро. Безопасно. Бесплатно.</p>
            <form className="mt-6 flex items-center gap-2 bg-white rounded-2xl p-1.5 pl-4" onSubmit={(e) => { e.preventDefault(); go(`/orders?q=${encodeURIComponent(q)}`); }}>
              <I.search width={20} style={{ color: "#6b7470" }} />
              <input className="flex-1 bg-transparent outline-none text-[#0d1210] py-2 min-w-0" placeholder="Что вам нужно?" value={q} onChange={(e) => setQ(e.target.value)} />
              <button className="btn btn-p py-2.5 px-5">Найти</button>
            </form>
          </div>
          <HeroArt />
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto no-scrollbar px-4 md:px-0 mt-5 items-center">
        {cats.data?.map((c: any, i: number) => <button key={c.id} className="chip press rise" style={{ animationDelay: `${i * 30}ms` }} onClick={() => go(`/orders?category=${c.slug}`)}>{c.nameRu}</button>)}
        <button className="text-sm acc font-medium whitespace-nowrap flex items-center gap-1 ml-auto pl-2" onClick={() => go("/orders")}>Все категории <I.arrowR width={16} /></button>
      </div>

      <div className="pg mt-7">
        <div className="flex justify-between items-center mb-3"><h2 className="text-xl font-bold">Популярные заказы</h2><button className="text-sm acc font-medium flex items-center gap-1" onClick={() => go("/orders")}>Все заказы <I.arrowR width={16} /></button></div>
        {!data ? <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">{[0, 1, 2, 3].map((i) => <div key={i} className="skel h-64" />)}</div>
          : data.items.length === 0 ? <Empty text="Заказов пока нет — разместите первый" action={<button className="btn btn-p" onClick={() => go("/orders/new")}>Создать заказ</button>} />
          : <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">{data.items.slice(0, 8).map((o: any, i: number) => <OrderCard key={o.id} o={o} i={i} />)}</div>}
      </div>

      <div className="pg mt-6 grid grid-cols-2 md:grid-cols-4 gap-3">
        {[["Мои отклики", "/offers", I.briefcase], ["Мои проекты", "/projects", I.check], ["Избранное", "/offers", I.heart], ["Отзывы обо мне", "/reviews", I.star]].map(([t, p, Icon]: any, i) => (
          <button key={t} onClick={() => go(p)} className="card p-4 text-left press lift rise flex items-center gap-3" style={{ animationDelay: `${i * 40}ms` }}>
            <span className="rounded-xl p-2" style={{ background: "var(--acc-soft)" }}><Icon width={20} className="acc" /></span><span className="font-medium text-sm">{t}</span>
          </button>))}
      </div>
      {me.adminRole !== "NONE" && <div className="pg mt-3"><button className="btn btn-o w-full" onClick={() => go("/admin")}><I.shield width={18} />Админ-панель</button></div>}
    </div>
  );
}

/** Векторная иллюстрация для баннера: ноутбук с логотипом и плавающие иконки */
function HeroArt() {
  const Chip = ({ children, cls, r, delay, bg }: any) => (
    <div className={`absolute float rounded-2xl p-3 shadow-2xl ${cls}`} style={{ background: bg, ["--r" as any]: r, animationDelay: delay }}>{children}</div>);
  return (
    <div className="absolute right-0 bottom-0 top-0 w-[48%] pointer-events-none hidden sm:block">
      <div className="absolute right-[12%] bottom-[-30px] w-[70%] aspect-square rounded-full" style={{ background: "radial-gradient(circle, rgba(34,197,94,.9), rgba(22,163,74,.4) 45%, transparent 70%)", filter: "blur(4px)" }} />
      <svg viewBox="0 0 260 180" className="absolute right-[14%] bottom-[14%] w-[62%] float" style={{ ["--r" as any]: "-6deg" }}>
        <rect x="40" y="10" width="180" height="115" rx="10" fill="#1b211e" stroke="#2f3833" />
        <rect x="50" y="20" width="160" height="95" rx="4" fill="#0b0f0d" />
        <path d="M100 45h22l-2 7h-12l-1.5 5h11l-2 7h-11l-4 16h-9zM130 45h9l-4 14h11l4-14h9l-9 35h-9l3.6-14h-11L129 80h-9z" fill="#22c55e" />
        <path d="M20 125h220l-14 30H34z" fill="#2a322e" /><path d="M95 132h70l-4 8h-62z" fill="#3a4540" />
      </svg>
      <Chip cls="left-[6%] top-[38%]" r="-12deg" delay="0s" bg="#2b2f45"><I.code width={26} color="#a5b4fc" /></Chip>
      <Chip cls="left-[28%] top-[12%]" r="10deg" delay=".6s" bg="#3730a3"><I.code width={26} color="#fff" /></Chip>
      <Chip cls="right-[8%] top-[12%]" r="8deg" delay="1.2s" bg="#1f2937"><I.pen width={26} color="#f472b6" /></Chip>
      <Chip cls="right-[4%] top-[52%]" r="-6deg" delay="1.8s" bg="#374151"><I.code width={26} color="#e5e7eb" /></Chip>
    </div>
  );
}
function Orders() {
  const { path } = useNav(); const init = new URLSearchParams(path.split("?")[1] ?? "");
  const [q, setQ] = useState(init.get("q") ?? ""); const [cat, setCat] = useState(init.get("category") ?? ""); const [sort, setSort] = useState("new");
  const [items, setItems] = useState<any[] | null>(null); const [cursor, setCursor] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const cats = useLoad(() => api("/categories"), []);
  const load = useCallback(async (more = false) => {
    setErr(null);
    const p = new URLSearchParams({ sort, ...(q && { q }), ...(cat && { category: cat }), ...(more && cursor ? { cursor } : {}) });
    try { const d = await api(`/orders?${p}`); setItems((prev) => (more ? [...(prev ?? []), ...d.items] : d.items)); setCursor(d.nextCursor); }
    catch (e) { setErr(errText(e)); }
  }, [q, cat, sort, cursor]);
  useEffect(() => { const t = setTimeout(() => load(false), 300); return () => clearTimeout(t); }, [q, cat, sort]); // eslint-disable-line
  return (
    <div>
      <Header title="Заказы" />
      <div className="pg"><div className="relative"><I.search className="absolute left-3 top-3 mute" width={20} /><input className="inp pl-10" placeholder="Поиск по заказам и навыкам" value={q} onChange={(e) => setQ(e.target.value)} /></div></div>
      <div className="flex gap-2 overflow-x-auto px-4 py-3 no-scrollbar">
        <button className={`chip ${!cat ? "chip-on" : ""}`} onClick={() => setCat("")}>Все</button>
        {cats.data?.map((c: any) => <button key={c.id} className={`chip ${cat === c.slug ? "chip-on" : ""}`} onClick={() => setCat(c.slug)}>{c.nameRu}</button>)}
      </div>
      <div className="flex gap-2 px-4 pb-3 text-xs">
        {[["new", "Новые"], ["budget_desc", "Дороже"], ["budget_asc", "Дешевле"]].map(([k, l]) => <button key={k} className={`chip ${sort === k ? "chip-on" : ""}`} onClick={() => setSort(k)}>{l}</button>)}
      </div>
      {err ? <Err text={err} retry={() => load()} /> : !items ? <Skeleton /> : items.length === 0 ? <Empty text="Ничего не найдено" /> : (
        <div className="pg grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {items.map((o, i) => <OrderCard key={o.id} o={o} i={i % 20} />)}
          {cursor && <button className="btn btn-o w-full col-span-full" onClick={() => load(true)}>Показать ещё</button>}
        </div>
      )}
    </div>
  );
}

function OrderDetail({ id }: { id: string }) {
  const { me, go, back, toast } = useNav();
  const { data: o, err, reload, setData } = useLoad(() => api(`/orders/${id}`), [id]);
  const isOwner = o && o.author.id === me.id;
  const offers = useLoad(() => (isOwner ? api(`/orders/${id}/offers`) : Promise.resolve(null)), [id, isOwner]);
  const [offerOpen, setOfferOpen] = useState(false); const [reportOpen, setReportOpen] = useState(false);
  const [confirmAccept, setConfirmAccept] = useState<any>(null); const [busy, setBusy] = useState(false);

  if (err) return <Err text={err} retry={reload} />;
  if (!o) return <div className="pt-6"><Skeleton n={2} /></div>;

  const fav = async () => { haptic(); const r = await api(`/orders/${id}/favorite`, { method: "POST" }); setData({ ...o, isFavorite: r.favorite }); };
  const act = async (fn: () => Promise<any>, ok: string) => { setBusy(true); try { await fn(); toast(ok); reload(); offers.reload(); } catch (e) { toast(errText(e)); } finally { setBusy(false); } };
  const remove = () => tg()?.showConfirm ? tg().showConfirm("Удалить заказ?", (y: boolean) => y && act(async () => { await api(`/orders/${id}`, { method: "DELETE" }); back(); }, "Заказ удалён")) : act(async () => { await api(`/orders/${id}`, { method: "DELETE" }); back(); }, "Заказ удалён");
  const canOffer = !isOwner && !o.myOffer && (o.status === "OPEN" || o.status === "IN_REVIEW");

  return (
    <div className="pb-6">
      <div className="pg pt-5 rise">
        <div className="flex items-center gap-2"><Badge s={o.status} /><span className="chip">{o.category.nameRu}</span>
          <div className="ml-auto flex gap-1">
            <button className="p-2 press" onClick={fav} aria-label="Избранное"><I.bookmark filled={o.isFavorite} /></button>
            {!isOwner && <button className="p-2 press" onClick={() => setReportOpen(true)} aria-label="Пожаловаться"><I.flag /></button>}
          </div>
        </div>
        <h1 className="text-2xl font-bold mt-3 leading-tight">{o.title}</h1>
        <p className="text-3xl font-bold mt-3">{money(o.budget, o.currency)}</p>
        <div className="flex gap-4 mt-2 text-sm mute">
          {o.deadline && <span className="flex items-center gap-1"><I.clock width={16} />до {date(o.deadline)}</span>}
          <span className="flex items-center gap-1"><I.briefcase width={16} />{o._count.offers} откликов</span>
        </div>
      </div>
      <div className="pg mt-5 whitespace-pre-wrap leading-relaxed rise" style={{ animationDelay: "60ms" }}>{o.description}</div>
      {o.skills.length > 0 && <div className="pg mt-4 flex flex-wrap gap-2">{o.skills.map((s: string) => <span key={s} className="chip">{s}</span>)}</div>}

      <Section title="Заказчик">
        <button className="card p-3 w-full flex items-center gap-3 press" onClick={() => go(`/users/${o.author.id}`)}>
          <Avatar u={o.author} /><div className="text-left"><p className="font-semibold">{o.author.firstName}</p><p className="text-xs mute flex items-center gap-1"><Stars value={o.author.ratingAvg} size={12} /> {o.author.ratingCount} отзывов</p></div>
          <I.arrow className="ml-auto mute" />
        </button>
      </Section>

      {o.myOffer && <Section title="Ваше предложение"><div className="card p-4"><div className="flex justify-between"><b>{money(o.myOffer.price)}</b><Badge s={o.myOffer.status} /></div><p className="text-sm mute mt-1">{o.myOffer.days} дн.</p>
        {o.myOffer.status === "PENDING" && <button disabled={busy} className="btn btn-o w-full mt-3" onClick={() => act(() => api(`/offers/${o.myOffer.id}/withdraw`, { method: "POST" }), "Предложение отозвано")}>Отозвать</button>}</div></Section>}

      {isOwner && (
        <>
          <div className="pg mt-5 flex gap-2">
            {(o.status === "OPEN" || o.status === "IN_REVIEW") && <button className="btn btn-o flex-1" onClick={() => go(`/orders/${id}/edit`)}><I.edit width={18} />Изменить</button>}
            {o.status !== "IN_PROGRESS" && o.status !== "COMPLETED" && <button className="btn btn-o flex-1" disabled={busy} onClick={remove}><I.trash width={18} />Удалить</button>}
          </div>
          {o.project?.status === "ACTIVE" && <div className="pg mt-3"><button className="btn btn-p w-full" disabled={busy} onClick={() => act(() => api(`/projects/${o.project.id}/complete`, { method: "POST" }), "Проект завершён")}><I.check width={18} />Завершить проект</button></div>}
          <Section title={`Предложения · ${offers.data?.length ?? 0}`}>
            {!offers.data ? <div className="skel h-20" /> : offers.data.length === 0 ? <Empty text="Пока нет предложений" /> : (
              <div className="space-y-3">{offers.data.map((f: any, i: number) => (
                <div key={f.id} className="card p-4 rise" style={{ animationDelay: `${i * 40}ms` }}>
                  <button className="flex items-center gap-3 w-full" onClick={() => go(`/users/${f.freelancer.id}`)}><Avatar u={f.freelancer} size={36} />
                    <div className="text-left"><p className="font-semibold text-sm">{f.freelancer.firstName}</p><p className="text-xs mute flex gap-1 items-center"><Stars value={f.freelancer.ratingAvg} size={11} />{f.freelancer.completedCount} заказов</p></div>
                    <div className="ml-auto text-right"><p className="font-bold">{money(f.price)}</p><p className="text-xs mute">{f.days} дн.</p></div></button>
                  <p className="text-sm mt-3 whitespace-pre-wrap">{f.message}</p>
                  <div className="flex gap-2 mt-3 items-center">
                    <Badge s={f.status} />
                    <button className="btn btn-o ml-auto py-2 px-3 text-sm" onClick={async () => { const c = await api("/conversations", { body: { userId: f.freelancer.id } }); go(`/messages/${c.id}`); }}><I.chat width={16} /></button>
                    {f.status === "PENDING" && (o.status === "OPEN" || o.status === "IN_REVIEW") && <>
                      <button className="btn btn-o py-2 px-3 text-sm" disabled={busy} onClick={() => act(() => api(`/offers/${f.id}/reject`, { method: "POST" }), "Отклонено")}>Отклонить</button>
                      <button className="btn btn-p py-2 px-3 text-sm" disabled={busy} onClick={() => setConfirmAccept(f)}>Принять</button></>}
                  </div>
                </div>))}</div>)}
          </Section>
        </>
      )}

      {canOffer && <div className="fixed bottom-20 left-4 right-4 z-20 rise"><button className="btn btn-p w-full shadow-lg" onClick={() => setOfferOpen(true)}><I.send width={18} />Откликнуться</button></div>}

      <OfferSheet open={offerOpen} onClose={() => setOfferOpen(false)} orderId={id} onDone={() => { setOfferOpen(false); reload(); }} />
      <ReportSheet open={reportOpen} onClose={() => setReportOpen(false)} targetType="ORDER" targetId={id} />
      <Sheet open={!!confirmAccept} onClose={() => setConfirmAccept(null)}>
        <h3 className="text-lg font-bold">Принять предложение?</h3>
        <p className="mute text-sm mt-2">Исполнитель: {confirmAccept?.freelancer.firstName} · {money(confirmAccept?.price)} · {confirmAccept?.days} дн. Остальные предложения будут отклонены автоматически.</p>
        <div className="flex gap-2 mt-5"><button className="btn btn-o flex-1" onClick={() => setConfirmAccept(null)}>Отмена</button>
          <button className="btn btn-p flex-1" disabled={busy} onClick={() => { const f = confirmAccept; setConfirmAccept(null); act(() => api(`/offers/${f.id}/accept`, { method: "POST" }), "Исполнитель выбран"); }}>Принять</button></div>
      </Sheet>
    </div>
  );
}

function OfferSheet({ open, onClose, orderId, onDone }: { open: boolean; onClose: () => void; orderId: string; onDone: () => void }) {
  const { toast } = useNav();
  const [price, setPrice] = useState(""); const [days, setDays] = useState(""); const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try { await api(`/orders/${orderId}/offers`, { body: { price: Number(price), days: Number(days), message } }); haptic("medium"); toast("Предложение отправлено"); onDone(); }
    catch (e) { toast(errText(e)); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} onClose={onClose}>
      <h3 className="text-lg font-bold mb-4">Ваше предложение</h3>
      <div className="grid grid-cols-2 gap-3"><Field label="Цена, KGS"><input className="inp" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))} /></Field>
        <Field label="Срок, дней"><input className="inp" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} /></Field></div>
      <Field label="Сообщение"><textarea className="inp min-h-[110px]" maxLength={3000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Почему именно вы? Опыт, похожие работы." /></Field>
      <button className="btn btn-p w-full" disabled={busy || !price || !days || message.length < 10} onClick={submit}>Отправить</button>
    </Sheet>
  );
}

function ReportSheet({ open, onClose, targetType, targetId }: { open: boolean; onClose: () => void; targetType: string; targetId: string }) {
  const { toast } = useNav(); const [reason, setReason] = useState("");
  return (
    <Sheet open={open} onClose={onClose}>
      <h3 className="text-lg font-bold mb-4">Жалоба</h3>
      <Field label="Причина"><textarea className="inp min-h-[90px]" maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <button className="btn btn-p w-full" disabled={reason.trim().length < 3} onClick={async () => { try { await api("/complaints", { body: { targetType, targetId, reason } }); toast("Жалоба отправлена"); onClose(); setReason(""); } catch (e) { toast(errText(e)); } }}>Отправить</button>
    </Sheet>
  );
}

function OrderForm({ id }: { id?: string }) {
  const { go, toast } = useNav();
  const cats = useLoad(() => api("/categories"), []);
  const [f, setF] = useState({ title: "", description: "", categoryId: "", budget: "", currency: "KGS", deadline: "", skills: "" });
  const [busy, setBusy] = useState(false); const [issues, setIssues] = useState<Record<string, string>>({});
  useEffect(() => { if (id) api(`/orders/${id}`).then((o) => setF({ title: o.title, description: o.description, categoryId: o.categoryId, budget: o.budget?.toString() ?? "", currency: o.currency, deadline: o.deadline?.slice(0, 10) ?? "", skills: o.skills.join(", ") })); }, [id]);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const submit = async () => {
    setBusy(true); setIssues({});
    const body = { title: f.title, description: f.description, categoryId: f.categoryId, budget: f.budget ? Number(f.budget) : null, currency: f.currency, deadline: f.deadline || null, skills: f.skills.split(",").map((s) => s.trim()).filter(Boolean) };
    try { const o = await api(id ? `/orders/${id}` : "/orders", { method: id ? "PATCH" : "POST", body }); haptic("medium"); toast(id ? "Сохранено" : "Заказ опубликован"); go(`/orders/${o.id}`); }
    catch (e: any) { if (e.issues) setIssues(Object.fromEntries(e.issues.map((i: any) => [i.path[0], i.message]))); toast(errText(e)); }
    finally { setBusy(false); }
  };
  const err = (k: string) => issues[k] && <span className="text-xs underline">Проверьте поле</span>;
  return (
    <div className="pb-6">
      <Header title={id ? "Редактирование" : "Новый заказ"} />
      <div className="pg rise">
        <Field label="Название">{<input className="inp" maxLength={140} value={f.title} onChange={set("title")} placeholder="Например: Лендинг для кофейни" />}{err("title")}</Field>
        <Field label="Описание" hint="Минимум 20 символов">{<textarea className="inp min-h-[140px]" maxLength={5000} value={f.description} onChange={set("description")} />}{err("description")}</Field>
        <Field label="Категория"><div className="flex flex-wrap gap-2">{cats.data?.map((c: any) => <button key={c.id} type="button" className={`chip ${f.categoryId === c.id ? "chip-on" : ""}`} onClick={() => setF({ ...f, categoryId: c.id })}>{c.nameRu}</button>)}</div>{err("categoryId")}</Field>
        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2"><Field label="Бюджет" hint="Пусто — договорной"><input className="inp" inputMode="numeric" value={f.budget} onChange={(e) => setF({ ...f, budget: e.target.value.replace(/\D/g, "") })} /></Field></div>
          <Field label="Валюта"><select className="inp" value={f.currency} onChange={set("currency")}>{["KGS", "USD", "RUB", "KZT"].map((c) => <option key={c}>{c}</option>)}</select></Field>
        </div>
        <Field label="Срок выполнения"><input className="inp" type="date" value={f.deadline} onChange={set("deadline")} /></Field>
        <Field label="Навыки" hint="Через запятую"><input className="inp" value={f.skills} onChange={set("skills")} placeholder="Figma, React, SEO" /></Field>
        <button className="btn btn-p w-full mt-2" disabled={busy || !f.title || !f.description || !f.categoryId} onClick={submit}>{id ? "Сохранить" : "Опубликовать бесплатно"}</button>
      </div>
    </div>
  );
}

function MyWork({ initial = "offers" }: { initial?: "offers" | "orders" | "projects" | "favorites" }) {
  const { me, go, toast } = useNav();
  const [tab, setTab] = useState(initial);
  const { data, err, reload } = useLoad(() => api(`/me/${tab}`), [tab]);
  const [review, setReview] = useState<any>(null);
  return (
    <div>
      <Header title="Моя работа" />
      <div className="flex gap-2 px-4 pb-4 overflow-x-auto">
        {[["offers", "Отклики"], ["orders", "Мои заказы"], ["projects", "Проекты"], ["favorites", "Избранное"]].map(([k, l]) => <button key={k} className={`chip ${tab === k ? "chip-on" : ""}`} onClick={() => setTab(k as any)}>{l}</button>)}
      </div>
      {err ? <Err text={err} retry={reload} /> : !data ? <Skeleton /> : data.length === 0 ? <Empty text="Здесь пока пусто" action={<button className="btn btn-o" onClick={() => go(tab === "orders" ? "/orders/new" : "/orders")}>{tab === "orders" ? "Создать заказ" : "Найти заказы"}</button>} /> : (
        <div className="pg space-y-3">
          {tab === "offers" && data.map((f: any, i: number) => (
            <button key={f.id} className="card p-4 w-full text-left press rise" style={{ animationDelay: `${i * 40}ms` }} onClick={() => go(`/orders/${f.orderId}`)}>
              <div className="flex justify-between gap-2"><b className="line-clamp-1">{f.order.title}</b><Badge s={f.status} /></div>
              <p className="text-sm mute mt-1">{money(f.price)} · {f.days} дн. · {date(f.createdAt)}</p>
              {f.history.length > 1 && <p className="text-xs mute mt-2">История: {f.history.map((h: any) => STATUS[h.status]).join(" → ")}</p>}
            </button>))}
          {tab === "orders" && data.map((o: any, i: number) => <OrderCard key={o.id} o={o} i={i} />)}
          {tab === "favorites" && data.map((f: any, i: number) => <OrderCard key={f.orderId} o={f.order} i={i} />)}
          {tab === "projects" && data.map((p: any, i: number) => {
            const isClient = p.clientId === me.id; const peer = isClient ? p.freelancer : p.client;
            const reviewed = p.reviews.some((r: any) => r.authorId === me.id);
            return (
              <div key={p.id} className="card p-4 rise" style={{ animationDelay: `${i * 40}ms` }}>
                <div className="flex justify-between gap-2"><b className="line-clamp-1">{p.order.title}</b><Badge s={p.status} /></div>
                <p className="text-sm mute mt-1">{isClient ? "Исполнитель" : "Заказчик"}: {peer.firstName} · {money(p.price)}</p>
                <div className="flex gap-2 mt-3">
                  <button className="btn btn-o py-2 px-3 text-sm" onClick={() => go(`/orders/${p.orderId}`)}>Заказ</button>
                  {isClient && p.status === "ACTIVE" && <button className="btn btn-p py-2 px-3 text-sm" onClick={async () => { try { await api(`/projects/${p.id}/complete`, { method: "POST" }); toast("Проект завершён"); reload(); } catch (e) { toast(errText(e)); } }}>Завершить</button>}
                  {p.status === "COMPLETED" && !reviewed && <button className="btn btn-p py-2 px-3 text-sm" onClick={() => setReview(p)}><I.star width={16} />Оставить отзыв</button>}
                  {reviewed && <span className="text-xs mute self-center flex items-center gap-1"><I.check width={14} />Отзыв оставлен</span>}
                </div>
              </div>);
          })}
        </div>
      )}
      <ReviewSheet project={review} onClose={() => setReview(null)} onDone={() => { setReview(null); reload(); }} />
    </div>
  );
}

function ReviewSheet({ project, onClose, onDone }: { project: any; onClose: () => void; onDone: () => void }) {
  const { toast } = useNav(); const [rating, setRating] = useState(0); const [text, setText] = useState(""); const [busy, setBusy] = useState(false);
  return (
    <Sheet open={!!project} onClose={onClose}>
      <h3 className="text-lg font-bold">Отзыв</h3><p className="text-sm mute">{project?.order.title}</p>
      <div className="flex gap-2 justify-center my-5">{[1, 2, 3, 4, 5].map((i) => <button key={i} className="press" onClick={() => { haptic(); setRating(i); }}><I.star width={36} height={36} filled={i <= rating} /></button>)}</div>
      <Field label="Текст"><textarea className="inp min-h-[100px]" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <button className="btn btn-p w-full" disabled={busy || !rating || text.trim().length < 5} onClick={async () => { setBusy(true); try { await api("/reviews", { body: { projectId: project.id, rating, text } }); toast("Спасибо за отзыв"); setRating(0); setText(""); onDone(); } catch (e) { toast(errText(e)); } finally { setBusy(false); } }}>Опубликовать</button>
    </Sheet>
  );
}

function Conversations() {
  const { go } = useNav();
  const { data, err, reload } = useLoad(() => api("/conversations"), []);
  return (
    <div>
      <Header title="Сообщения" />
      {err ? <Err text={err} retry={reload} /> : !data ? <Skeleton /> : data.length === 0 ? <Empty text="Диалогов пока нет. Напишите исполнителю или заказчику со страницы заказа или профиля." /> : (
        <div>{data.map((c: any, i: number) => (
          <button key={c.id} className="w-full flex items-center gap-3 px-4 py-3 border-b line press rise" style={{ animationDelay: `${i * 30}ms` }} onClick={() => go(`/messages/${c.id}`)}>
            <Avatar u={c.peer} size={48} />
            <div className="flex-1 min-w-0 text-left"><div className="flex justify-between"><b>{c.peer?.firstName}</b><span className="text-xs mute">{c.last && time(c.last.createdAt)}</span></div>
              <p className="text-sm mute truncate">{c.last ? c.last.text ?? "Файл" : "Нет сообщений"}</p></div>
            {c.unread > 0 && <span className="btn-p rounded-full text-xs min-w-[22px] h-[22px] flex items-center justify-center px-1.5">{c.unread}</span>}
          </button>))}</div>
      )}
    </div>
  );
}

function Chat({ id }: { id: string }) {
  const { me, toast, back, go } = useNav();
  const [msgs, setMsgs] = useState<any[]>([]); const [peerRead, setPeerRead] = useState<string | null>(null);
  const [text, setText] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null); const fileRef = useRef<HTMLInputElement>(null);
  const last = useRef<string | null>(null);
  const convs = useLoad(() => api("/conversations"), [id]);
  const peer = convs.data?.find((c: any) => c.id === id)?.peer;
  const poll = useCallback(async () => {
    try {
      const d = await api(`/conversations/${id}/messages${last.current ? `?after=${encodeURIComponent(last.current)}` : ""}`);
      if (d.messages.length) { last.current = d.messages[d.messages.length - 1].createdAt; setMsgs((m) => [...m, ...d.messages.filter((x: any) => !m.some((y) => y.id === x.id))]); }
      setPeerRead(d.peerReadAt);
    } catch (e) { setErr(errText(e)); }
  }, [id]);
  // Опрос каждые 3с. Архитектура готова к замене на WebSocket/SSE (см. README).
  useEffect(() => { poll(); const t = setInterval(poll, 3000); return () => clearInterval(t); }, [poll]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs.length]);
  const send = async (fileId?: string) => {
    if (!text.trim() && !fileId) return; setBusy(true);
    try { await api(`/conversations/${id}/messages`, { body: fileId ? { fileId, ...(text.trim() && { text }) } : { text } }); setText(""); haptic(); await poll(); }
    catch (e) { toast(errText(e)); } finally { setBusy(false); }
  };
  const upload = async (f: File) => {
    if (f.size > 10 * 1024 * 1024) return toast("Файл больше 10 МБ.");
    const form = new FormData(); form.append("file", f); setBusy(true);
    try { const r = await api("/files", { form }); await send(r.id); } catch (e) { toast(errText(e)); } finally { setBusy(false); }
  };
  if (err) return <Err text={err} retry={() => { setErr(null); poll(); }} />;
  const size = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.ceil(b / 1024)} KB`);
  return (
    <div className="md:card md:overflow-hidden flex flex-col" style={{ minHeight: "calc(100vh - 120px)" }}>
      <div className="flex items-center gap-3 px-4 py-3 border-b line sticky top-0 z-10" style={{ background: "var(--card)" }}>
        <button className="p-1 press hidden md:block" onClick={back} aria-label="Назад"><I.arrow style={{ transform: "rotate(180deg)" }} /></button>
        {peer && <button className="flex items-center gap-3" onClick={() => go(`/users/${peer.id}`)}><Avatar u={peer} size={40} /><div className="text-left"><b>{peer.firstName}</b><p className="text-xs mute">{peer.specialization ?? "Профиль"}</p></div></button>}
      </div>
      <div className="flex-1 px-3 pt-4 space-y-2">
        {msgs.length === 0 && <Empty text="Начните диалог — опишите задачу или задайте вопрос" />}
        {msgs.map((m) => { const mine = m.senderId === me.id; return (
          <div key={m.id} className={`flex ${mine ? "justify-end" : ""} rise`}>
            <div className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 ${mine ? "rounded-br-md" : "rounded-bl-md card"}`} style={mine ? { background: "var(--acc-soft)" } : {}}>
              {m.file && <a href={fileUrl(m.file.id)} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-xl p-2.5 mb-1 border line" style={{ background: "var(--card)" }}>
                <span className="rounded-lg p-2" style={{ background: "var(--bg)" }}><I.download width={20} /></span>
                <span className="min-w-0"><span className="block text-sm font-medium truncate max-w-[180px]">{m.file.name}</span><span className="text-xs mute">{size(m.file.size)}</span></span></a>}
              {m.text && <p className="whitespace-pre-wrap break-words">{m.text}</p>}
              <p className="text-[10px] mt-0.5 flex items-center gap-1 justify-end mute">{time(m.createdAt)}{mine && (peerRead && peerRead >= m.createdAt ? <I.checks width={14} className="acc" /> : <I.check width={14} />)}</p>
            </div>
          </div>); })}
        <div ref={endRef} />
      </div>
      <div className="sticky bottom-[76px] md:bottom-0 px-3 py-2.5 flex gap-2 items-end border-t line" style={{ background: "var(--card)" }}>
        <input ref={fileRef} type="file" hidden accept="image/png,image/jpeg,image/webp,application/pdf,application/zip" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        <button className="p-2.5 press mute" onClick={() => fileRef.current?.click()} disabled={busy} aria-label="Файл"><I.clip /></button>
        <textarea className="inp flex-1 py-2.5 max-h-32" style={{ background: "var(--bg)" }} rows={1} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Написать сообщение…" />
        <button className="btn btn-p p-2.5 rounded-xl" onClick={() => send()} disabled={busy || !text.trim()} aria-label="Отправить"><I.arrow width={22} /></button>
      </div>
    </div>
  );
}

function ProfileView({ u, reviews, actions }: { u: any; reviews: any[] | null; actions?: React.ReactNode }) {
  const { toast } = useNav();
  const months = Math.max(0, Math.floor((Date.now() - new Date(u.createdAt).getTime()) / (30 * 86400000)));
  const since = months >= 12 ? `${Math.floor(months / 12)} ${plural(Math.floor(months / 12), "год", "года", "лет")}` : months > 0 ? `${months} мес.` : "Новичок";
  const positive = reviews && reviews.length ? Math.round((reviews.filter((r) => r.rating >= 4).length / reviews.length) * 100) + "%" : "—";
  const share = () => {
    const link = `https://t.me/share/url?url=${encodeURIComponent(`${location.origin}/users/${u.id}`)}&text=${encodeURIComponent(`Профиль ${u.firstName} на Freelance Hub`)}`;
    tg()?.openTelegramLink ? tg().openTelegramLink(link) : (navigator.clipboard?.writeText(`${location.origin}/users/${u.id}`), toast("Ссылка скопирована"));
  };
  return (
    <div className="pg pt-4 md:pt-0 grid md:grid-cols-[380px_1fr] gap-4 items-start">
      <div className="card p-5 rise">
        <div className="flex justify-end -mt-1 -mr-1"><button className="p-2 press mute" onClick={share} aria-label="Поделиться"><I.share width={20} /></button></div>
        <div className="flex items-center gap-4 -mt-4">
          <Avatar u={u} size={84} />
          <div className="min-w-0">
            <h1 className="text-xl font-bold flex items-center gap-1.5">{u.firstName}{u.completedCount >= 5 && u.ratingAvg >= 4.5 && <I.verified width={20} className="acc" />}</h1>
            {u.username && <p className="mute text-sm">@{u.username}</p>}
            <p className="text-sm mt-1 flex items-center gap-1"><I.star width={16} filled style={{ color: "var(--star)" }} /><b>{u.ratingCount ? u.ratingAvg.toFixed(1) : "—"}</b><span className="mute">({u.ratingCount} {plural(u.ratingCount, "отзыв", "отзыва", "отзывов")})</span></p>
          </div>
        </div>
        {u.specialization && <p className="mt-3 font-medium">{u.specialization}</p>}
        <div className="grid grid-cols-3 gap-2 mt-5 text-center">
          {[[u.completedCount, "Завершённых проектов"], [since, "На платформе"], [positive, "Положительных отзывов"]].map(([v, l], i) => (
            <div key={l} className="rise" style={{ animationDelay: `${i * 60}ms` }}><p className="text-lg font-bold">{v}</p><p className="text-[11px] mute leading-tight mt-0.5">{l}</p></div>))}
        </div>
        {actions && <div className="mt-5">{actions}</div>}
        {u.bio && <><h3 className="font-semibold mt-5">О себе</h3><p className="text-sm mt-1 whitespace-pre-wrap leading-relaxed">{u.bio}</p></>}
        {u.skills?.length > 0 && <div className="flex flex-wrap gap-2 mt-4">{u.skills.map((s: string) => <span key={s} className="chip">{s}</span>)}</div>}
        <p className="text-xs mute mt-5">На платформе с {new Date(u.createdAt).toLocaleDateString("ru-RU")}</p>
      </div>
      <div className="space-y-4">
        {u.portfolio?.length > 0 && <div className="card p-5 rise"><h3 className="font-semibold mb-3">Портфолио</h3><div className="grid sm:grid-cols-2 gap-2">{u.portfolio.map((p: any) => (
          <a key={p.id} href={p.url || undefined} target="_blank" rel="noreferrer noopener" className="rounded-xl border line p-3 block press lift"><b className="text-sm">{p.title}</b>{p.description && <p className="text-xs mute mt-1 line-clamp-2">{p.description}</p>}</a>))}</div></div>}
        <ReviewsBlock reviews={reviews} />
      </div>
    </div>
  );
}

function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? few : many;
}

/** Блок отзывов как в макете: средняя, распределение по звёздам, вкладки */
function ReviewsBlock({ reviews, onReply }: { reviews: any[] | null; onReply?: (r: any) => void }) {
  const [tab, setTab] = useState<"all" | "clients">("all");
  if (!reviews) return <div className="skel h-48" />;
  const n = reviews.length; const avg = n ? reviews.reduce((a, r) => a + r.rating, 0) / n : 0;
  const list = tab === "all" ? reviews : reviews.filter((r) => r.project?.clientId === r.authorId);
  return (
    <div className="card overflow-hidden rise">
      <div className="p-5 grid sm:grid-cols-[auto_1fr] gap-6 items-center">
        <div>
          <p className="text-3xl font-extrabold flex items-center gap-2"><I.star width={30} height={30} filled style={{ color: "var(--star)" }} />{n ? avg.toFixed(1) : "—"} <span className="text-xl font-bold">из 5</span></p>
          <p className="mute text-sm mt-1">На основе {n} {plural(n, "отзыва", "отзывов", "отзывов")}</p>
        </div>
        <div className="space-y-1.5">
          {[5, 4, 3, 2, 1].map((s) => { const c = reviews.filter((r) => r.rating === s).length; const pct = n ? Math.round((c / n) * 100) : 0; return (
            <div key={s} className="flex items-center gap-2 text-xs">
              <span className="w-3">{s}</span><I.star width={12} filled className="mute" />
              <div className="flex-1 h-2 rounded-full overflow-hidden" style={{ background: "var(--line)" }}><div className="h-full rounded-full grow" style={{ width: `${pct}%`, background: "var(--star)" }} /></div>
              <span className="w-8 text-right mute">{pct}%</span>
            </div>); })}
        </div>
      </div>
      <div className="flex gap-6 px-5 border-b line text-sm">
        {[["all", "Все отзывы"], ["clients", "Только от заказчиков"]].map(([k, l]) => (
          <button key={k} onClick={() => setTab(k as any)} className={`pb-2.5 border-b-2 transition-colors ${tab === k ? "acc font-semibold" : "mute border-transparent"}`} style={tab === k ? { borderColor: "var(--acc2)" } : {}}>{l}</button>))}
      </div>
      <div className="divide-y" style={{ borderColor: "var(--line)" }}>
        {list.length === 0 ? <p className="mute text-sm p-5">Отзывов пока нет</p> : list.map((r) => <ReviewItem key={r.id} r={r} onReply={onReply && !r.reply ? () => onReply(r) : undefined} />)}
      </div>
    </div>
  );
}

function ReviewItem({ r, onReply }: { r: any; onReply?: () => void }) {
  return (
    <div className="p-5 flex gap-3" style={{ borderColor: "var(--line)" }}>
      <Avatar u={r.author} size={40} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap text-sm"><b>{r.author.username ? `@${r.author.username}` : r.author.firstName}</b><span className="flex items-center gap-0.5"><I.star width={14} filled style={{ color: "var(--star)" }} /><b>{r.rating.toFixed(1)}</b></span><span className="mute text-xs">{new Date(r.createdAt).toLocaleDateString("ru-RU")}</span></div>
        {r.project?.order?.title && <p className="text-xs mute mt-0.5">Заказ: {r.project.order.title}</p>}
        <p className="text-sm mt-1.5 whitespace-pre-wrap">{r.text}</p>
        {r.reply && <div className="mt-3 rounded-xl p-3 text-sm" style={{ background: "var(--acc-soft)" }}><p className="text-xs acc font-semibold mb-0.5">Ответ</p>{r.reply}</div>}
        {onReply && <button className="text-sm acc font-medium mt-2" onClick={onReply}>Ответить</button>}
      </div>
    </div>
  );
}
function PublicProfile({ id }: { id: string }) {
  const { me, go } = useNav(); const [report, setReport] = useState(false);
  const u = useLoad(() => api(`/users/${id}`), [id]); const r = useLoad(() => api(`/users/${id}/reviews`), [id]);
  if (u.err) return <Err text={u.err} retry={u.reload} />;
  if (!u.data) return <div className="pt-6"><Skeleton n={2} /></div>;
  return (
    <>
      <ProfileView u={u.data} reviews={r.data} actions={id !== me.id && (
        <div className="flex gap-2"><button className="btn btn-p flex-1" onClick={async () => { const c = await api("/conversations", { body: { userId: id } }); go(`/messages/${c.id}`); }}><I.chat width={18} />Написать</button>
          <button className="btn btn-o" onClick={() => setReport(true)} aria-label="Пожаловаться"><I.flag width={18} /></button></div>)} />
      <ReportSheet open={report} onClose={() => setReport(false)} targetType="USER" targetId={id} />
    </>
  );
}

function MyProfile() {
  const { me, setMe, toast, go } = useNav();
  const [edit, setEdit] = useState(false); const [f, setF] = useState({ bio: "", specialization: "", skills: "" });
  const [pf, setPf] = useState({ title: "", description: "", url: "" }); const [pfOpen, setPfOpen] = useState(false);
  const full = useLoad(() => api("/me"), []); const reviews = useLoad(() => api(`/users/${me.id}/reviews`), [me.id]);
  const save = async () => {
    try { const u = await api("/me", { method: "PATCH", body: { bio: f.bio, specialization: f.specialization, skills: f.skills.split(",").map((s) => s.trim()).filter(Boolean) } }); setMe({ ...me, ...u }); full.reload(); setEdit(false); toast("Профиль сохранён"); }
    catch (e) { toast(errText(e)); }
  };
  if (!full.data) return <div className="pt-6"><Skeleton n={2} /></div>;
  const u = full.data;
  return (
    <div>
      <ProfileView u={u} reviews={reviews.data} actions={
        <div className="flex gap-2">
          <button className="btn btn-o flex-1" onClick={() => { setF({ bio: u.bio ?? "", specialization: u.specialization ?? "", skills: u.skills.join(", ") }); setEdit(true); }}><I.edit width={18} />Редактировать</button>
          <button className="btn btn-o" onClick={() => setPfOpen(true)} aria-label="Добавить работу"><I.plus width={18} /></button>
          <button className="btn btn-o" onClick={() => go("/settings")} aria-label="Настройки"><I.gear width={18} /></button>
        </div>} />
      {u.portfolio.length > 0 && <Section title="Управление портфолио"><div className="space-y-2">{u.portfolio.map((p: any) => (
        <div key={p.id} className="flex items-center gap-2 text-sm"><span className="flex-1 truncate">{p.title}</span><button className="p-2 press" aria-label="Удалить" onClick={async () => { await api(`/me/portfolio/${p.id}`, { method: "DELETE" }); full.reload(); }}><I.trash width={18} /></button></div>))}</div></Section>}
      <Sheet open={edit} onClose={() => setEdit(false)}>
        <h3 className="text-lg font-bold mb-4">Профиль</h3>
        <Field label="Специализация"><input className="inp" maxLength={120} value={f.specialization} onChange={(e) => setF({ ...f, specialization: e.target.value })} placeholder="UI/UX дизайнер" /></Field>
        <Field label="О себе"><textarea className="inp min-h-[100px]" maxLength={2000} value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} /></Field>
        <Field label="Навыки" hint="Через запятую"><input className="inp" value={f.skills} onChange={(e) => setF({ ...f, skills: e.target.value })} /></Field>
        <button className="btn btn-p w-full" onClick={save}>Сохранить</button>
      </Sheet>
      <Sheet open={pfOpen} onClose={() => setPfOpen(false)}>
        <h3 className="text-lg font-bold mb-4">Работа в портфолио</h3>
        <Field label="Название"><input className="inp" maxLength={120} value={pf.title} onChange={(e) => setPf({ ...pf, title: e.target.value })} /></Field>
        <Field label="Описание"><textarea className="inp" maxLength={1000} value={pf.description} onChange={(e) => setPf({ ...pf, description: e.target.value })} /></Field>
        <Field label="Ссылка"><input className="inp" type="url" value={pf.url} onChange={(e) => setPf({ ...pf, url: e.target.value })} placeholder="https://" /></Field>
        <button className="btn btn-p w-full" disabled={!pf.title} onClick={async () => { try { await api("/me/portfolio", { body: { title: pf.title, ...(pf.description && { description: pf.description }), ...(pf.url && { url: pf.url }) } }); setPf({ title: "", description: "", url: "" }); setPfOpen(false); full.reload(); toast("Добавлено"); } catch (e) { toast(errText(e)); } }}>Добавить</button>
      </Sheet>
    </div>
  );
}

function MyReviews() {
  const { me, toast } = useNav();
  const { data, err, reload } = useLoad(() => api(`/users/${me.id}/reviews`), []);
  const [replyTo, setReplyTo] = useState<any>(null); const [reply, setReply] = useState("");
  return (
    <div>
      <Header title="Отзывы" />
      <div className="pg">{err ? <Err text={err} retry={reload} /> : <ReviewsBlock reviews={data} onReply={setReplyTo} />}</div>
      <Sheet open={!!replyTo} onClose={() => setReplyTo(null)}>
        <h3 className="text-lg font-bold mb-4">Ответ на отзыв</h3>
        <textarea className="inp min-h-[100px]" maxLength={2000} value={reply} onChange={(e) => setReply(e.target.value)} />
        <button className="btn btn-p w-full mt-4" disabled={!reply.trim()} onClick={async () => { try { await api(`/reviews/${replyTo.id}/reply`, { body: { reply } }); setReply(""); setReplyTo(null); reload(); toast("Ответ опубликован"); } catch (e) { toast(errText(e)); } }}>Ответить</button>
      </Sheet>
    </div>
  );
}
function Settings() {
  const { toast } = useNav();
  const { data, reload } = useLoad(() => api("/me"), []); const cats = useLoad(() => api("/categories"), []);
  if (!data) return <div className="pt-6"><Skeleton /></div>;
  const ns = data.notificationSettings ?? {}; const interests = new Set(data.interests.map((i: any) => i.categoryId));
  const toggle = async (k: string) => { haptic(); await api("/me/notifications", { method: "PATCH", body: { [k]: !ns[k] } }); reload(); };
  const toggleCat = async (id: string) => { haptic(); const s = new Set(interests); s.has(id) ? s.delete(id) : s.add(id); await api("/me", { method: "PATCH", body: { interests: [...s] } }); reload(); };
  return (
    <div className="pb-6">
      <Header title="Настройки" />
      <Section title="Уведомления в Telegram">
        <div className="card divide-y" style={{ borderColor: "var(--line)" }}>
          {[["newOrders", "Новые заказы по интересам"], ["newOffers", "Новые отклики"], ["offerAccepted", "Принятие предложения"], ["newMessages", "Новые сообщения"], ["orderCompleted", "Завершение заказа"], ["newReviews", "Новые отзывы"], ["ratingChanged", "Изменение рейтинга"]].map(([k, l]) => (
            <button key={k} className="w-full flex justify-between items-center px-4 py-3.5" style={{ borderColor: "var(--line)" }} onClick={() => toggle(k)}>
              <span>{l}</span>
              <span className="w-11 h-6 rounded-full border relative transition-colors" style={{ background: ns[k] ? "var(--fg)" : "transparent", borderColor: "var(--fg)" }}>
                <span className="absolute top-0.5 w-[18px] h-[18px] rounded-full transition-all" style={{ left: ns[k] ? 22 : 2, background: ns[k] ? "var(--bg)" : "var(--fg)" }} /></span>
            </button>))}
        </div>
      </Section>
      <Section title="Интересующие категории"><p className="text-xs mute mb-2">Пришлём уведомление о новых заказах в этих категориях</p>
        <div className="flex flex-wrap gap-2">{cats.data?.map((c: any) => <button key={c.id} className={`chip ${interests.has(c.id) ? "chip-on" : ""}`} onClick={() => toggleCat(c.id)}>{c.nameRu}</button>)}</div></Section>
      <Section title="Язык"><div className="flex gap-2">{[["ru", "Русский"], ["ky", "Кыргызча"], ["en", "English"]].map(([k, l]) => (
        <button key={k} className={`chip ${data.language === k ? "chip-on" : ""}`} onClick={async () => { await api("/me", { method: "PATCH", body: { language: k } }); reload(); toast("Сохранено"); }}>{l}</button>))}</div>
        <p className="text-xs mute mt-2">Интерфейс на кыргызском и английском — в разработке (сохраняется язык уведомлений).</p></Section>
      {!tg()?.initData && <div className="pg mt-8"><button className="btn btn-o w-full" style={{ color: "var(--danger)" }} onClick={() => { logout(); window.location.replace("/"); }}>Выйти из аккаунта</button></div>}
    </div>
  );
}

/* ================= Админ-панель ================= */
function Admin() {
  const { me, toast } = useNav();
  const [tab, setTab] = useState("stats");
  const path = tab === "stats" ? "/admin/stats" : `/admin/${tab}`;
  const { data, err, reload } = useLoad(() => api(path), [tab]);
  const run = async (p: string, body: any, ok = "Готово") => { try { await api(p, { body }); toast(ok); reload(); } catch (e) { toast(errText(e)); } };
  const ask = (q: string) => (typeof window !== "undefined" ? window.prompt(q) : null);
  const tabs = [["stats", "Статистика"], ["complaints", "Жалобы"], ["users", "Пользователи"], ["orders", "Заказы"], ["offers", "Предложения"], ["reviews", "Отзывы"], ...(me.adminRole !== "MODERATOR" ? [["categories", "Категории"], ["logs", "Журнал"]] : [])];
  return (
    <div className="pb-6">
      <Header title="Админ-панель" right={<span className="chip chip-on">{me.adminRole}</span>} />
      <div className="flex gap-2 px-4 pb-4 overflow-x-auto">{tabs.map(([k, l]) => <button key={k} className={`chip ${tab === k ? "chip-on" : ""}`} onClick={() => setTab(k)}>{l}</button>)}</div>
      {err ? <Err text={err} retry={reload} /> : !data ? <Skeleton /> : (
        <div className="pg space-y-2">
          {tab === "stats" && <div className="grid grid-cols-2 gap-3">{Object.entries(data).map(([k, v]: any, i) => <div key={k} className="card p-4 rise" style={{ animationDelay: `${i * 40}ms` }}><p className="text-2xl font-bold">{v}</p><p className="text-xs mute">{({ users: "Пользователи", orders: "Заказы", offers: "Предложения", projects: "Проекты", reviews: "Отзывы", openComplaints: "Открытые жалобы" } as any)[k]}</p></div>)}</div>}
          {tab === "complaints" && data.map((c: any) => <div key={c.id} className="card p-3 text-sm"><div className="flex justify-between"><b>{c.targetType} · {c.targetId.slice(-6)}</b><span className="chip">{c.status}</span></div><p className="mt-1">{c.reason}</p><p className="text-xs mute">от {c.author.firstName} · {date(c.createdAt)}</p>
            {c.status === "OPEN" && <div className="flex gap-2 mt-2"><button className="btn btn-p py-1.5 px-3 text-xs" onClick={() => run(`/admin/complaints/${c.id}/resolve`, { status: "RESOLVED", resolution: ask("Решение") ?? undefined })}>Решено</button><button className="btn btn-o py-1.5 px-3 text-xs" onClick={() => run(`/admin/complaints/${c.id}/resolve`, { status: "REJECTED" })}>Отклонить</button>
              {c.targetType === "REVIEW" && <button className="btn btn-o py-1.5 px-3 text-xs" onClick={() => { const r = ask("Причина скрытия отзыва"); r && run(`/admin/reviews/${c.targetId}/hide`, { hidden: true, reason: r }); }}>Скрыть отзыв</button>}
              {c.targetType === "ORDER" && <button className="btn btn-o py-1.5 px-3 text-xs" onClick={() => run(`/admin/orders/${c.targetId}/hide`, { hidden: true })}>Скрыть заказ</button>}
              {c.targetType === "USER" && <button className="btn btn-o py-1.5 px-3 text-xs" onClick={() => run(`/admin/users/${c.targetId}/block`, { blocked: true, reason: ask("Причина") ?? undefined })}>Блок</button>}</div>}</div>)}
          {tab === "users" && data.map((u: any) => <div key={u.id} className="card p-3 text-sm flex items-center gap-2"><Avatar u={u} size={32} /><div className="flex-1 min-w-0"><b>{u.firstName}</b> <span className="mute">@{u.username}</span><p className="text-xs mute">{u.adminRole !== "NONE" && `${u.adminRole} · `}{u.isBlocked ? "ЗАБЛОКИРОВАН" : "активен"}</p></div>
            {u.id !== me.id && <button className="btn btn-o py-1.5 px-3 text-xs" onClick={() => run(`/admin/users/${u.id}/block`, { blocked: !u.isBlocked, reason: u.isBlocked ? undefined : ask("Причина") ?? undefined })}>{u.isBlocked ? "Разблок" : "Блок"}</button>}
            {me.adminRole === "SUPERADMIN" && u.id !== me.id && <select className="inp py-1 w-auto text-xs" value={u.adminRole} onChange={(e) => run(`/admin/users/${u.id}/role`, { role: e.target.value })}>{["NONE", "MODERATOR", "ADMIN"].map((r) => <option key={r}>{r}</option>)}</select>}</div>)}
          {tab === "orders" && data.map((o: any) => <div key={o.id} className="card p-3 text-sm flex items-center gap-2"><div className="flex-1 min-w-0"><b className="line-clamp-1">{o.title}</b><p className="text-xs mute">{STATUS[o.status]} · {o.author.firstName}{o.isHidden ? " · СКРЫТ" : ""}{o.deletedAt ? " · удалён" : ""}</p></div>
            <button className="btn btn-o py-1.5 px-3 text-xs" onClick={() => run(`/admin/orders/${o.id}/hide`, { hidden: !o.isHidden })}>{o.isHidden ? "Показать" : "Скрыть"}</button></div>)}
          {tab === "offers" && data.map((f: any) => <div key={f.id} className="card p-3 text-sm"><b className="line-clamp-1">{f.order.title}</b><p className="text-xs mute">{f.freelancer.firstName} · {money(f.price)} · {STATUS[f.status]}</p></div>)}
          {tab === "reviews" && data.map((r: any) => <div key={r.id} className="card p-3 text-sm"><div className="flex justify-between"><span>{r.author.firstName} → {r.target.firstName}</span><Stars value={r.rating} size={12} /></div><p className="mt-1">{r.text}</p>{r.isHidden && <p className="text-xs mute">Скрыт: {r.hiddenReason}</p>}
            {r.isHidden && <button className="btn btn-o py-1.5 px-3 text-xs mt-2" onClick={() => run(`/admin/reviews/${r.id}/hide`, { hidden: false, reason: "восстановлен" })}>Восстановить</button>}</div>)}
          {tab === "categories" && <>
            <button className="btn btn-p w-full" onClick={() => { const slug = ask("slug (латиница)"); const ru = ask("Название RU"); const ky = ask("Название KY"); const en = ask("Название EN"); slug && ru && ky && en && run("/admin/categories", { slug, nameRu: ru, nameKy: ky, nameEn: en }); }}><I.plus width={18} />Категория</button>
            {data.map((c: any) => <div key={c.id} className="card p-3 text-sm flex items-center"><span className="flex-1">{c.nameRu} <span className="mute">/{c.slug}</span></span><button className="btn btn-o py-1.5 px-3 text-xs" onClick={() => run(`/admin/categories/${c.id}/toggle`, {})}>{c.isActive ? "Отключить" : "Включить"}</button></div>)}</>}
          {tab === "logs" && data.map((l: any) => <div key={l.id} className="text-xs border-b line py-2"><b>{l.action}</b> · {l.targetType} {l.targetId.slice(-6)} · {l.admin.firstName} · {new Date(l.createdAt).toLocaleString("ru-RU")}</div>)}
        </div>
      )}
    </div>
  );
}
