// 한글(hwpx) 결산안 — R 09_hwpx.R 을 그대로 옮김. 학교 결산안 양식(별지 제2호)의 글꼴·표 모양(hwpx-template/)을 쓰고
// 본문(section0.xml)을 새로 만든다. R 이 만든 본문과 한 글자도 다르지 않아야 한다 (tests/hwpx.test.ts).
import JSZip from "jszip";
import { cfgValue, type Config, type Row } from "./config";
import type { BankMeta } from "./read";
import { pairNote, pctLabel, won, type Detail, type Line, type PairRow, type UnitResult } from "./settle";
import { detailNoteRefs } from "./remarks";
import headerXml from "./hwpx-template/Contents/header.xml?raw";
import secprRun from "./hwpx-template/secpr_run.xml?raw";
import sectionOpen from "./hwpx-template/section_open.xml?raw";
import versionXml from "./hwpx-template/version.xml?raw";
import settingsXml from "./hwpx-template/settings.xml?raw";
import mimetype from "./hwpx-template/mimetype?raw";
import containerXml from "./hwpx-template/META-INF/container.xml?raw";
import containerRdf from "./hwpx-template/META-INF/container.rdf?raw";
import manifestXml from "./hwpx-template/META-INF/manifest.xml?raw";

const KO_LETTERS = ["가", "나", "다", "라", "마", "바", "사", "아", "자", "차"];
const WEEKDAY_KO = ["일", "월", "화", "수", "목", "금", "토"];
/** R 의 readLines(…) 를 collapse 로 붙인 것과 같게 (줄바꿈 없이 / "\n" 으로) */
const lines = (s: string) => { const v = s.split(/\r?\n/); if (v.length && v[v.length - 1] === "") v.pop(); return v; };

