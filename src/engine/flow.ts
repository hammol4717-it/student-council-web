// ② 거래 정리의 진행 상태 — R 13_flow.R (b_state, todo_keys). 화면과 시험이 같이 쓴다.
import type { Cls } from "./classify";
import type { Bundle } from "./bundles";
import { needsCheck } from "./remarks";

/** 묶음 상태: 자동 / 정해짐(다른 줄만 남아도) / 일부 남음 / 남음 */
export function bundleState(b: Bundle, byKey: Map<string, Cls>): "자동" | "정해짐" | "일부 남음" | "남음" {
  if (b.auto) return "자동";
  const left = b.keys.filter((k) => byKey.get(k)?.행사출처 === "미지정");
  if (!left.length || left.every((k) => k in b.odd)) return "정해짐";
  return left.length < b.keys.length ? "일부 남음" : "남음";
}

/** '한 건씩'에서 볼 거래 (R 13_flow.R todo_keys): 표시가 ※ 인 거래 = 문제 / 구분 불가 / 용도 확인 / 예산표에 없는 항목.
 *  다만 아직 정해지지 않은 묶음(자동 묶음 포함)의 '다른 줄'이 아닌 구분 불가 거래는 묶음에서 정하므로 뺀다.
 *  bundles = findBundles 결과 전체, newCodeKeys = 예산표에 없는 항목으로 임시 코드가 붙은 거래 */
export function todoFor(cls: Cls[], bundles: Bundle[], newCodeKeys: Set<string> = new Set()): string[] {
  const byKey = new Map(cls.map((c) => [c.tx_key, c]));
  const skip = new Set(bundles.filter((b) => bundleState(b, byKey) !== "정해짐").flatMap((b) => b.keys.filter((k) => !(k in b.odd))));
  return cls.filter((c) => {
    if (c.문제) return true;
    if (c.행사출처 === "미지정") return !skip.has(c.tx_key);
    return needsCheck(c) || newCodeKeys.has(c.tx_key);
  }).map((c) => c.tx_key);
}

/** 작업량: 규칙이 알아서 정하는 거래 / 묶음으로 한 번에 정하는 거래 / 한 건씩 판단할 거래 (아무것도 안 정한 새 학기 기준).
 *  clsEmpty = 정리 기록 없이 분류한 결과, bundles = 그때의 묶음 */
export interface Workload { 통장: string; 전체: number; 규칙: number; 묶음: number; 한건씩: number; 묶음수: number }
export function workload(clsEmpty: Cls[], bundles: Bundle[]): Workload[] {
  const auto = (c: Cls) => c.처리 === "제외" || c.r_자동귀속 === "Y" || (c.처리 === "상계" && c.상계그룹.startsWith("가승인"));
  const inBundle = new Map<string, string>();
  for (const b of bundles) if (!b.auto) for (const k of b.keys) inBundle.set(k, b.묶음);   // 다른 줄(◆)도 묶음 화면에서 체크해 정한다
  return [...new Set(clsEmpty.map((c) => c.account))].map((acc) => {
    const a = clsEmpty.filter((c) => c.account === acc);
    const 규칙 = a.filter(auto).length;
    const bks = a.filter((c) => !auto(c) && inBundle.has(c.tx_key));
    return { 통장: acc, 전체: a.length, 규칙, 묶음: bks.length, 한건씩: a.length - 규칙 - bks.length, 묶음수: new Set(bks.map((c) => inBundle.get(c.tx_key))).size };
  });
}
