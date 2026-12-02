import { describe, expect, it } from "vitest";
import { addTxKeys, amountKey, parseWon, won } from "../src/engine/keys";
import { golden, type GoldenTx } from "./golden";

describe("기준 파일 (R 2026 예시)", () => {
  const m = golden<{ tx: number; units: number; answers: { PASS: number; FAIL: number } }>("manifest");
  it("R 결과가 정답 대조 55칸을 통과한 상태로 뽑혔다", () => {
    expect(m.answers.PASS).toBe(55);
    expect(m.answers.FAIL).toBe(0);
    expect(m.tx).toBe(432);
    expect(m.units).toBe(9);
  });
});

describe("금액 읽기 (R parse_won)", () => {
  it("쉼표·공백·'원'을 지우고 정수로", () => {
    expect(parseWon("72,941")).toBe(72941);
    expect(parseWon(" -8,470원")).toBe(-8470);
    expect(parseWon(20000)).toBe(20000);
  });
  it("숫자가 아니면 null", () => {
    expect(parseWon("")).toBeNull();
    expect(parseWon("합계")).toBeNull();
    expect(parseWon("1.5")).toBeNull();
    expect(parseWon(null)).toBeNull();
  });
  it("키 금액은 지수 표기가 되지 않는다 (R 에서 3e+05 로 지정이 풀렸던 버그)", () => {
    expect(amountKey(300000)).toBe("300000");
    expect(amountKey(-21560)).toBe("-21560");
    expect(won(1816179)).toBe("1,816,179");
  });
});

describe("거래 키 (R add_tx_key)", () => {
  const tx = golden<GoldenTx[]>("tx");
  it("R 이 읽은 432건의 키를 그대로 다시 만든다", () => {
    const again = addTxKeys(tx.map(({ account, dt_str, amount }) => ({ account, dt_str, amount })));
    expect(again.map((r) => r.tx_key)).toEqual(tx.map((r) => r.tx_key));
    expect(again.map((r) => r.seq)).toEqual(tx.map((r) => r.seq));
  });
  it("같은 시각·같은 금액이 둘이면 순번 1, 2", () => {
    const r = addTxKeys([
      { account: "A", dt_str: "2026.03.05 10:00:00", amount: 25000 },
      { account: "A", dt_str: "2026.03.05 10:00:00", amount: 25000 },
      { account: "B", dt_str: "2026.03.05 10:00:00", amount: 25000 },
    ]);
    expect(r.map((x) => x.tx_key)).toEqual([
      "A|2026.03.05 10:00:00|25000|1",
      "A|2026.03.05 10:00:00|25000|2",
      "B|2026.03.05 10:00:00|25000|1",
    ]);
  });
});