export function dateKo(dt: string): string {
  const [y, m, d] = dt.slice(0, 10).split(".").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${dt.slice(0, 10)}.(${WEEKDAY_KO[wd]})`;
}
const yymmdd = (s: string) => (s ?? "").slice(2, 10);

export function usagePeriod(r: UnitResult, meta?: BankMeta | null): string {
  if (r.unit.유형 === "반기" && meta?.period) {
    const [a, b] = meta.period.split("-");
    return `${dateKo(a)} ~ ${dateKo(b)}`;
  }
  let x = r.rows.filter((c) => c.행사출처 === "지정" && c.amount < 0 && c.처리 === "일반");
  if (!x.length) x = r.rows;
  if (!x.length) return "-";
  const ds = x.map((c) => c.dt_str).sort();
  const a = ds[0], b = ds[ds.length - 1];
  return a.slice(0, 10) === b.slice(0, 10) ? dateKo(a) : `${dateKo(a)} ~ ${dateKo(b)}`;
}
export const titleCore = (t: string) => t.replace(/( 세입·세출)? 결산안$/, "");

// 양식의 서식 번호 (hwpx-template/Contents/header.xml)
const HX = {
  p_body: 0, p_top: 23, p_c: 24, p_r: 26, p_org: 30, p_dc: 33, p_dn: 35, p_th: 36, p_head: 38, p_dj: 39, p_gap: 1,
  c_top: 8, c_org: 14, c_title: 13, c_sign_b: 16, c_sign: 17, c_h1: 29, c_h2: 31, c_tb: 23, c_tc: 10, c_small: 17, c_red: 28,
  c_blank: 20, c_tiny: 22, c_gap: 25, c_bar: 15,
  b_t4: 4, b_t8: 8, b_h14: 14, b_h15: 15, b_h16: 16, b_h17: 17, b_d18: 18, b_out7: 7, b_box: 10, b_box_top: 11, b_box_bar: 12, b_box_sign: 13,
};
const HX_P_ID = "2147483648";
const HX_KEEP_ROWS = 15;
const HX_KEEP_HEIGHT = Math.floor((84186 - 2 * 3600 - 2 * 4535) / 3);

export function hxEsc(s: string | null | undefined): string {
  return (s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\t/g, " ")
    // eslint-disable-next-line no-control-regex
    .replace(/[\x01-\x08\x0B\x0C\x0E-\x1F]/g, "");
}
const run = (text: string | null | undefined, char: number) =>
  text ? `<hp:run charPrIDRef="${char}"><hp:t>${hxEsc(text)}</hp:t></hp:run>` : `<hp:run charPrIDRef="${char}"/>`;
function p(text: string | null = "", para = HX.p_body, char = HX.c_tb, runs?: string[], style = 0): string {
  const body = runs ? runs.join("") : run(text, char);
  return `<hp:p id="${HX_P_ID}" paraPrIDRef="${para}" styleIDRef="${style}" pageBreak="0" columnBreak="0" merged="0">${body}</hp:p>`;
}
/** R 의 strsplit(x, "\n")[[1]] (빈 글자 → 빈 줄 하나, 끝의 빈 줄은 버림) */
function splitLines(text: string | null | undefined): string[] {
  const v = (text ?? "").split("\n");
  while (v.length && v[v.length - 1] === "") v.pop();
  return v.length ? v : [""];
}
const ps = (text: string | null | undefined, para: number, char: number) => splitLines(text).map((l) => p(l, para, char)).join("");

interface Cell { col: number; row: number; text: string | null; colspan: number; rowspan: number; bf: number; para: number; char: number; header: boolean; ps?: string; margin?: number[]; }
type CellOpt = Partial<Pick<Cell, "colspan" | "rowspan" | "header" | "ps" | "margin">> & Pick<Cell, "bf" | "para" | "char">;
class Cells {
  x: Cell[] = [];
  add(col: number, row: number, text: string | null, o: CellOpt) {
    this.x.push({ col, row, text, colspan: o.colspan ?? 1, rowspan: o.rowspan ?? 1, bf: o.bf, para: o.para, char: o.char, header: !!o.header, ps: o.ps, margin: o.margin });
  }
  /** 같은 값이 이어지는 줄을 세로로 합친 칸으로 */
  spans(key: string[], col: number, text: string[], row0: number, o: CellOpt) {
    let st = 0;
    while (st < key.length) {
      let len = 1;
      while (st + len < key.length && key[st + len] === key[st]) len++;
      this.add(col, row0 + st, text[st], { ...o, rowspan: len });
      st += len;
    }
  }
}
const sumv = (v: number[]) => v.reduce((s, x) => s + x, 0);

interface TableOpt { tblBf?: number; inMargin?: number[]; inline?: boolean; id: number; runChar?: number; para?: number; cellMargin?: number[]; split?: boolean; }
function table(cells: Cell[], widths: number[], heights: number[], o: TableOpt): string {
  const { tblBf = HX.b_t4, inMargin = [424, 424, 113, 113], inline = false, id, runChar = HX.c_tb, para = HX.p_body, cellMargin = [141, 141, 85, 85], split = true } = o;
  const nr = heights.length, nc = widths.length;
  const sorted = cells.map((c, i) => ({ c, i })).sort((a, b) => a.c.row - b.c.row || a.c.col - b.c.col || a.i - b.i).map((v) => v.c);
  const tc = (x: Cell) => {
    const w = sumv(widths.slice(x.col, x.col + x.colspan)), h = sumv(heights.slice(x.row, x.row + x.rowspan));
    const body = x.ps ?? ps(x.text, x.para, x.char);
    const mg = x.margin ?? cellMargin;
    return `<hp:tc name="" header="${x.header ? 1 : 0}" hasMargin="1" protect="0" editable="0" dirty="0" borderFillIDRef="${x.bf}">`
      + `<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">${body}</hp:subList>`
      + `<hp:cellAddr colAddr="${x.col}" rowAddr="${x.row}"/><hp:cellSpan colSpan="${x.colspan}" rowSpan="${x.rowspan}"/>`
      + `<hp:cellSz width="${w}" height="${h}"/><hp:cellMargin left="${mg[0]}" right="${mg[1]}" top="${mg[2]}" bottom="${mg[3]}"/></hp:tc>`;
  };
  const trs = Array.from({ length: nr }, (_, r) => { const x = sorted.filter((c) => c.row === r); return x.length ? `<hp:tr>${x.map(tc).join("")}</hp:tr>` : ""; });
  const om = inline ? 0 : 141;
  const tbl = `<hp:tbl id="${2111760000 + id}" zOrder="${id}" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" `
    + `dropcapstyle="None" pageBreak="TABLE" repeatHeader="1" rowCnt="${nr}" colCnt="${nc}" cellSpacing="0" borderFillIDRef="${tblBf}" noAdjust="0">`
    + `<hp:sz width="${sumv(widths)}" widthRelTo="ABSOLUTE" height="${sumv(heights)}" heightRelTo="ABSOLUTE" protect="0"/>`
    + `<hp:pos treatAsChar="${inline || !split ? 1 : 0}" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" `
    + `horzRelTo="${inline ? "PARA" : "COLUMN"}" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>`
    + `<hp:outMargin left="${om}" right="${om}" top="${om}" bottom="${om}"/><hp:inMargin left="${inMargin[0]}" right="${inMargin[1]}" top="${inMargin[2]}" bottom="${inMargin[3]}"/>${trs.join("")}</hp:tbl>`;
  return p(null, para, HX.c_tb, [`<hp:run charPrIDRef="${runChar}">${tbl}<hp:t/></hp:run>`]);
}

