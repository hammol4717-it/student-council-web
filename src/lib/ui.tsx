// 화면 도우미: 행사·항목 목록 (R item_choices), 알림, 작은 부품
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import type { Config } from "../engine/config";

export const won = (x: number | null | undefined) => (x === null || x === undefined ? "" : Math.round(x).toLocaleString("en-US"));
export const ACTIONS = [
  { v: "일반", label: "보통" },
  { v: "상계", label: "잘못 결제 후 환불" },
  { v: "제외", label: "결산에서 빼기" },
];

/** 그 통장의 행사 목록 (결산안 순서) */
export const eventsOf = (cfg: Config, acc: string) =>
  cfg.units.filter((u) => u.통장 === acc && u.유형 === "행사").sort((a, b) => Number(a.순서) - Number(b.순서)).map((u) => u.결산단위);

/** 규칙이 알아서 넣는 항목 (이자·캐시백·수수료·이월) — 사람이 고를 일이 없어 목록에서 숨긴다 */
function autoItems(cfg: Config, systems: string[]) {
  const u = systems.length ? cfg.units.filter((x) => systems.includes(x.코드체계)) : cfg.units;
  return new Set([...cfg.rules.filter((r) => r.자동귀속.toUpperCase() === "Y" && r.항목).map((r) => r.항목), ...u.map((x) => x.이월항목).filter(Boolean)]);
}
/** 고른 행사의 코드체계 항목만, 세입 먼저 (R item_choices) */
export function itemChoices(cfg: Config, event?: string): { v: string; label: string }[] {
  const sys = [...new Set(cfg.units.filter((u) => u.결산단위 === event).map((u) => u.코드체계))];
  const cd = sys.length ? cfg.codes.filter((c) => sys.includes(c.코드체계)) : cfg.codes;
  const auto = autoItems(cfg, sys);
  const items = [...new Set(cd.map((c) => c.항목))].filter((i) => !auto.has(i));
  const side = (i: string) => cd.find((c) => c.항목 === i)?.구분 === "세입" ? 0 : 1;
  return items.map((v, k) => ({ v, k })).sort((a, b) => side(a.v) - side(b.v) || a.k - b.k).map(({ v }) => {
    const d = cfg.items_standard.find((x) => x.항목 === v)?.설명;
    return { v, label: d ? `${v} — ${d}` : v };
  });
}

// ---- 알림 (하나씩 바뀌어 나옴) ----
interface Toast { msg: string; action?: { label: string; run: () => void } }
const TC = createContext<(t: Toast | null) => void>(() => {});
export const useToast = () => useContext(TC);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<Toast | null>(null);
  const [timer, setTimer] = useState<number | undefined>();
  const show = useCallback((x: Toast | null) => {
    setT(x);
    window.clearTimeout(timer);
    if (x) setTimer(window.setTimeout(() => setT(null), 7000));
  }, [timer]);
  return (
    <TC.Provider value={show}>
      {children}
      {t && (
        <div className="toast" role="status">
          <span>{t.msg}</span>
          {t.action && <button onClick={() => { t.action!.run(); setT(null); }}>{t.action.label}</button>}
          <button className="x" aria-label="닫기" onClick={() => setT(null)}>×</button>
        </div>
      )}
    </TC.Provider>
  );
}

export function Help({ text }: { text: string }) {
  return <span className="qh" title={text} aria-label={text} tabIndex={0} role="img">?</span>;
}

export function download(name: string, data: Uint8Array | string, type: string) {
  const blob = new Blob([data as BlobPart], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** 로고: 둥근 사각형 안의 결산 표 모양 */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#6366f1" /><stop offset="1" stopColor="#8b5cf6" /></linearGradient></defs>
      <rect width="32" height="32" rx="8" fill="url(#lg)" />
      <path d="M9 11h14M9 16h14M9 21h8" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="22" cy="21" r="2.2" fill="#fff" />
    </svg>
  );
}

/** 이메일 첫 글자 동그라미 */
export function Avatar({ email, size = 28 }: { email: string; size?: number }) {
  const hue = [...email].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  return <span className="avatar" style={{ width: size, height: size, background: `hsl(${hue} 55% 52%)` }} title={email}>{email[0]?.toUpperCase()}</span>;
}
