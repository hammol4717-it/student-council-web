// 학기 중에 수시로 쓰기 — R test-19-midsem.R 과 같은 시험: 겹치는 통장 파일 합치기, 결산안 상태·확정, 환불 쌍 자동 적용, 예산안 읽기
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { INPUTS } from "./golden";
import { loadExample } from "./load";
import { decodeKr, readRaw } from "../src/engine/csv";
import { readBankFiles } from "../src/engine/read";
import { assignKey } from "../src/engine/assign";
import { classify } from "../src/engine/classify";
import { settleAll, summaryTable } from "../src/engine/settle";
import { offsetCandidates } from "../src/engine/verify";
import { applyRefundPairs, autoRefundPairs, clearLock, rejectRefundPairs, setLock, unitStatus } from "../src/engine/status";
import { budgetToConfig, readBudget } from "../src/engine/budget";

const ex = loadExample();
const bdir = join(INPUTS, "bank");
const bankText = readdirSync(bdir).map((f) => ({ name: f, text: decodeKr(new Uint8Array(readFileSync(join(bdir, f)))) }));
/** 머리 11줄은 두고, 거래일시가 keep 을 만족하는 줄만 남긴 파일 */
const cut = (text: string, keep: (d: string) => boolean) => {
  const L = text.split(/\r?\n/);
  return [...L.slice(0, 11), ...L.slice(11).filter((l) => l && keep(l.replace(/^"/, "").slice(0, 10)))].join("\n");
};

describe("겹치는 통장 파일 합치기", () => {
  it("3월 10일까지 + 3월 1일부터 두 파일 = 한 번에 내보낸 파일과 같은 거래·같은 키", () => {
    const ev = bankText.find((f) => f.name.startsWith("event_fee"))!;
    const parts = [{ name: "a.csv", text: cut(ev.text, (d) => d <= "2026.03.10") }, { name: "b.csv", text: cut(ev.text, (d) => d >= "2026.03.01") }];
    const m = readBankFiles(parts.map((p) => ({ name: p.name, raw: readRaw(p.text) })), ex.cfg);
    const full = ex.bank.tx.filter((x) => x.account === "비학생회비");
    expect(m.tx.map((x) => x.tx_key)).toEqual(full.map((x) => x.tx_key));
    expect(m.tx.map((x) => x.balance)).toEqual(full.map((x) => x.balance));
    expect(m.meta.비학생회비.overlap).toBeGreaterThan(0);
    expect(m.failed).toEqual([]);
  });
});

describe("결산안 상태·확정", () => {
  it("3월 5일 내역: 거래 없는 행사는 '거래 없음'(잔액 검사에서 빠짐), OT 는 '끝난 듯', 개강총회는 '진행 중'", () => {
    const files = bankText.map((f) => ({ name: f.name, raw: readRaw(cut(f.text, (d) => d <= "2026.03.05")) }));
    const bank = readBankFiles(files, ex.cfg);
    const keys = new Set(bank.tx.map((x) => x.tx_key));
    const asg = ex.asg.filter((a) => keys.has(assignKey(a)));
    const s = settleAll(classify(bank.tx, asg, ex.cfg).cls, ex.cfg);
    const sum = summaryTable(s);
    expect(sum.find((x) => x.결산단위 === "단합대회")!.잔액대사).toBe("거래 없음");
    expect(Object.values(s.units).every((u) => u.recon.ok)).toBe(true);
    const st = unitStatus(s, bank.tx, asg);
    expect(st.find((x) => x.결산단위 === "단합대회")!.상태).toBe("거래 없음");
    expect(st.find((x) => x.결산단위 === "OT")!.상태).toBe("끝난 듯");
    expect(st.find((x) => x.결산단위 === "개강총회")!.상태).toBe("진행 중");
  });
  it("확정 → 숫자가 바뀌면 '확정 뒤 바뀜', 풀면 원래대로. 확정 줄은 거래 지정이 아니다", () => {
    const s = settleAll(classify(ex.bank.tx, ex.asg, ex.cfg).cls, ex.cfg);
    const a = setLock(ex.asg, s.units.OT, "2027-03-01 10:00");
    // R unit_fingerprint 와 같은 글자 (웹에서 확정한 정리 기록을 R 에 올려도 '확정'으로 보인다)
    expect(a.find((x) => x.통장 === "(확정)")!.항목).toBe("입111=1410000;입211=600;출311=578700;출312=450000;출313=20000;출314=331200;출315=20000;n=109;b=10700");
    const s2 = settleAll(classify(ex.bank.tx, a, ex.cfg).cls, ex.cfg);
    expect(unitStatus(s2, ex.bank.tx, a).find((x) => x.결산단위 === "OT")!.상태).toBe("확정");
    const k = a.findIndex((x) => x.행사 === "OT" && Number(x.거래금액) < 0);
    const b = a.map((x, i) => (i === k ? { ...x, 행사: "과잠" } : x));
    const s3 = settleAll(classify(ex.bank.tx, b, ex.cfg).cls, ex.cfg);
    const st3 = unitStatus(s3, ex.bank.tx, b).find((x) => x.결산단위 === "OT")!;
    expect(st3.상태).toBe("확정 뒤 바뀜");
    expect(st3.설명).toMatch(/이미 낸 결산안과 다릅니다/);
    const c = clearLock(b, "OT");
    expect(unitStatus(s3, ex.bank.tx, c).find((x) => x.결산단위 === "OT")!.상태).not.toMatch(/확정/);
  });
});

describe("환불 쌍 자동 적용", () => {
  it("후보는 많지만 서로 하나씩만 맞는 3쌍 = 2026 실제 잘못 결제 3쌍, 되돌리면 다시 고르지 않음", () => {
    const cls0 = classify(ex.bank.tx, [], ex.cfg).cls;
    expect(offsetCandidates(cls0).length).toBeGreaterThan(3);
    const p = autoRefundPairs(cls0);
    expect(p.length).toBe(3);
    const truth = ex.asg.filter((a) => a.처리 === "상계").map(assignKey).sort();
    expect([...p.flatMap((x) => [x.출금키, x.입금키])].sort()).toEqual(truth);
    const byKey = new Map(cls0.map((c) => [c.tx_key, c]));
    const r = applyRefundPairs([], p, byKey);
    expect([...new Set(r.asg.map((a) => a.상계그룹))].sort()).toEqual(["S1", "S2", "S3"]);
    expect(classify(ex.bank.tx, r.asg, ex.cfg).cls.filter((c) => c.문제).length).toBe(0);
    const b = rejectRefundPairs(r.asg, r.keys.slice(0, 2));
    expect(autoRefundPairs(classify(ex.bank.tx, b, ex.cfg).cls, b).length).toBe(0);
    expect(autoRefundPairs(classify(ex.bank.tx, ex.asg, ex.cfg).cls, ex.asg).length).toBe(0);
  });
});

async function fakeBudgetHwpx() {
  const tbl = (cells: string[]) => `<hp:tbl>${cells.map((c) => `<hp:tc><hp:p><hp:run><hp:t>${c}</hp:t></hp:run></hp:p></hp:tc>`).join("")}</hp:tbl>`;
  const par = (t: string) => `<hp:p><hp:run><hp:t>${t}</hp:t></hp:run></hp:p>`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?><hs:sec xmlns:hs="s" xmlns:hp="p">${par("[별지 제1호] 세입·세출 예산안")}${par("2027년 상반기 세입·세출 예산안")}${par("가. 세입내역 요약")}`
    + tbl(["구분", "내역", "세부내역", "금액(원)", "비고", "100", "학생회비", "110", "상반기 학생회비", "111", "상반기 학생회비", "320,000", "-",
      "200", "이월금", "210", "26년 하반기 이월금", "211", "26년 하반기 이월금", "50,000", "-", "합  계", "370,000"])
    + par("나. 세출내역 요약")
    + tbl(["사업분야", "세부 사업분야", "비목", "예산액(원)", "전년 결산대비", "비고", "400", "정기사업비", "410", "간식행사", "411", "기타비", "90,000", "100%", "중간고사 간식행사",
      "412", "기타비", "90,000", "100%", "기말고사 간식행사", "500", "비정기사업비", "510", "체육대회", "511", "기타비", "140,000", "-", "-",
      "600", "예비비", "610", "예비비", "611", "기타비", "50,000", "0%", "-", "합계", "370,000"]) + "</hs:sec>";
  const z = new JSZip(); z.file("Contents/section0.xml", xml);
  return z.generateAsync({ type: "uint8array" });
}

describe("예산안 읽기 → 학기 설정 (R read_budget·budget_to_cfg 와 같은 결과)", () => {
  it("가짜 예산안 hwpx: 코드·예산액·병합된 대분류, 새 행사 체육대회", async () => {
    const b = await readBudget("예산안.hwpx", await fakeBudgetHwpx());
    expect([b.연도, b.반기]).toEqual([2027, "상반기"]);
    expect(b.세입.map((x) => [x.코드, x.예산액])).toEqual([["111", "320000"], ["211", "50000"]]);
    expect(b.세출.map((x) => x.코드)).toEqual(["411", "412", "511", "611"]);
    expect(b.세출.map((x) => x.대분류명)).toEqual(["정기사업비", "정기사업비", "비정기사업비", "예비비"]);
    const x = budgetToConfig(b, ex.cfg);
    expect(x.cfg.units.some((u) => u.결산단위 === "체육대회")).toBe(true);
    expect(x.cfg.codes.find((c) => c.코드체계 === "학생회비" && c.코드 === "411")!.예산액).toBe("90000");
    expect(x.cfg.codes.some((c) => c.코드체계 === "학생회비" && c.항목 === "학생회비 잔금")).toBe(true);
    expect(x.cfg.units.find((u) => u.코드체계 === "학생회비" && u.유형 === "반기")!.문서제목).toBe("2027년 상반기 세입·세출 결산안");
  });
  const real = "C:/projects/student-council-finance/docs/reference";
  const hwp = existsSync(real) ? readdirSync(real).find((f) => /예산안\.hwp$/.test(f)) : undefined;
  it.skipIf(!hwp)("실제 2026 예산안 .hwp (이 PC 에만 있음): R 과 같은 코드·예산액·바뀌는 곳 3곳", async () => {
    const b = await readBudget(hwp!, new Uint8Array(readFileSync(join(real, hwp!))));
    expect(b.연도).toBe(2026);
    expect(b.세입.map((x) => [x.코드, x.예산액])).toEqual([["111", "300000"], ["211", "72941"], ["311", ""]]);
    expect(b.세출.map((x) => [x.코드, x.세부내역, x.예산액])).toEqual([["411", "중간고사 간식행사", "80000"], ["412", "기말고사 간식행사", "80000"], ["511", "스승의 날 선물", "140000"], ["611", "예비비", "72941"]]);
    expect(budgetToConfig(b, ex.cfg).changes.map((c) => c.무엇)).toEqual(["세부내역", "항목 이름", "세부내역"]);
  });
});