/** 표 높이 어림 (10pt 글자 폭: 한글 1000, 영문·숫자 550, 줄 높이 1600) */
function estHeight(cells: Cell[], widths: number[], heights: number[], cellMargin = [141, 141, 85, 85]): number {
  const h = [...heights];
  for (const x of cells) {
    if (x.rowspan !== 1) continue;
    const mg = x.margin ?? cellMargin;
    const w = Math.max(sumv(widths.slice(x.col, x.col + x.colspan)) - mg[0] - mg[1], 1000);
    const n = sumv(splitLines(x.text).map((l) => Math.max(1, Math.ceil(sumv([...l].map((ch) => (ch.codePointAt(0)! >= 0x2e80 ? 1000 : 550))) / w))));
    h[x.row] = Math.max(h[x.row], n * 1600 + mg[2] + mg[3]);
  }
  return sumv(h);
}
const shouldSplit = (cells: Cell[], w: number[], h: number[], n: number) => n > HX_KEEP_ROWS || estHeight(cells, w, h) > HX_KEEP_HEIGHT;
const codeOr = (code: string, has: boolean) => (has ? code : "");
const nameOr = (name: string, has: boolean) => (has ? name : "구분 불가");

function incomeTable(inc: Line[], total: number, id: number) {
  const W = [2226, 6554, 2226, 7872, 3002, 8563, 7434, 10026];
  let n = inc.length;
  const cc = new Cells();
  const h = (col: number, txt: string, span = 1) => cc.add(col, 0, txt, { colspan: span, bf: HX.b_h15, para: HX.p_c, char: HX.c_tb, header: true });
  h(0, "구분", 2); h(2, "내역", 2); h(4, "세부내역", 2); h(6, "금액(원)"); h(7, "비고");
  const o = { bf: HX.b_t4, para: HX.p_c, char: HX.c_tb };
  if (n) {
    const has = inc.map((l) => !!l.코드);
    const k1 = inc.map((l, i) => (has[i] ? l.대분류코드 : "구분 불가"));
    const k2 = inc.map((l, i) => `${k1[i]} ${has[i] ? l.중분류코드 : "구분 불가"}`);
    cc.spans(k1, 0, inc.map((l, i) => codeOr(l.대분류코드, has[i])), 1, o);
    cc.spans(k1, 1, inc.map((l, i) => nameOr(l.대분류명, has[i])), 1, o);
    cc.spans(k2, 2, inc.map((l, i) => codeOr(l.중분류코드, has[i])), 1, o);
    cc.spans(k2, 3, inc.map((l, i) => nameOr(l.중분류명, has[i])), 1, o);
    inc.forEach((l, k) => {
      const i = k + 1;
      cc.add(4, i, l.코드, o); cc.add(5, i, l.세부내역, o);
      cc.add(6, i, won(l.금액), { ...o, para: HX.p_r }); cc.add(7, i, l.비고 ?? "", o);
    });
  } else { n = 1; cc.add(0, 1, "(세입 없음)", { ...o, colspan: 8 }); }
  cc.add(0, n + 1, "합  계", { colspan: 6, bf: HX.b_h16, para: HX.p_c, char: HX.c_tb });
  cc.add(6, n + 1, won(total), { ...o, para: HX.p_r });
  cc.add(7, n + 1, "", o);
  const H = [1733, ...Array(n).fill(1888), 1938];
  return table(cc.x, W, H, { tblBf: HX.b_t4, inMargin: [424, 424, 113, 113], id, split: shouldSplit(cc.x, W, H, n) });
}

