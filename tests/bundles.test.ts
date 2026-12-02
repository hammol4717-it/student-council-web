import { describe, expect, it } from "vitest";
import { golden } from "./golden";
import { loadExample } from "./load";
import { classify } from "../src/engine/classify";
import { assignKey } from "../src/engine/assign";
import { findBundles, nearbyTx, suggestEvents, type Bundle } from "../src/engine/bundles";

const ex = loadExample();
// jsonlite 는 길이 1 벡터를 낱개로, 이름 붙은 벡터를 이름 없는 배열로 쓴다
const arr = <T>(v: T | T[]): T[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
type GB = { table: Record<string, unknown>[]; keys: Record<string, string | string[]>; odd: Record<string, string | string[]> };
const COLS = ["묶음", "통장", "종류", "내용", "추정", "건수", "금액합계", "기간", "다른줄", "지금지정"] as const;

function same(b: Bundle[], g: GB) {
  expect(b.map((x) => Object.fromEntries(COLS.map((c) => [c, x[c]])))).toEqual(g.table);
  for (const x of b) {
    expect(x.keys).toEqual(arr(g.keys[x.묶음]));
    expect(Object.values(x.odd)).toEqual(arr(g.odd[x.묶음]));
  }
}

describe("묶음 제안 (R find_bundles)", () => {
  it("새 학기(아무것도 안 정함): 묶음 표·거래·다른 줄이 R 과 같다", () => {
    same(findBundles(classify(ex.bank.tx, [], ex.cfg).cls, ex.cfg), golden<GB>("bundles_empty"));
  });
  it("2026 정리 기록 상태도 같다 (지금지정 칸 포함)", () => {
    same(findBundles(classify(ex.bank.tx, ex.asg, ex.cfg).cls, ex.cfg), golden<GB>("bundles"));
  });
});

describe("추천 행사·앞뒤 거래 (R suggest_events, nearby_tx)", () => {
  it("묶음만 정한 뒤 남은 거래마다 R 과 같다", () => {
    const b0 = findBundles(classify(ex.bank.tx, [], ex.cfg).cls, ex.cfg);
    const keys = new Set(b0.filter((b) => !b.auto).flatMap((b) => b.keys));
    const { cls } = classify(ex.bank.tx, ex.asg.filter((a) => keys.has(assignKey(a))), ex.cfg);
    const g = golden<Record<string, { suggest: { event: string; why: string }[]; nearby: string | string[] }>>("suggestions_after_bundles");
    const left = cls.filter((c) => c.행사출처 !== "지정" && !c.행사출처.startsWith("자동") && c.처리 !== "제외").map((c) => c.tx_key);
    expect(left).toEqual(Object.keys(g));
    for (const k of left) {
      expect(suggestEvents(cls, k)).toEqual(arr(g[k].suggest));
      expect(nearbyTx(cls, k)).toEqual(arr(g[k].nearby));
    }
  });
});

describe("② 진행 줄 (R progress_todo)", () => {
  it("새 학기 2026 예시: 할 일 = 묶음 20개 → 한 건씩 58건 (R 화면과 같음)", async () => {
    const { bundleState, todoFor } = await import("../src/engine/flow");
    const { cls } = classify(ex.bank.tx, [], ex.cfg);
    const b = findBundles(cls, ex.cfg);
    const byKey = new Map(cls.map((c) => [c.tx_key, c]));
    expect(b.filter((x) => ["남음", "일부 남음"].includes(bundleState(x, byKey))).length).toBe(20);
    expect(todoFor(cls, b).length).toBe(58);
  });
});
