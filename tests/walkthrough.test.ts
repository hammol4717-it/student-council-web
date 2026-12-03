// 처음부터 끝까지 시험 (R tests/testthat/test-17-walkthrough.R 의 웹판).
// 아무것도 안 정한 2026 예시를 화면과 같은 순서(1 묶음 확인 → 2 한 건씩)로, 정답(2026 실제 정리 기록)대로 정해 본다.
// 화면이 쓰는 함수(applyPatch, bundleState, todoFor)를 그대로 쓴다.
import { describe, expect, it } from "vitest";
import { loadExample } from "./load";
import { classify } from "../src/engine/classify";
import { settleAll } from "../src/engine/settle";
import { addRemarks, applyCodeNotes, needsCheck } from "../src/engine/remarks";
import { findBundles } from "../src/engine/bundles";
import { bundleState, todoFor } from "../src/engine/flow";
import { applyPatch, assignKey, isCodeNote, KEEP, type Assignment } from "../src/engine/assign";
import { compareAnswers } from "../src/engine/verify";
import { applyRefundPairs, autoRefundPairs } from "../src/engine/status";

const ex = loadExample();
const truth = new Map(ex.asg.filter((a) => !isCodeNote(a)).map((a) => [assignKey(a), a]));
const tup = (a?: Partial<Assignment>) => (a ? [a.행사, a.항목, a.처리 || "일반", a.상계그룹, a.비고].join("|") : "||일반||");
const most = (v: string[]) => { const m = new Map<string, number>(); v.forEach((x) => m.set(x, (m.get(x) ?? 0) + 1)); return [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? ""; };

describe("처음부터 끝까지 (2026 예시를 화면 순서대로)", () => {
  it("묶음 → 한 건씩으로 정리하면 정답 55칸이 맞고, 정리 기록이 실제와 같다", () => {
    // 화면처럼 공간을 열면 서로 하나씩만 맞는 환불 쌍이 먼저 자동으로 정해진다 (engine/status.ts)
    const cls0 = classify(ex.bank.tx, [], ex.cfg).cls;
    let asg: Assignment[] = applyRefundPairs([], autoRefundPairs(cls0), new Map(cls0.map((c) => [c.tx_key, c]))).asg;
    const state = () => classify(ex.bank.tx, asg, ex.cfg).cls;
    const n = { bundle: 0, fix: 0, rest: 0, auto: 0 };
    let cls = state();
    const byKey0 = new Map(cls.map((c) => [c.tx_key, c]));
    const bundles = findBundles(cls, ex.cfg).filter((b) => !b.auto);

    // 1 묶음 확인: 대부분의 정답으로 한 번에, 정답이 다른 줄은 같은 값끼리 체크해서 따로
    for (const b of bundles) {
      const tr = b.keys.map((k) => truth.get(k));
      const mainEv = most(tr.map((t) => t?.행사 ?? ""));
      const mainIt = most(tr.filter((t) => (t?.행사 ?? "") === mainEv).map((t) => t?.항목 ?? ""));
      asg = applyPatch(asg, b.keys, { 행사: mainEv, 항목: mainIt, 처리: KEEP, 비고: KEEP }, byKey0);
      n.bundle++;
      cls = state();
      const cur = new Map(cls.map((c) => [c.tx_key, [c.a_행사, c.a_항목, c.a_처리 || "일반", c.a_상계그룹, c.a_비고].join("|")]));
      const wrong = b.keys.filter((k) => tup(truth.get(k)) !== cur.get(k));
      for (const g of [...new Set(wrong.map((k) => tup(truth.get(k))))]) {
        const kk = wrong.filter((k) => tup(truth.get(k)) === g);
        const t = truth.get(kk[0])!;
        asg = applyPatch(asg, kk, { 행사: t.행사, 항목: t.항목, 처리: t.처리, 상계그룹: t.상계그룹, 비고: t.비고 }, byKey0);
        n.fix++;
      }
    }
    // 묶음을 다 정하면 열린 묶음이 없다
    cls = state();
    const byKey = new Map(cls.map((c) => [c.tx_key, c]));
    expect(findBundles(cls, ex.cfg).filter((b) => ["남음", "일부 남음"].includes(bundleState(b, byKey)))).toEqual([]);

    // 2 한 건씩: 남은 것을 차례로 정답대로 (영수증 없이). 저장하면 화면처럼 다음 거래로 넘어간다
    // (잘못 결제 후 환불은 짝 두 줄을 다 정해야 '문제'가 풀리므로 한 줄씩 넘어가며 정한다)
    const saved = new Set<string>();
    for (let guard = 0; guard < 300; guard++) {
      cls = state();
      const k = todoFor(cls, []).find((x) => !saved.has(x));
      if (!k) break;
      const t = truth.get(k);
      const c = cls.find((x) => x.tx_key === k)!;
      const p: Record<string, string> = t ? { 행사: t.행사, 항목: t.항목, 처리: t.처리, 상계그룹: t.상계그룹, 비고: t.비고 } : { 행사: "", 항목: "", 처리: "일반", 비고: "" };
      if (t?.확인완료) p.확인완료 = t.확인완료;
      else if (needsCheck(c) && t?.비고) p.확인완료 = "Y";
      asg = applyPatch(asg, [k], p, byKey0);
      saved.add(k);
      n.rest++;
    }
    expect(todoFor(state(), [])).toEqual([]);
    // 규칙이 자동으로 붙인 행사가 정답과 다르면 '모든 거래'에서 고친다
    cls = state();
    for (const c of cls) {
      const t = truth.get(c.tx_key);
      if (t?.행사 && c.행사 !== t.행사) {
        asg = applyPatch(asg, [c.tx_key], { 행사: t.행사, 항목: t.항목, 처리: t.처리, 상계그룹: t.상계그룹, 비고: t.비고 }, byKey0);
        n.auto++;
      }
    }

    const s = applyCodeNotes(addRemarks(settleAll(state(), ex.cfg), ex.cfg), ex.asg.filter(isCodeNote));
    const ans = compareAnswers(s, ex.answerKey);
    expect(ans.filter((a) => a.결과 !== "PASS")).toEqual([]);
    expect(ans.length).toBe(55);
    cls = state();
    const same = cls.filter((c) => truth.has(c.tx_key)).filter((c) => c.a_행사 === truth.get(c.tx_key)!.행사 && c.a_항목 === truth.get(c.tx_key)!.항목);
    expect(same.length).toBe([...truth.keys()].filter((k) => byKey0.has(k)).length);
    const total = n.bundle + n.fix + n.rest + n.auto;
    console.log(`결정 ${total}번 = 묶음 ${n.bundle} + 묶음 안 고치기 ${n.fix} + 한 건씩 ${n.rest} + 자동 고치기 ${n.auto} · 정리 기록 ${same.length}건 일치`);
    expect(total).toBeLessThan(90);
    expect([n.bundle, n.fix, n.rest, total]).toEqual([20, 7, 45, 72]);   // R test-17 과 같음 (환불 쌍 자동 적용 전에는 한 건씩 51, 모두 78)
    expect(n.auto).toBe(0);
  });
});