function expenseTable(ex: Line[], total: number, id: number) {
  const W = [2535, 5600, 2535, 5200, 2800, 4400, 5600, 5600, 4300, 9425];
  let n = ex.length;
  const cc = new Cells();
  const h = (col: number, txt: string, span = 1) => cc.add(col, 0, txt, { colspan: span, bf: HX.b_h14, para: HX.p_th, char: HX.c_tc, header: true });
  h(0, "사업분야", 2); h(2, "세부 사업분야", 2); h(4, "비목", 2); h(6, "예산액(원)"); h(7, "결산액(원)"); h(8, "예산대비"); h(9, "비고");
  const o = { bf: HX.b_t8, para: HX.p_c, char: HX.c_tc };
  if (n) {
    const has = ex.map((l) => !!l.코드);
    const k1 = ex.map((l, i) => (has[i] ? l.대분류코드 : "구분 불가"));
    const k2 = ex.map((l, i) => `${k1[i]} ${has[i] ? l.중분류코드 : "구분 불가"}`);
    cc.spans(k1, 0, ex.map((l, i) => codeOr(l.대분류코드, has[i])), 1, o);
    cc.spans(k1, 1, ex.map((l, i) => nameOr(l.대분류명, has[i])), 1, o);
    cc.spans(k2, 2, ex.map((l, i) => codeOr(l.중분류코드, has[i])), 1, o);
    cc.spans(k2, 3, ex.map((l, i) => nameOr(l.중분류명, has[i])), 1, o);
    ex.forEach((l, k) => {
      const i = k + 1;
      cc.add(4, i, l.코드, o); cc.add(5, i, l.비목 || l.세부내역, o);
      cc.add(6, i, l.예산액 === null ? "-" : won(l.예산액), { ...o, para: HX.p_r });
      cc.add(7, i, won(l.금액), { ...o, para: HX.p_r });
      cc.add(8, i, l.예산대비, o); cc.add(9, i, l.비고 ?? "", o);
    });
  } else { n = 1; cc.add(0, 1, "(세출 없음)", { ...o, colspan: 10 }); }
  const bud = sumv(ex.map((l) => l.예산액 ?? 0));
  cc.add(0, n + 1, "합  계", { colspan: 6, bf: HX.b_h14, para: HX.p_c, char: HX.c_tc });
  cc.add(6, n + 1, bud > 0 ? won(bud) : "-", { ...o, para: HX.p_r });
  cc.add(7, n + 1, won(total), { ...o, para: HX.p_r });
  cc.add(8, n + 1, bud > 0 ? pctLabel(total, bud) : "-", o);
  cc.add(9, n + 1, "", o);
  const H = [2680, ...Array(n).fill(2458), 2078];
  return table(cc.x, W, H, { tblBf: HX.b_out7, inMargin: [510, 510, 140, 140], id, split: shouldSplit(cc.x, W, H, n) });
}

function areaTable(e: Line[], id: number) {
  const W = [2535, 8479, 2535, 4334, 10448, 5920, 13821];
  const n = e.length;
  const cc = new Cells();
  const h = (col: number, txt: string, span = 1) => cc.add(col, 0, txt, { colspan: span, bf: HX.b_h14, para: HX.p_th, char: HX.c_tc, header: true });
  h(0, "세부 사업분야", 2); h(2, "비목", 2); h(4, "세부내역"); h(5, "금액(원)"); h(6, "비고");
  const o = { bf: HX.b_t8, para: HX.p_c, char: HX.c_tc };
  const has = e.map((l) => !!l.코드);
  const k2 = e.map((l, i) => (has[i] ? l.중분류코드 : "구분 불가"));
  cc.spans(k2, 0, e.map((l, i) => codeOr(l.중분류코드, has[i])), 1, o);
  cc.spans(k2, 1, e.map((l, i) => nameOr(l.중분류명, has[i])), 1, o);
  e.forEach((l, k) => {
    const i = k + 1;
    cc.add(2, i, l.코드, o); cc.add(3, i, l.비목, o); cc.add(4, i, l.세부내역, o);
    cc.add(5, i, won(l.금액), { ...o, para: HX.p_r }); cc.add(6, i, l.비고 ?? "", o);
  });
  cc.add(0, n + 1, "합계", { colspan: 5, bf: HX.b_h14, para: HX.p_c, char: HX.c_tc });
  cc.add(5, n + 1, won(sumv(e.map((l) => l.금액))), { ...o, para: HX.p_r });
  cc.add(6, n + 1, "", o);
  const H = [2114, ...Array(n).fill(2361), 2361];
  return table(cc.x, W, H, { tblBf: HX.b_out7, inMargin: [510, 510, 140, 140], id, para: 32, split: shouldSplit(cc.x, W, H, n) });
}

