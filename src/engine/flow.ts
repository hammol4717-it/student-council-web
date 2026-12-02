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
