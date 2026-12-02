import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { golden, INPUTS } from "./golden";
import { loadExample } from "./load";
import { readTable, decodeKr } from "../src/engine/csv";
import { classify } from "../src/engine/classify";
import { assignKey } from "../src/engine/assign";
import { applyReceipts, digitVariants, matchReceipts, parseReceiptText, receiptsFromRows } from "../src/engine/receipts";

const ex = loadExample();
const csv = (f: string) => readTable(decodeKr(new Uint8Array(readFileSync(join(INPUTS, f)))));
const rc = receiptsFromRows(csv("receipts_read.csv"));
const rkey = csv("receipts_key.csv");

describe("영수증 글자 읽기 (R test-15 와 같은 예)", () => {
  it("합계 금액·날짜·시각·가게·품목 (사업자번호·전화번호를 날짜로 읽지 않음)", () => {
    const t1 = ["두배로마트부산대점", "사업자 240-87-58072  대표 OOO", "TEL 051-673-3858", "[판매] 2026-02-26 13:27:57",
      "상품명            수량  금액", "생수 2L*6          2  11,800", "삼겹살 1kg         2  43,800",
      "과세물품가액         50,546", "부가세               5,054", "합계                55,600", "신용카드            55,600"].join("\n");
    const p = parseReceiptText(t1, 2026);
    expect([p.금액, p.확실, p.날짜, p.시각, p.가게, p.품목]).toEqual([55600, true, "2026.02.26", "13:27", "두배로마트부산대점", "생수 2L*6, 삼겹살 1kg"]);
    const p2 = parseReceiptText("홈플러스(주)\n[판매] 202644 022 252! 22:35\n결제금액     672,090", 2026);
    expect([p2.날짜, p2.시각, p2.금액]).toEqual(["2026.02.25", "22:35", 672090]);
    const p3 = parseReceiptText("택시 영수증\n차량번호 부산12바3456\n승차 2026-03-20 14:04\n하차 2026-03-20 14:18\n요금      19,500", 2026);
    expect([p3.가게, p3.시각, p3.금액, p3.품목]).toEqual(["택시", "14:18", 19500, ""]);
    const p4 = parseReceiptText("이마트24\n상품명  금액\n생수 3 4,500\n컵라면 2 2,600\n콜라 1 3,200\n기타 상품 1 1,500\n총 결제금액   41,800", 2026);
    expect(p4.금액).toBe(41800);
    expect(p4.다른금액).toContain(11800);
    expect(parseReceiptText("", 2026).금액).toBeNull();
    expect(digitVariants(41800)).toEqual(expect.arrayContaining([11800, 47800, 41300]));
  });
});

describe("영수증 ↔ 거래 맞추기 (R match_receipts)", () => {
  const COLS = ["사진", "행사", "금액", "날짜", "시각", "거래키", "결과", "후보", "거래"] as const;
  const pick = (r: object) => Object.fromEntries(COLS.map((c) => [c, (r as Record<string, unknown>)[c]]));
  it("가상 영수증 30장: R 과 같은 결과 (29장 맞음, 틀림 0, 현금 영수증은 '맞는 거래 없음')", () => {
    const keys = new Set(rkey.map((r) => r.거래키));
    const { cls } = classify(ex.bank.tx, ex.asg.filter((a) => !keys.has(assignKey(a))), ex.cfg);
    const m = matchReceipts(rc, cls, ex.cfg);
    expect(m.map(pick)).toEqual(golden<Record<string, unknown>[]>("receipts_match").map(pick));
    const truth = new Map(rkey.map((r) => [`${r.행사} ${r.파일}`, r.거래키]));
    expect(m.filter((r) => r.결과.startsWith("맞음") && r.거래키 === truth.get(`${r.행사} ${r.사진}`)).length).toBe(29);
    expect(m.filter((r) => r.거래키 && r.거래키 !== truth.get(`${r.행사} ${r.사진}`)).length).toBe(0);
  });
  it("아무것도 안 정한 새 학기에서도 R 과 같다 (사진 찍은 시각으로 고르는 경우 포함)", () => {
    const { cls } = classify(ex.bank.tx, [], ex.cfg);
    expect(matchReceipts(rc, cls, ex.cfg).map(pick)).toEqual(golden<Record<string, unknown>[]>("receipts_match_empty").map(pick));
  });
  it("맞은 영수증으로 정하면 그 거래의 행사가 정해지고 빈 비고에 품목이 들어간다", () => {
    const { cls } = classify(ex.bank.tx, [], ex.cfg);
    const m = matchReceipts(rc, cls, ex.cfg);
    const { asg, n } = applyReceipts([], m, cls, ex.cfg);
    expect(n).toBe(29);
    const after = classify(ex.bank.tx, asg, ex.cfg).cls;
    const ok = m.filter((r) => r.결과.startsWith("맞음"));
    for (const r of ok) expect(after.find((c) => c.tx_key === r.거래키)!.행사).toBe(r.행사);
  });
});
