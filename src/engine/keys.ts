// 금액 읽기와 거래 키 — R 02_read.R 의 parse_won · amount_key · add_tx_key 를 그대로 옮김.
// 거래 키 = 통장|거래일시|금액|순번. 같은 통장·같은 시각·같은 금액이 여러 건이면 순번이 1, 2, … 로 붙는다.
// 이 키는 DB 의 정리 기록과 R 의 assignments.csv 가 거래를 가리키는 방법이라, 한 글자도 달라지면 안 된다.

/** "72,941", "20000", "-8,470원" → 정수. 숫자가 아니면 null (R 의 NA). */
export function parseWon(x: unknown): number | null {
  if (x === null || x === undefined) return null;
  const s = String(x).replace(/[,\s원]/g, "");
  if (!/^-?[0-9]+$/.test(s)) return null;
  return Number.parseInt(s, 10);
}

/** 키에 쓰는 금액 문자열. 300000 이 "3e+05" 로 바뀌지 않게 항상 정수 표기 (R 에서 실제로 났던 버그). */
export function amountKey(x: number): string {
  return Math.round(x).toFixed(0);
}

export interface KeyedRow {
  account: string;
  dt_str: string;
  amount: number;
}

/** 읽은 순서대로 순번을 매겨 거래 키를 붙인다. */
export function addTxKeys<T extends KeyedRow>(rows: T[]): (T & { seq: number; tx_key: string })[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const g = `${r.account}|${r.dt_str}|${amountKey(r.amount)}`;
    const seq = (seen.get(g) ?? 0) + 1;
    seen.set(g, seq);
    return { ...r, seq, tx_key: `${g}|${seq}` };
  });
}

/** 원 단위 표시 (R 의 won): 92732 → "92,732" */
export function won(x: number): string {
  return Math.round(x).toLocaleString("en-US");
}
