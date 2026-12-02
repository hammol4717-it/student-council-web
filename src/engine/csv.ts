// CSV 읽기 — R 00_setup.R 의 read_csv_kr 과 같게: UTF-8(BOM) → CP949 순서, 모든 칸 문자열,
// 빈칸과 "NA" 는 "" (R 의 na.strings = c("", "NA") 를 읽은 뒤 "" 로 바꾸는 것과 같음), 앞뒤 공백 제거는 호출하는 쪽에서.

/** 바이트 → 글자. UTF-8 로 읽다가 깨지면 CP949(EUC-KR). */
export function decodeKr(bytes: Uint8Array): string {
  let s: string;
  try {
    s = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    s = new TextDecoder("euc-kr").decode(bytes);
  }
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
}

/** RFC 4180 CSV → 행 배열 (따옴표 안의 쉼표·줄바꿈·"" 처리). 끝의 빈 줄은 버린다. */
export function parseCsv(text: string): string[][] {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  while (rows.length && rows[rows.length - 1].every((x) => x === "")) rows.pop();
  return rows;
}

const na = (v: string | undefined) => (v === undefined || v === "NA" ? "" : v);

/** 머리글이 있는 CSV → 객체 배열 (값은 문자열, 앞뒤 공백 제거). */
export function readTable(text: string): Record<string, string>[] {
  const rows = parseCsv(text);
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => {
    const o: Record<string, string> = {};
    head.forEach((h, j) => (o[h] = na(r[j]).trim()));
    return o;
  });
}

/** 머리글 없는 CSV → 문자 표 (빈칸 "", 앞뒤 공백 제거). 통장 파일처럼 표 위에 안내문이 있는 파일용. */
export function readRaw(text: string): string[][] {
  const rows = parseCsv(text);
  const w = Math.max(0, ...rows.map((r) => r.length));
  return rows.map((r) => Array.from({ length: w }, (_, j) => na(r[j]).trim()));
}

/** 문자 표 → CSV 글자 (엑셀에서 읽은 표를 CSV 와 같은 길로 저장·처리하려고) */
export function gridToCsv(grid: string[][]): string {
  const q = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return grid.map((r) => r.map(q).join(",")).join("\n");
}
