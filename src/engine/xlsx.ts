// 엑셀(xlsx) → 문자 표. 카카오뱅크 내보내기는 태그에 'x:' 접두어가 붙은 형식이라 둘 다 읽는다.
// R 은 readxl 로 모든 칸을 글자로 읽는다(col_types = "text"). 여기서도 숫자 칸은 적힌 그대로의 글자로 둔다.
import JSZip from "jszip";
import { BankError } from "./read";

const ent = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, "&");
const T = "(?:[A-Za-z]\\w*:)?";                                // 태그 접두어 (x: 등)
const texts = (xml: string) => [...xml.matchAll(new RegExp(`<${T}t(?:\\s[^>]*)?>([\\s\\S]*?)</${T}t>`, "g"))].map((m) => ent(m[1])).join("");
const colIndex = (ref: string) => [...ref.replace(/\d+$/, "")].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

export async function readXlsxRaw(bytes: Uint8Array): Promise<string[][]> {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b)
    throw new BankError("엑셀 파일을 열 수 없습니다. 암호가 걸려 있으면 엑셀에서 암호를 해제해 저장하거나 'CSV UTF-8'로 저장해 올려 주세요.");
  const z = await JSZip.loadAsync(bytes);
  // 첫 시트 경로 (workbook.xml → rels). 못 찾으면 sheet1
  let sheet = "xl/worksheets/sheet1.xml";
  const wb = await z.file("xl/workbook.xml")?.async("string");
  const rels = await z.file("xl/_rels/workbook.xml.rels")?.async("string");
  const rid = wb && new RegExp(`<${T}sheet\\b[^>]*\\br:id="([^"]+)"`).exec(wb)?.[1];
  const target = rid && rels && new RegExp(`<${T}Relationship\\b[^>]*Id="${rid}"[^>]*Target="([^"]+)"`).exec(rels)?.[1];
  if (target) sheet = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
  const sx = await z.file(sheet)?.async("string");
  if (!sx) throw new BankError("엑셀 파일에서 시트를 찾지 못했습니다.");
  const sst = await z.file("xl/sharedStrings.xml")?.async("string");
  const shared = sst ? [...sst.matchAll(new RegExp(`<${T}si>([\\s\\S]*?)</${T}si>`, "g"))].map((m) => texts(m[1])) : [];

  const rows: string[][] = [];
  for (const rm of sx.matchAll(new RegExp(`<${T}row\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${T}row>)`, "g"))) {
    const r = Number(/\br="(\d+)"/.exec(rm[1])?.[1] ?? rows.length + 1) - 1;
    const row: string[] = [];
    for (const cm of (rm[2] ?? "").matchAll(new RegExp(`<${T}c\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${T}c>)`, "g"))) {
      const ref = /\br="([A-Z]+\d+)"/.exec(cm[1])?.[1];
      const t = /\bt="(\w+)"/.exec(cm[1])?.[1] ?? "n";
      const inner = cm[2] ?? "";
      const v = new RegExp(`<${T}v>([\\s\\S]*?)</${T}v>`).exec(inner)?.[1];
      let val = "";
      if (t === "s") val = v !== undefined ? shared[Number(v)] ?? "" : "";
      else if (t === "inlineStr") val = texts(inner);
      else if (t === "b") val = v === "1" ? "TRUE" : v === "0" ? "FALSE" : "";
      else val = v !== undefined ? ent(v) : "";
      const c = ref ? colIndex(ref) : row.length;
      row[c] = val.trim();
    }
    rows[r] = row;
  }
  const w = Math.max(0, ...rows.filter(Boolean).map((x) => x.length));
  return Array.from({ length: rows.length }, (_, i) => Array.from({ length: w }, (_, j) => rows[i]?.[j] ?? ""));
}
