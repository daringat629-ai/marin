import type { SVGProps } from "react";

const base = (p: SVGProps<SVGSVGElement>) => ({
  width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
  strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, ...p,
});

export const I = {
  home: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z" /></svg>,
  list: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" /></svg>,
  plus: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="M12 5v14M5 12h14" /></svg>,
  chat: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="M4 5h16v11H8l-4 4z" /></svg>,
  user: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>,
  star: (p: SVGProps<SVGSVGElement> & { filled?: boolean }) => { const { filled, ...r } = p; return <svg {...base(r)} fill={filled ? "currentColor" : "none"}><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" /></svg>; },
  search: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>,
  bookmark: (p: SVGProps<SVGSVGElement> & { filled?: boolean }) => { const { filled, ...r } = p; return <svg {...base(r)} fill={filled ? "currentColor" : "none"}><path d="M6 3h12v18l-6-4-6 4z" /></svg>; },
  flag: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="M5 21V4h11l-1.5 4L16 12H5" /></svg>,
  send: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="M4 12 20 4l-6 16-3-7z" /></svg>,
  clip: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7" /></svg>,
  check: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="m5 12 5 5 9-10" /></svg>,
  checks: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="m2 12 5 5 9-10M12 16l1 1 9-10" /></svg>,
  x: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="M6 6l12 12M18 6 6 18" /></svg>,
  gear: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" /></svg>,
  briefcase: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><rect x="3" y="7" width="18" height="13" rx="1" /><path d="M8 7V4h8v3M3 13h18" /></svg>,
  clock: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>,
  shield: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" /></svg>,
  file: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="M6 3h8l4 4v14H6z M14 3v4h4" /></svg>,
  trash: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14" /></svg>,
  edit: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="M4 20h4L19 9l-4-4L4 16z" /></svg>,
  arrow: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="M9 6l6 6-6 6" /></svg>,
  arrowR: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="M5 12h14M13 6l6 6-6 6" /></svg>,
  heart: (p: SVGProps<SVGSVGElement> & { filled?: boolean }) => { const { filled, ...r } = p; return <svg {...base(r)} fill={filled ? "currentColor" : "none"}><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></svg>; },
  bell: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0" /></svg>,
  calendar: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>,
  share: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="6" r="2.5" /><circle cx="18" cy="18" r="2.5" /><path d="m8.2 10.8 7.6-3.6M8.2 13.2l7.6 3.6" /></svg>,
  sun: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>,
  moon: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" /></svg>,
  crown: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="m3 7 4.5 4L12 5l4.5 6L21 7l-2 11H5z" /></svg>,
  verified: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)} stroke="none" fill="currentColor"><path d="M12 2l2.4 1.8 3-.2.9 2.9 2.5 1.7-1 2.8 1 2.8-2.5 1.7-.9 2.9-3-.2L12 22l-2.4-1.8-3 .2-.9-2.9L3.2 15.8l1-2.8-1-2.8 2.5-1.7.9-2.9 3 .2z" /><path d="m8 12 3 3 5-6" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  code: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14" /></svg>,
  pen: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="M12 19l7-7 3 3-7 7zM18 13l-1.5-7.5L2 2l3.5 14.5L13 18zM2 2l7.6 7.6" /><circle cx="11" cy="11" r="2" /></svg>,
  film: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4" /></svg>,
  megaphone: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="M3 11v2l13 5V6zM16 9a3 3 0 0 1 0 6M6 14l1 5h3l-1-4" /></svg>,
  bot: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><rect x="4" y="8" width="16" height="11" rx="3" /><path d="M12 8V4M9 13h.01M15 13h.01M9 16h6" /></svg>,
  type: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="M4 6V4h16v2M12 4v16M9 20h6" /></svg>,
  grad: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="m2 9 10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5" /></svg>,
  grid: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></svg>,
  download: (p: SVGProps<SVGSVGElement>) => <svg {...base(p)}><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>,
};

/** Обложки категорий: градиент + векторная иллюстрация (без растровых картинок) */
export const CAT_ART: Record<string, { g: string; icon: keyof typeof I }> = {
  design: { g: "linear-gradient(135deg,#6d5dfc,#a855f7 55%,#3b82f6)", icon: "pen" },
  dev: { g: "linear-gradient(135deg,#0f172a,#1e3a8a 60%,#0ea5e9)", icon: "code" },
  bots: { g: "linear-gradient(135deg,#0c4a6e,#0891b2 60%,#22d3ee)", icon: "bot" },
  smm: { g: "linear-gradient(135deg,#1d4ed8,#6366f1 50%,#f59e0b)", icon: "megaphone" },
  texts: { g: "linear-gradient(135deg,#065f46,#16a34a 60%,#a3e635)", icon: "type" },
  video: { g: "linear-gradient(135deg,#1c1917,#9a3412 55%,#f97316)", icon: "film" },
  edu: { g: "linear-gradient(135deg,#4c1d95,#7c3aed 55%,#f472b6)", icon: "grad" },
  other: { g: "linear-gradient(135deg,#111827,#374151 60%,#22c55e)", icon: "grid" },
};

export function Stars({ value, size = 14 }: { value: number; size?: number }) {
  return (
    <span className="inline-flex gap-[1px] align-middle" style={{ color: "var(--star)" }}>
      {[1, 2, 3, 4, 5].map((i) => <I.star key={i} width={size} height={size} filled={i <= Math.round(value)} style={{ opacity: i <= Math.round(value) ? 1 : .35 }} />)}
    </span>
  );
}
