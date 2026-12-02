import { describe, expect, it } from "vitest";
import { golden } from "./golden";
import { loadExample } from "./load";
import { classify } from "../src/engine/classify";
import { newCodesTable, settleAll, summaryTable } from "../src/engine/settle";
import { addRemarks, applyCodeNotes } from "../src/engine/remarks";
import { accountClosure, allPairs, compareAnswers, docWarnings, offsetCandidates, rawVsSettled, seasonCheck, unassignedTable } from "../src/engine/verify";

const ex = loadExample();
const { cls } = classify(ex.bank.tx, ex.asg, ex.cfg);
const s = applyCodeNotes(addRemarks(settleAll(cls, ex.cfg), ex.cfg), ex.asg);
type G = Record<string, Record<string, unknown>>;
const gres = golden<G>("res");

describe("결산 집계 (R settle_all + add_remarks)", () => {
  it("결산단위 9개, R 과 같은 순서", () => {
    expect(Object.keys(s.units)).toEqual(Object.keys(gres));
  });
  for (const name of Object.keys(gres)) {
    it(`${name}: 합계·코드별 줄·세부 결산내역·대사·경고·짝이 R 과 같다`, () => {
      const r = s.units[name], g = gres[name];
      expect(r.totals).toEqual(g.totals);
      expect(r.recon).toEqual(g.recon);
      expect(r.lines).toEqual(g.lines);
      expect(r.detail).toEqual(g.detail);
      expect(r.warnings).toEqual(g.warnings);
      expect(r.pairs).toEqual(g.pairs);
      expect(r.zero).toEqual(g.zero);
    });
  }
});

describe("검증 (R 07_verify.R)", () => {
  it("2026 정답 대조 PASS 55 · FAIL 0, 칸마다 R 과 같은 산출값", () => {
    const a = compareAnswers(s, ex.answerKey);
    expect(a.filter((x) => x.결과 === "PASS").length).toBe(55);
    expect(a.filter((x) => x.결과 !== "PASS")).toEqual([]);
    expect(a.map((x) => x.산출값)).toEqual(golden<{ 산출값: string }[]>("answers").map((x) => x.산출값));
  });
  it("요약·새 코드·원자료 대비·짝 목록·통장 닫힘·경고", () => {
    expect(summaryTable(s)).toEqual(golden("summary"));
    expect(newCodesTable(s)).toEqual(golden("new_codes"));
    expect(rawVsSettled(cls, s)).toEqual(golden("raw_vs_settled"));
    expect(allPairs(s)).toEqual(golden("pairs"));
    expect(accountClosure(cls, s)).toEqual(golden("closure"));
    expect(docWarnings(s)).toEqual(golden("doc_warnings"));
  });
  it("구분 불가 목록·환불로 추정·새 학기 점검", () => {
    expect(unassignedTable(cls)).toEqual(golden("unassigned"));
    expect(offsetCandidates(cls)).toEqual(golden("offset_candidates"));
    expect(seasonCheck(ex.bank, ex.cfg, ex.asg, cls, s)).toEqual(golden("season_check"));
  });
});