const DETAIL_COLS = ["No", "일시", "코드", "구분", "세부내역", "거래명", "수입", "지출", "잔액", "비고"];
export function detailValues(d: Detail[]): string[][] {
  const notes = detailNoteRefs(d.map((x) => x.비고표시 ?? "")).text;
  return d.map((x, i) => [String(x.No), yymmdd(x.dt_str), x.코드, x.구분, x.세부내역, x.desc, won(x.수입), won(x.지출), won(x.잔액), notes[i]]);
}
function detailTable(d: Detail[], id: number) {
  const W = [1900, 4300, 2418, 2744, 9008, 7753, 4578, 5024, 5064, 4946];
  const cc = new Cells();
  DETAIL_COLS.forEach((c, j) => cc.add(j, 0, c, { bf: HX.b_h17, para: j === 0 ? HX.p_c : HX.p_dc, char: j === 0 ? HX.c_small : HX.c_tb, header: true }));
  const pa = [HX.p_c, HX.p_dc, HX.p_dc, HX.p_dc, HX.p_dj, HX.p_dc, HX.p_dn, HX.p_dn, HX.p_dn, HX.p_dc];
  const ch = [HX.c_small, HX.c_tb, HX.c_tb, HX.c_tb, HX.c_tc, HX.c_tb, HX.c_tb, HX.c_tb, HX.c_tb, HX.c_small];
  detailValues(d).forEach((v, k) => v.forEach((t, j) => cc.add(j, k + 1, t, { bf: HX.b_d18, para: pa[j], char: ch[j] })));
  return table(cc.x, W, [2163, ...Array(d.length).fill(2239)], { tblBf: HX.b_t4, inMargin: [424, 424, 113, 113], id, para: HX.p_gap, cellMargin: [57, 57, 57, 57] });
}

function pairsTable(pr: PairRow[], id: number) {
  const W = [3480, 8030, 4180, 4180, 4870, 6960, 11135, 4900];
  const hd = ["짝", "종류", "결제일", "반환일", "금액(원)", "거래명", "사유", "세부내역 No."];
  const cc = new Cells();
  hd.forEach((t, j) => cc.add(j, 0, t, { bf: HX.b_h17, para: HX.p_dc, char: HX.c_small, header: true }));
  pr.forEach((x, k) => [x.짝번호, x.종류, yymmdd(x.결제일), yymmdd(x.반환일), won(x.금액), x.거래명, x.사유, x.No]
    .forEach((t, j) => cc.add(j, k + 1, t, { bf: HX.b_d18, para: j === 4 ? HX.p_dn : HX.p_dc, char: HX.c_small })));
  return table(cc.x, W, [2163, ...Array(pr.length).fill(2239)], { tblBf: HX.b_t4, id, para: HX.p_gap, cellMargin: [57, 57, 57, 57] });
}

function headBox(u: Row, cfg: Config, id: number) {
  const role = cfgValue(cfg, "작성직함", "재정사무국장");
  const writer = `${role} ${cfgValue(cfg, "작성자")}`.trim();
  const cc = new Cells();
  cc.add(0, 0, null, { bf: HX.b_box_top, para: 0, char: 0, margin: [141, 141, 141, 141], ps: p(cfgValue(cfg, "학생회명"), HX.p_org, HX.c_org) + p(u.문서제목, HX.p_r, HX.c_title) });
  cc.add(0, 1, "", { bf: HX.b_box_bar, para: HX.p_r, char: HX.c_bar, margin: [141, 141, 141, 141] });
  const sign = (lab: string, val: string) => p(null, HX.p_body, HX.c_tb, [run(lab, HX.c_sign_b), run(` ${val}`, HX.c_sign)]);
  cc.add(0, 2, null, { bf: HX.b_box_sign, para: 0, char: 0, margin: [566, 566, 566, 566],
    ps: sign("작성", writer) + sign("검토", cfgValue(cfg, "검토")) + sign("결재", cfgValue(cfg, "결재")) + p(`기록물 관리자 : ${role} ${cfgValue(cfg, "기록물관리자")}`, HX.p_r, HX.c_sign) });
  return table(cc.x, [48093], [7707, 584, 6888], { tblBf: HX.b_box, inMargin: [142, 142, 142, 142], inline: true, id });
}

