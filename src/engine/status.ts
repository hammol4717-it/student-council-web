// 학기 중에 수시로 쓰기 — R 14_status.R 을 그대로 옮김.
// 결산안 상태: 거래 없음 / 진행 중 / 끝난 듯 / 확정 / 확정 뒤 바뀜.
// 확정은 정리 기록에 통장 칸이 "(확정)" 인 줄로 저장한다 (거래일시 = 결산단위, 항목 = 지문, 비고 = 요약, 설명 = 확정한 때).
// 환불 쌍 자동 적용: 환불 후보 중 출금 하나·입금 하나가 서로 하나씩만 맞는 쌍만 '잘못 결제 후 환불'로 정한다.
import { assignKey, LOCK_ACC, type Assignment } from "./assign";
import { amountKey, won } from "./keys";
import type { Cls } from "./classify";
import type { Tx } from "./read";
import type { Settlement, UnitResult } from "./settle";
import { offsetCandidates } from "./verify";

export const QUIET_DAYS = 14;
export type UnitState = "거래 없음" | "진행 중" | "끝난 듯" | "확정" | "확정 뒤 바뀜";
export const STATUS_LABEL: Record<UnitState, string> = {
  "거래 없음": "아직 거래 없음", "진행 중": "진행 중", "끝난 듯": "끝난 듯 · 확정 전", 확정: "확정", "확정 뒤 바뀜": "확정 뒤 바뀜",
};

export const isLock = (a: Assignment) => a.통장 === LOCK_ACC;
export function locks(asg: Assignment[]) {
  return asg.filter(isLock).map((x) => ({ 결산단위: x.거래일시, 지문: x.항목, 요약: x.비고, 확정일시: x.설명 }));
}

/** 결산안 숫자의 지문: 코드별 금액 + 거래 수 + 잔액 (R unit_fingerprint 와 같은 글자) */
export function unitFingerprint(r: UnitResult): string {
  return [...r.lines.map((l) => `${l.구분.slice(1, 2)}${l.코드}=${amountKey(l.금액)}`), `n=${r.rows.length}`, `b=${amountKey(r.totals.잔액)}`].join(";");
}
export const unitBrief = (r: UnitResult) =>
  `세입 ${won(r.totals.세입)} · 세출 ${won(r.totals.세출)} · 잔액 ${won(r.totals.잔액)} · 거래 ${r.rows.length}건`;

const blank = (): Assignment => ({ 통장: "", 거래일시: "", 거래금액: "0", 순번: "", 행사: "", 항목: "", 처리: "일반", 상계그룹: "", 확인완료: "", 비고: "", 설명: "" });
export const nowStamp = () => { const d = new Date(); const p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };

export function setLock(asg: Assignment[], r: UnitResult, when = nowStamp()): Assignment[] {
  const u = r.unit.결산단위;
  return [...asg.filter((a) => !(isLock(a) && a.거래일시 === u)),
    { ...blank(), 통장: LOCK_ACC, 거래일시: u, 항목: unitFingerprint(r), 비고: unitBrief(r), 설명: when }];
}
export const clearLock = (asg: Assignment[], unit: string) => asg.filter((a) => !(isLock(a) && a.거래일시 === unit));

export interface UnitStatus { 결산단위: string; 상태: UnitState; 거래수: number; 설명: string }
export function unitStatus(s: Settlement, tx: Tx[], asg: Assignment[], quietDays = QUIET_DAYS): UnitStatus[] {
  const lk = locks(asg);
  return Object.values(s.units).map((r) => {
    const u = r.unit.결산단위, n = r.rows.length;
    const accT = tx.filter((x) => x.account === r.unit.통장).map((x) => x.t);
    const end = accT.length ? Math.max(...accT) : null;
    const lastRow = n ? r.rows.reduce((a, b) => (b.t > a.t ? b : a)) : null;
    const idle = lastRow && end !== null ? (end - lastRow.t) / 864e5 : null;
    const l = lk.find((x) => x.결산단위 === u);
    const st: UnitState = l ? (l.지문 === unitFingerprint(r) ? "확정" : "확정 뒤 바뀜")
      : !n ? "거래 없음" : r.unit.유형 === "행사" && idle !== null && idle >= quietDays ? "끝난 듯" : "진행 중";
    const 설명 = st === "거래 없음" ? "아직 이 결산안에 들어간 거래가 없습니다 (아직 안 한 행사면 괜찮습니다)"
      : st === "진행 중" ? `마지막 거래 ${lastRow!.dt_str.slice(0, 10)}`
      : st === "끝난 듯" ? `마지막 거래 뒤 ${Math.floor(idle!)}일 동안 이 행사 거래가 없습니다. 다 정리했으면 확정하세요`
      : st === "확정" ? `${l!.확정일시} 확정 · ${l!.요약}`
      : `${l!.확정일시} 확정 때: ${l!.요약} → 지금: ${unitBrief(r)}. 이미 낸 결산안과 다릅니다`;
    return { 결산단위: u, 상태: st, 거래수: n, 설명 };
  });
}

// ---- 환불 쌍 자동 적용 ----
export const REFUND_NO = "환불 짝 아님(자동 적용 되돌림)";
export function autoRefundPairs(cls: Cls[], asg: Assignment[] = []) {
  const cand = offsetCandidates(cls);
  const cnt = (k: "출금키" | "입금키") => { const m = new Map<string, number>(); cand.forEach((c) => m.set(c[k], (m.get(c[k]) ?? 0) + 1)); return m; };
  const co = cnt("출금키"), ci = cnt("입금키");
  const no = new Set(asg.filter((a) => a.설명 === REFUND_NO).map(assignKey));
  return cand.filter((c) => co.get(c.출금키) === 1 && ci.get(c.입금키) === 1 && !no.has(c.출금키) && !no.has(c.입금키));
}

/** 고른 쌍을 정리 기록에 넣는다 (두 거래 모두 처리 = 상계, 같은 환불 짝 S1·S2 … 다음 번호). 결과와 바뀐 거래 키. */
export function applyRefundPairs(asg: Assignment[], pairs: ReturnType<typeof autoRefundPairs>, txByKey: Map<string, Pick<Tx, "account" | "dt_str" | "amount" | "seq">>) {
  const used = asg.map((a) => /^S(\d+)$/.exec(a.상계그룹)?.[1]).filter(Boolean).map(Number);
  let nxt = Math.max(0, ...used);
  const out = asg.map((a) => ({ ...a }));
  const keys: string[] = [];
  for (const p of pairs) {
    nxt += 1;
    for (const k of [p.출금키, p.입금키]) {
      let row = out.find((a) => assignKey(a) === k);
      if (!row) {
        const t = txByKey.get(k);
        if (!t) continue;
        row = { ...blank(), 통장: t.account, 거래일시: t.dt_str, 거래금액: amountKey(t.amount), 순번: String(t.seq) };
        out.push(row);
      }
      row.처리 = "상계"; row.상계그룹 = `S${nxt}`;
      keys.push(k);
    }
  }
  return { asg: out, keys };
}

export function rejectRefundPairs(asg: Assignment[], keys: string[]): Assignment[] {
  const ks = new Set(keys);
  return asg.map((a) => (ks.has(assignKey(a)) ? { ...a, 처리: "일반", 상계그룹: "", 설명: REFUND_NO } : a));
}
