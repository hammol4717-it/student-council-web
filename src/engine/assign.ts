// 정리 기록(지정) — R 04_assign.R. 한 줄 = 거래 하나에 대한 사람의 판단. 키 = 통장|거래일시|금액|순번.
// 통장 칸이 "(코드별 비고)" 인 줄은 거래가 아니라 결산 요약표의 코드별 비고를 고친 것이다 (08_remarks.R).
import { readTable } from "./csv";
import { normalizeAction } from "./config";
import { amountKey, parseWon } from "./keys";

export interface Assignment {
  통장: string;
  거래일시: string;
  거래금액: string;
  순번: string;
  행사: string;
  항목: string;
  처리: string;
  상계그룹: string;
  확인완료: string;
  비고: string;
  설명: string;
}
export const ASSIGN_COLS = ["통장", "거래일시", "거래금액", "순번", "행사", "항목", "처리", "상계그룹", "확인완료", "비고", "설명"] as const;
export const CODE_NOTE_ACC = "(코드별 비고)";
/** 결산안 확정 줄 (engine/status.ts) */
export const LOCK_ACC = "(확정)";

const isYes = (v: string) => ["Y", "YES", "TRUE", "O", "확인", "완료"].includes((v ?? "").trim().toUpperCase());

export function assignKey(a: Pick<Assignment, "통장" | "거래일시" | "거래금액" | "순번">): string {
  const w = parseWon(a.거래금액);
  return `${a.통장}|${a.거래일시}|${w === null ? "NA" : amountKey(w)}|${a.순번}`;
}

/** CSV 글자 → 정리 기록 (예전 열 이름 '짝번호'·화면 글자 '환불 짝' 도 받는다) */
export function loadAssignments(text: string): Assignment[] {
  return readTable(text).map((r) => {
    if (r.상계그룹 === undefined) r.상계그룹 = r["환불 짝"] ?? r.짝번호 ?? "";
    const a = Object.fromEntries(ASSIGN_COLS.map((c) => [c, (r[c] ?? "").trim()])) as unknown as Assignment;
    a.처리 = normalizeAction(a.처리) || "일반";
    a.확인완료 = isYes(a.확인완료) ? "Y" : "";
    return a;
  });
}

export const isCodeNote = (a: Assignment) => a.통장 === CODE_NOTE_ACC;
/** 거래가 아닌 줄 (코드별 비고·결산안 확정). 거래 매칭·검사·건수에서 뺀다. */
export const isMetaRow = (a: Assignment) => a.통장 === CODE_NOTE_ACC || a.통장 === LOCK_ACC;

/** 화면에서 '그대로'를 뜻하는 값. 이 값이거나 빠진 칸은 바꾸지 않는다. */
export const KEEP = "(그대로)";
export type Patch = Partial<Record<"행사" | "항목" | "처리" | "상계그룹" | "비고" | "확인완료", string>>;
interface TxLike { account: string; dt_str: string; amount: number; seq: number }

/** 여러 거래를 한 번에 정한다 (R bulk_assign). 정리 기록이 없던 거래는 새 줄을 만든다. */
export function applyPatch(asg: Assignment[], keys: string[], patch: Patch, txByKey: Map<string, TxLike>): Assignment[] {
  const map = new Map(asg.map((a) => [isCodeNote(a) ? `${CODE_NOTE_ACC}|${a.거래일시}|${a.순번}` : assignKey(a), a]));
  for (const k of keys) {
    const t = txByKey.get(k);
    if (!t) continue;
    const row: Assignment = { ...(map.get(k) ?? { 통장: t.account, 거래일시: t.dt_str, 거래금액: String(t.amount), 순번: String(t.seq),
      행사: "", 항목: "", 처리: "일반", 상계그룹: "", 확인완료: "", 비고: "", 설명: "" }) };
    for (const [col, v] of Object.entries(patch)) {
      if (v === undefined || v === KEEP) continue;
      (row as unknown as Record<string, string>)[col] = col === "처리" ? normalizeAction(v) || "일반" : v;
    }
    map.set(k, row);
  }
  return [...map.values()];
}

/** R save_assignments 와 같은 CSV (UTF-8 BOM, 처리 = 쉬운 말, 열 이름 '환불 짝'). R 버전에서 그대로 읽힌다. */
export function assignmentsCsv(as: Assignment[]): string {
  const label: Record<string, string> = { 일반: "보통", 상계: "잘못 결제 후 환불", 제외: "결산에서 빼기" };
  const head = ASSIGN_COLS.map((c) => (c === "상계그룹" ? "환불 짝" : c));
  const q = (v: string) => `"${(v ?? "").replace(/"/g, '""')}"`;
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const rows = [...as].sort((a, b) => cmp(a.통장, b.통장) || cmp(a.거래일시, b.거래일시) || cmp(a.순번, b.순번))
    .map((a) => ASSIGN_COLS.map((c) => q(c === "처리" ? label[a.처리] ?? a.처리 : a[c])).join(","));
  return "﻿" + [head.map(q).join(","), ...rows].join("\r\n") + "\r\n";
}
export function codeNotes(as: Assignment[]) {
  return as.filter(isCodeNote).map((x) => ({ 결산단위: x.거래일시, 코드: x.순번, 비고: x.비고 }));
}
