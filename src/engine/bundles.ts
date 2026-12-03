// 묶음 제안과 추천 행사 — R 07_verify.R (find_bundles, bundle_odd, odd_summary, suggest_events, nearby_tx).
// 묶음: ① 같은 금액 개인 입금 덩어리(참가비) ② 카카오페이로 나간 돈 ③ 택시 ④ 같은 가맹점 결제 ⑤ 여러 명에게 몇 분 사이 보낸 돈
//       ⑥ 규칙이 행사를 알아서 붙이는 거래(캐시백·이자·수수료, 확인용). 행사는 사람이 정한다.
import { cfgValue, type Config } from "./config";
import type { Cls } from "./classify";
import { won } from "./settle";

const PERSON = ["일반입금", "일반이체"];
const byTime = (a: Cls, b: Cls) => a.t - b.t || a.file_row - b.file_row;
const stableSort = <T>(v: T[], cmp: (a: T, b: T) => number) => v.map((x, i) => ({ x, i })).sort((a, b) => cmp(a.x, b.x) || a.i - b.i).map((o) => o.x);
const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** R 의 sort(table(v), decreasing = TRUE): 값 순으로 센 뒤 많은 순 (같으면 값 순) */
function countSorted<T extends string | number>(v: T[]): [T, number][] {
  const m = new Map<T, number>();
  for (const x of v) m.set(x, (m.get(x) ?? 0) + 1);
  const keys = [...m.keys()].sort((a, b) => (typeof a === "number" ? (a as number) - (b as number) : cmpStr(String(a), String(b))));
  return stableSort(keys.map((k) => [k, m.get(k)!] as [T, number]), (a, b) => b[1] - a[1]);
}

export function amountMix(v: number[]): string {
  const parts = countSorted(v.map(Math.abs)).map(([a, n]) => `${won(a)}원${n > 1 ? `×${n}` : ""}`);
  const p = parts.length > 3 ? [...parts.slice(0, 3), `외 ${parts.length - 3}가지`] : parts;
  return p.join(", ");
}

function mostly<T extends string | number>(v: T[]): T | null {
  const c = countSorted(v);
  return c.length && c[0][1] >= 2 && c[0][1] > v.length / 2 ? c[0][0] : null;
}

/** 묶음 안에서 나머지와 다른 줄의 이유 ("" = 같음) */
export function bundleOdd(ix: Cls[], kind: string): string[] {
  const why = ix.map(() => "");
  const add = (k: number, msg: string) => (why[k] = why[k] ? `${why[k]} · ${msg}` : msg);
  if (kind === "카카오페이로 나간 돈" || kind === "여러 명에게 보낸 돈") {
    const a = ix.map((c) => Math.abs(c.amount));
    const top = mostly(a);
    if (top !== null) a.forEach((x, k) => x !== top && add(k, `금액 다름 ${won(x)}원 (대부분 ${won(top)}원)`));
  }
  const ct = ix.map((c) => c.category);
  const topc = mostly(ct);
  if (topc !== null) ct.forEach((x, k) => x !== topc && add(k, `거래구분 다름 (${x})`));
  if (kind === "같은 금액 입금" || kind === "여러 명에게 보낸 돈") {
    const d = ix.map((c) => c.desc);
    d.forEach((x, k) => { const n = d.filter((y) => y === x).length; if (n > 1) add(k, `같은 사람 ${n}번`); });
  }
  return why;
}

export function oddSummary(ix: Cls[], why: string[]): string {
  const n = why.filter(Boolean).length;
  if (!n) return "";
  const bits: string[] = [];
  const am = ix.filter((_, k) => why[k].includes("금액 다름"));
  if (am.length) bits.push(`금액 다름 ${[...new Set(am.map((c) => Math.abs(c.amount)))].sort((a, b) => a - b).map(won).join("·")}원`);
  const ctN = why.filter((w) => w.includes("거래구분 다름")).length;
  if (ctN) bits.push(`거래구분 다름 ${ctN}`);
  const dp = ix.filter((_, k) => why[k].includes("같은 사람"));
  if (dp.length) bits.push(`같은 사람 여러 번 ${new Set(dp.map((c) => c.desc)).size}명`);
  return `${n}건 — ${bits.join(", ")}`;
}

export interface Bundle {
  묶음: string; 통장: string; 종류: string; 내용: string; 추정: string; 건수: number; 금액합계: number; 기간: string; 다른줄: string; 지금지정: string;
  auto: boolean;
  keys: string[];
  /** 다른 줄의 거래 키 → 이유 */
  odd: Record<string, string>;
}

