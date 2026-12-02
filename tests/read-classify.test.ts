import { describe, expect, it } from "vitest";
import { golden, type GoldenTx } from "./golden";
import { loadExample } from "./load";
import { classify } from "../src/engine/classify";
import { checkBalance, findDuplicates, summariseAccounts } from "../src/engine/read";

const ex = loadExample();
const TX_COLS = ["account", "file", "file_row", "dt_str", "type", "amount", "balance", "category", "desc", "memo", "seq", "tx_key"] as const;
const pick = (o: Record<string, unknown>, cols: readonly string[]) => Object.fromEntries(cols.map((c) => [c, o[c]]));

describe("통장 읽기 (R read_bank_dir)", () => {
  it("432건이 R 과 같은 순서·같은 값", () => {
    const g = golden<GoldenTx[]>("tx");
    expect(ex.bank.tx.length).toBe(g.length);
    expect(ex.bank.tx.map((x) => pick(x as never, TX_COLS))).toEqual(g.map((x) => pick(x as never, TX_COLS)));
    expect(ex.bank.failed).toEqual([]);
  });
  it("계좌 끝자리·조회기간·통장 요약·잔액 연속·중복", () => {
    const m = golden<{ meta: Record<string, { last4: string; period: string }> }>("tx_attrs").meta;
    for (const acc of Object.keys(m)) {
      expect(ex.bank.meta[acc].last4).toBe(m[acc].last4);
      expect(ex.bank.meta[acc].period).toBe(m[acc].period);
    }
    expect(summariseAccounts(ex.bank.tx)).toEqual(golden("accounts_summary"));
    const bc = golden<Record<string, { ok: boolean; opening: number; closing: number }>>("balance_check");
    for (const acc of Object.keys(bc)) {
      const r = checkBalance(ex.bank.tx.filter((x) => x.account === acc));
      expect({ ok: r.ok, opening: r.opening, closing: r.closing }).toEqual(bc[acc]);
    }
    const d = golden<{ tx_key: string }[]>("duplicates");
    expect(findDuplicates(ex.bank.tx).map((x) => x.tx_key)).toEqual(d.map((x) => x.tx_key));
  });
});

const CLS_COLS = ["tx_key", "a_행사", "a_항목", "a_처리", "a_상계그룹", "a_확인완료", "a_비고", "a_설명", "assigned", "문제", "a_행사_원문",
  "rule_id", "r_처리", "r_항목", "r_자동귀속", "처리", "상계그룹", "항목", "비고", "설명", "행사", "행사출처"];

describe("분류 (R classify)", () => {
  it("2026 정리 기록으로 432건 모든 열이 R 과 같다", () => {
    const g = golden<Record<string, unknown>[]>("cls");
    const { cls, preauthUnpaired } = classify(ex.bank.tx, ex.asg, ex.cfg);
    expect(cls.map((c) => pick(c as never, CLS_COLS))).toEqual(g.map((c) => pick(c, CLS_COLS)));
    expect(preauthUnpaired).toEqual(golden<{ preauth_unpaired: string[] }>("cls_attrs").preauth_unpaired);
  });
  it("아무것도 안 정한 새 학기 상태도 R 과 같다", () => {
    const g = golden<Record<string, unknown>[]>("cls_empty");
    const { cls } = classify(ex.bank.tx, [], ex.cfg);
    expect(cls.map((c) => pick(c as never, CLS_COLS))).toEqual(g.map((c) => pick(c, CLS_COLS)));
  });
});