/** 결산안 한 부의 본문 XML (R hwpx_section_xml) */
export function sectionXml(r: UnitResult, cfg: Config, meta?: BankMeta | null): string {
  const u = r.unit, core = titleCore(u.문서제목);
  const out: string[] = [];
  let id = 0;
  const nid = () => ++id;
  out.push(p(null, HX.p_top, HX.c_tb, [lines(secprRun).join(""), run("[별지 제2호] 세입·세출 결산안(제24조와 관련)", HX.c_top)], 21));
  out.push(headBox(u, cfg, nid()));
  out.push(p("", HX.p_body, HX.c_blank));
  if (r.warnings.length) {
    out.push(p("※ 확인 필요 (자동 검사 결과) — 앱에서 고친 뒤 다시 받으세요. 고치면 이 칸은 없어집니다.", HX.p_head, HX.c_red));
    for (const w of r.warnings) out.push(p(`- ${w}`, HX.p_body, HX.c_red));
  }
  out.push(p(`1. ${core} 결산 요약 (사용 시기 : ${usagePeriod(r, meta)})`, HX.p_head, HX.c_h1));
  out.push(p("", HX.p_body, HX.c_tiny));
  const L = r.lines;
  out.push(p(" 가. 세입내역 요약", HX.p_head, HX.c_h2));
  out.push(incomeTable(L.filter((l) => l.구분 === "세입"), r.totals.세입, nid()));
  out.push(p(" ", HX.p_head, HX.c_h2));
  out.push(p(" 나. 세출내역 요약", HX.p_head, HX.c_h2));
  const ex = L.filter((l) => l.구분 === "세출");
  out.push(expenseTable(ex, r.totals.세출, nid()));
  out.push(p(`세입 ${won(r.totals.세입)}원 - 세출 ${won(r.totals.세출)}원 = 잔액 ${won(r.totals.잔액)}원`, HX.p_r, HX.c_small));
  if (r.pairs.length) {
    out.push(p(`※ ${pairNote(r.pairs)}`, HX.p_body, HX.c_small));
    out.push(p(" 다. 잘못 결제 후 환불 내역 (감사용, 합계 미반영 · 순액 0원)", HX.p_head, HX.c_h2));
    out.push(pairsTable(r.pairs, nid()));
  }
  out.push(p("", HX.p_body, HX.c_blank));
  out.push(p(`2. ${core} 사업분야별 세출 세부내역 결산`, HX.p_head, HX.c_h1));
  const bigOf = (l: Line) => (l.코드 ? l.대분류코드 : "");
  const big = [...new Set(ex.map(bigOf))];
  if (!big.length) out.push(p(" (세출 없음)", HX.p_head, HX.c_h2));
  big.forEach((b, k) => {
    const e = ex.filter((l) => bigOf(l) === b);
    out.push(p(b ? ` ${KO_LETTERS[k]}. ${e[0].대분류명} (${b})` : ` ${KO_LETTERS[k]}. 구분 불가`, HX.p_head, HX.c_h2));
    out.push(areaTable(e, nid()));
    out.push(p("", HX.p_gap, HX.c_gap));
  });
  out.push(p(`3. ${core} 세부 결산내역`, HX.p_head, HX.c_h1));
  out.push(r.detail.length ? detailTable(r.detail, nid()) : p(" (거래 없음)", HX.p_head, HX.c_h2));
  for (const nt of detailNoteRefs(r.detail.map((d) => d.비고표시 ?? "")).notes) out.push(p(nt, HX.p_body, HX.c_small));
  out.push(p("※ 코드: 예산·결산안과 일치하는 분류코드 / 잔액: 이월(또는 기초 잔액)에서 시작한 누적 / 잘못 결제 후 환불과 카드 가승인·취소는 두 줄 모두 코드 없이 적는다 (짝끼리 순액 0원이라 요약표 합계에는 넣지 않음).", HX.p_body, HX.c_small));
  if (r.zero.length)
    out.push(p(`※ 금액이 0원인 거래 ${r.zero.length}건(${r.zero.map((z) => `${yymmdd(z.dt_str)} ${z.category}`).join(", ")})은 결산 금액에 영향이 없어 세부 결산내역에 적지 않았습니다.`, HX.p_body, HX.c_small));
  return `${lines(sectionOpen).join("")}${out.join("")}</hs:sec>`;
}