export function findBundles(cls: Cls[], cfg: Config): Bundle[] {
  const minN = Number.parseInt(cfgValue(cfg, "묶음_최소건수", "5"), 10);
  const minPay = Number.parseInt(cfgValue(cfg, "묶음_최소건수_결제", "2"), 10);
  const gapH = Number(cfgValue(cfg, "묶음_간격_시간", "24"));
  const payCats = cfgValue(cfg, "묶음_결제거래구분", cfgValue(cfg, "증빙서_대상거래구분", "체크카드결제")).split("|");
  const kakao = new RegExp(cfgValue(cfg, "묶음_간편송금_패턴", "카카오페이|토스페이"));
  const burstMin = Number(cfgValue(cfg, "묶음_연속송금_분", "10"));
  const taxiRe = new RegExp(cfgValue(cfg, "묶음_택시_패턴", "택시"));
  const runs = (ix: Cls[], gap = gapH): Cls[][] => {
    const s = stableSort(ix, byTime);
    if (s.length < 2) return [s];
    const out: Cls[][] = [[s[0]]];
    for (let i = 1; i < s.length; i++) {
      if ((s[i].t - s[i - 1].t) / 3600e3 > gap) out.push([]);
      out[out.length - 1].push(s[i]);
    }
    return out;
  };
  type F = { acc: string; kind: string; what: string; ix: Cls[]; hint: string; auto?: boolean };
  const found: F[] = [];
  const accs = [...new Set(cls.map((c) => c.account))];
  for (const acc of accs) {
    const a = cls.filter((c) => c.account === acc);
    const dep = a.filter((c) => c.amount > 0 && PERSON.includes(c.category) && !c.rule_id);
    for (const amt of [...new Set(dep.map((c) => c.amount))].sort((x, y) => y - x))
      for (const r of runs(dep.filter((c) => c.amount === amt)))
        if (r.length >= minN) found.push({ acc, kind: "같은 금액 입금", what: `${won(amt)}원`, ix: r, hint: `참가비로 추정 (${new Set(r.map((c) => c.desc)).size}명이 같은 금액)` });
    const out = a.filter((c) => c.amount < 0 && !c.rule_id);
    const kk = out.filter((c) => kakao.test(c.desc) && c.category !== "체크카드결제");
    for (const r of runs(kk))
      if (r.length >= minPay) {
        const tenk = r.filter((c) => Math.abs(c.amount) % 10000 === 0).length / r.length >= 0.5;
        found.push({ acc, kind: "카카오페이로 나간 돈", what: amountMix(r.map((c) => c.amount)), ix: r,
          hint: tenk ? "환불·정산 송금으로 추정 (카카오페이로 송금하면 10,000원씩 자동충전되어 빠짐). 금액이 다른 줄은 따로 확인" : "카카오페이 결제·송금. 무엇에 쓴 돈인지 확인" });
      }
    let pay = out.filter((c) => payCats.includes(c.category) && !kk.includes(c));
    const taxi = pay.filter((c) => taxiRe.test(c.desc));
    pay = pay.filter((c) => !taxi.includes(c));
    for (const r of runs(taxi))
      if (r.length >= minPay) found.push({ acc, kind: "택시 결제", what: `택시 ${r.length}번`, ix: r, hint: "택시를 여러 번 탄 날 (보통 교통비). 같은 날 다른 행사로 탄 택시가 섞이지 않았는지 확인" });
    for (const m of [...new Set(pay.map((c) => c.desc))])
      for (const r of runs(pay.filter((c) => c.desc === m)))
        if (r.length >= minPay) found.push({ acc, kind: "같은 가맹점 결제", what: m, ix: r, hint: "같은 가게에서 여러 번 결제 (물품·식비 등). 영수증으로 품목 확인" });
    const po = out.filter((c) => PERSON.includes(c.category) && !kk.includes(c));
    for (const r of runs(po, burstMin / 60))
      if (r.length >= minPay + 1) found.push({ acc, kind: "여러 명에게 보낸 돈", what: amountMix(r.map((c) => c.amount)), ix: r, hint: `${new Set(r.map((c) => c.desc)).size}명에게 몇 분 사이에 보냄 → 환불·차액 반환으로 추정` });
    const au = a.filter((c) => c.r_자동귀속 === "Y" && c.처리 !== "제외");
    for (const it of [...new Set(au.map((c) => c.항목))]) {
      const r = stableSort(au.filter((c) => c.항목 === it), byTime);
      found.push({ acc, kind: "자동으로 정해지는 거래", what: it, ix: r, auto: true,
        hint: it === "캐시백" ? "카드 결제 바로 뒤(몇 초 안)에 들어온 캐시백은 그 결제의 행사로, 나머지는 다음에 정한 행사로 자동으로 들어갑니다. 다르면 여기서 고칩니다"
          : "다음에 정한 행사(없으면 마지막 행사)로 자동으로 들어갑니다. 다르면 여기서 고칩니다" });
    }
  }
  const first = (f: F) => Math.min(...f.ix.map((c) => c.t));
  const sorted = stableSort(found, (x, y) => accs.indexOf(x.acc) - accs.indexOf(y.acc) || Number(!!x.auto) - Number(!!y.auto) || first(x) - first(y));
  return sorted.map((f, k) => {
    const why = bundleOdd(f.ix, f.kind);
    const d = f.ix.map((c) => c.dt_str.slice(5, 10));
    const dmin = [...d].sort(cmpStr)[0], dmax = [...d].sort(cmpStr)[d.length - 1];
    return {
      묶음: `B${String(k + 1).padStart(2, "0")}`, 통장: f.acc, 종류: f.kind, 내용: f.what, 추정: f.hint, 건수: f.ix.length,
      금액합계: f.ix.reduce((s, c) => s + c.amount, 0), 기간: dmin === dmax ? dmin : `${dmin} ~ ${dmax}`, 다른줄: oddSummary(f.ix, why),
      지금지정: countSorted(f.ix.map((c) => c.행사 || "구분 불가")).map(([e, n]) => `${e} ${n}`).join(", "),
      auto: !!f.auto, keys: f.ix.map((c) => c.tx_key),
      odd: Object.fromEntries(f.ix.map((c, j) => [c.tx_key, why[j]]).filter(([, w]) => w)),
    };
  });
}

