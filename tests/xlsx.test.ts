import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { INPUTS } from "./golden";
import { decodeKr, readRaw } from "../src/engine/csv";
import { readXlsxRaw } from "../src/engine/xlsx";
import { parseBank } from "../src/engine/read";
import { loadExample } from "./load";

// 카카오뱅크 내보내기와 같은 모양(태그 접두어 x:, 공유 문자열)의 xlsx 를 예시 CSV 로 만든다
async function kakaoLikeXlsx(grid: string[][]): Promise<Uint8Array> {
  const strings: string[] = [];
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const col = (j: number) => String.fromCharCode(66 + j); // R 이 말한 대로 xlsx 는 A 열이 비어 있다 → B 열부터
  const rows = grid.map((r, i) => `<x:row r="${i + 1}"><x:c r="A${i + 1}" s="3"/>${r.map((v, j) => {
    if (v === "") return `<x:c r="${col(j)}${i + 1}" s="1"/>`;
    if (/^-?\d+$/.test(v)) return `<x:c r="${col(j)}${i + 1}"><x:v>${v}</x:v></x:c>`;
    let k = strings.indexOf(v); if (k < 0) { strings.push(v); k = strings.length - 1; }
    return `<x:c r="${col(j)}${i + 1}" t="s"><x:v>${k}</x:v></x:c>`;
  }).join("")}</x:row>`).join("");
  const z = new JSZip();
  const ns = 'xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  z.file("xl/workbook.xml", `<?xml version="1.0"?><x:workbook ${ns}><x:sheets><x:sheet name="거래내역" sheetId="1" r:id="rId1"/></x:sheets></x:workbook>`);
  z.file("xl/_rels/workbook.xml.rels", `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>`);
  z.file("xl/worksheets/sheet1.xml", `<?xml version="1.0"?><x:worksheet ${ns}><x:sheetData>${rows}</x:sheetData></x:worksheet>`);
  z.file("xl/sharedStrings.xml", `<?xml version="1.0"?><x:sst ${ns}>${strings.map((s) => `<x:si><x:t xml:space="preserve">${esc(s)}</x:t></x:si>`).join("")}</x:sst>`);
  return z.generateAsync({ type: "uint8array" });
}

describe("엑셀 그대로 올리기", () => {
  const ex = loadExample();
  for (const f of ["event_fee_2026_0212_0330.csv", "student_fee_2026H1.csv"]) {
    it(`${f} 를 카카오뱅크 xlsx 모양으로 바꿔 올려도 CSV 와 같은 거래가 나온다`, async () => {
      const grid = readRaw(decodeKr(new Uint8Array(readFileSync(join(INPUTS, "bank", f)))));
      // 카카오뱅크 xlsx 는 금액이 "72,941" 글자이거나 숫자 — 쉼표 없는 숫자로 바꿔 숫자 칸도 시험
      const g2 = grid.map((r) => r.map((v) => (/^-?[\d,]+$/.test(v) && v.includes(",") ? v.replace(/,/g, "") : v)));
      const raw = await readXlsxRaw(await kakaoLikeXlsx(g2));
      const a = parseBank(raw, ex.cfg, f).tx, b = parseBank(grid, ex.cfg, f).tx;
      expect(a.map((x) => [x.tx_key, x.balance, x.category, x.desc, x.memo])).toEqual(b.map((x) => [x.tx_key, x.balance, x.category, x.desc, x.memo]));
    });
  }
  it("암호가 걸린 파일(zip 이 아님)은 알기 쉬운 오류", async () => {
    await expect(readXlsxRaw(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).rejects.toThrow(/암호/);
  });
});