/** 제목 문단만 '다음 문단과 함께' (제목이 쪽 끝에 혼자 남지 않게) */
export function headerXmlFixed(): string {
  return lines(headerXml).join("\n").replace(new RegExp(`(<hh:paraPr id="${HX.p_head}"[^>]*>.*?keepWithNext=")0`), "$11");
}

function contentHpf(title: string, now = new Date()): string {
  const t = now.toISOString().replace(/\.\d{3}Z$/, "Z");
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>'
    + '<opf:package xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" '
    + 'xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" '
    + 'xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" '
    + 'xmlns:hhs="http://www.hancom.co.kr/hwpml/2011/history" xmlns:hm="http://www.hancom.co.kr/hwpml/2011/master-page" '
    + 'xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf" xmlns:dc="http://purl.org/dc/elements/1.1/" '
    + 'xmlns:opf="http://www.idpf.org/2007/opf/" xmlns:ooxmlchart="http://www.hancom.co.kr/hwpml/2016/ooxmlchart" '
    + 'xmlns:epub="http://www.idpf.org/2007/ops" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0" '
    + 'version="" unique-identifier="" id=""><opf:metadata>'
    + `<opf:title>${hxEsc(title)}</opf:title><opf:language>ko</opf:language>`
    + '<opf:meta name="creator" content="text"/><opf:meta name="subject" content="text"/><opf:meta name="description" content="text"/>'
    + `<opf:meta name="CreatedDate" content="text">${t}</opf:meta><opf:meta name="ModifiedDate" content="text">${t}</opf:meta>`
    + '<opf:meta name="keyword" content="text"/></opf:metadata><opf:manifest>'
    + '<opf:item id="header" href="Contents/header.xml" media-type="application/xml"/>'
    + '<opf:item id="section0" href="Contents/section0.xml" media-type="application/xml"/>'
    + '<opf:item id="settings" href="settings.xml" media-type="application/xml"/></opf:manifest>'
    + '<opf:spine><opf:itemref idref="header" linear="yes"/><opf:itemref idref="section0" linear="yes"/></opf:spine></opf:package>';
}

/** 결산안 한 부 → .hwpx 파일 바이트 (mimetype 은 압축하지 않고 맨 앞) */
export async function hwpxBytes(r: UnitResult, cfg: Config, meta?: BankMeta | null): Promise<Uint8Array> {
  const z = new JSZip();
  z.file("mimetype", mimetype, { compression: "STORE" });
  z.file("version.xml", versionXml);
  z.file("Contents/header.xml", headerXmlFixed());
  z.file("Contents/section0.xml", sectionXml(r, cfg, meta));
  z.file("Contents/content.hpf", contentHpf(r.unit.문서제목));
  z.file("settings.xml", settingsXml);
  z.file("Preview/PrvText.txt", [cfgValue(cfg, "학생회명"), r.unit.문서제목, `세입 ${won(r.totals.세입)}원 / 세출 ${won(r.totals.세출)}원 / 잔액 ${won(r.totals.잔액)}원`].join("\r\n"));
  z.file("META-INF/container.xml", containerXml);
  z.file("META-INF/container.rdf", containerRdf);
  z.file("META-INF/manifest.xml", manifestXml);
  return z.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

/** 결산안 여러 부 → 한 zip (파일 이름 = units.csv 의 출력파일.hwpx) */
export async function hwpxZip(units: UnitResult[], cfg: Config, metaByAcc: Record<string, BankMeta>): Promise<Uint8Array> {
  const z = new JSZip();
  for (const r of units) z.file(`${r.unit.출력파일 || r.unit.결산단위}.hwpx`, await hwpxBytes(r, cfg, metaByAcc[r.unit.통장]));
  return z.generateAsync({ type: "uint8array", compression: "STORE" });
}