// ---- 남은 거래 한 건: 추천 행사와 앞뒤 거래 (② 3 한 건씩) ----
// 같은 통장에서 사람이 행사를 정한 거래 중 ① 같은 상대의 가장 가까운 거래 ② 바로 앞 ③ 바로 뒤 (각각 days 일 안, 서로 다른 행사 최대 3개)
export function suggestEvents(cls: Cls[], key: string, days = 3): { event: string; why: string }[] {
  const x = cls.find((c) => c.tx_key === key);
  if (!x) return [];
  const ok = cls.filter((c) => c.account === x.account && c.행사 && c.행사출처 === "지정" && c !== x);
  const d = (c: Cls) => (c.t - x.t) / 864e5;
  const near = ok.filter((c) => Math.abs(d(c)) <= days);
  const out: { event: string; why: string }[] = [];
  const desc = (c: Cls) => `${c.dt_str.slice(5, 16)} ${c.desc} ${won(c.amount)}원`;
  const add = (c: Cls | undefined, what: string) => { if (c && !out.some((o) => o.event === c.행사)) out.push({ event: c.행사, why: `${what}: ${desc(c)}` }); };
  const pickMin = (v: Cls[], f: (c: Cls) => number) => v.reduce<Cls | undefined>((b, c) => (b === undefined || f(c) < f(b) ? c : b), undefined);
  add(pickMin(near.filter((c) => c.desc === x.desc), (c) => Math.abs(d(c))), "같은 상대");
  add(pickMin(near.filter((c) => d(c) <= 0), (c) => -c.t), "바로 앞에 정한 거래");
  add(pickMin(near.filter((c) => d(c) > 0), (c) => c.t), "바로 뒤에 정한 거래");
  return out;
}

/** 같은 통장에서 앞뒤 days 일 안의 거래 (가까운 순 n건을 날짜 순으로) */
export function nearbyTx(cls: Cls[], key: string, days = 3, n = 6): string[] {
  const x = cls.find((c) => c.tx_key === key);
  if (!x) return [];
  const ok = cls.filter((c) => c.account === x.account && c !== x && Math.abs(c.t - x.t) / 864e5 <= days);
  const close = stableSort(ok, (a, b) => Math.abs(a.t - x.t) - Math.abs(b.t - x.t)).slice(0, n);
  return stableSort(close, (a, b) => a.t - b.t).map((c) => c.tx_key);
}
