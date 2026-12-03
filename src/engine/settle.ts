// 결산단위별 집계 — R 06_settle.R. 이월(앞 행사들의 순액 합), 코드별 금액, 예산 대비, 잔액 대사, 세부 결산내역.
import type { Config, Row } from "./config";
import type { Cls } from "./classify";

export const won = (x: number | null | undefined) => (x === null || x === undefined || Number.isNaN(x) ? "" : Math.round(x).toLocaleString("en-US"));
const sum = (v: number[]) => v.reduce((s, x) => s + x, 0);
const int = (s: string) => { const n = Number.parseInt(s, 10); return Number.isNaN(n) ? null : n; };

export interface BookEntry {
  코드체계: string; 구분: string; 대분류코드: string; 대분류명: string; 중분류코드: string; 중분류명: string;
  코드: string; 항목: string; 세부내역: string; 비목: string; 예산액: string; 비고: string; 신규코드: boolean;
}
export type Book = BookEntry[];

export function pctLabel(amount: number, budget: number | null): string {
  if (budget === null || Number.isNaN(budget) || budget <= 0) return "-";
  const p = (amount / budget) * 100;
  return p < 1 ? `${(Math.floor(p * 10 + 0.5) / 10).toFixed(1)}%` : `${Math.floor(p + 0.5)}%`;
}

export function makeCodeBook(cfg: Config): Book {
  return cfg.codes.map((c) => ({ 코드체계: c.코드체계, 구분: c.구분, 대분류코드: c.대분류코드, 대분류명: c.대분류명, 중분류코드: c.중분류코드,
    중분류명: c.중분류명, 코드: c.코드, 항목: c.항목, 세부내역: c.세부내역, 비목: c.비목, 예산액: c.예산액, 비고: c.비고, 신규코드: false }));
}

/** (코드체계, 항목) → 코드 행. 없으면 같은 구분의 마지막 중분류에서 다음 번호를 만든다 (예산표에 없는 항목). */
export function lookupCode(book: Book, sys: string, item: string, side: string): { book: Book; row: Book[number] } {
  const hit = book.find((b) => b.코드체계 === sys && b.항목 === item);
  if (hit) return { book, row: hit };
  const s = book.filter((b) => b.코드체계 === sys && b.구분 === side);
  const allSys = book.filter((b) => b.코드체계 === sys);
  let big: number, bigName: string, mid: number, midName: string, code: number;
  if (s.length) {
    mid = Math.max(...s.map((b) => int(b.중분류코드)!));
    const atMid = s.filter((b) => int(b.중분류코드) === mid);
    big = int(atMid[0].대분류코드)!;
    midName = atMid[0].중분류명;
    bigName = s.find((b) => int(b.대분류코드) === big)!.대분류명;
    code = Math.max(...allSys.filter((b) => int(b.중분류코드) === mid).map((b) => int(b.코드)!)) + 1;
    if (code % 10 === 0) { mid += 10; code = mid + 1; midName = item; }
  } else {
    if (side === "세입") { big = 100; bigName = "기타수익"; }
    else {
      const inc = allSys.filter((b) => b.구분 === "세입").map((b) => int(b.대분류코드)!);
      big = (inc.length ? Math.max(...inc) : 0) + 100;
      bigName = "비정기사업비";
    }
    mid = big + 10; code = mid + 1; midName = item;
  }
  const row = {
    코드체계: sys, 구분: side, 대분류코드: String(big), 대분류명: bigName, 중분류코드: String(mid), 중분류명: midName,
    코드: String(code), 항목: item, 세부내역: item, 비목: side === "세출" ? "기타비" : "", 예산액: "",
    비고: "예산표에 없는 항목 (임시 코드를 자동으로 붙임. 확인 후 학기 설정의 예산·코드표(codes.csv)에 반영)", 신규코드: true,
  };
  return { book: [...book, row], row };
}

export interface Line {
  구분: string; 대분류코드: string; 대분류명: string; 중분류코드: string; 중분류명: string; 코드: string; 세부내역: string;
  비목: string; 항목: string; 금액: number; 건수: number; 이월: boolean; 신규코드: boolean; 예산액: number | null; 예산대비: string;
  비고?: string; 자동비고?: string; 비고고침?: boolean;
}
export interface DocRow extends Cls { pos: number; 코드: string; 구분: string; 세부내역: string; 신규코드: boolean; code_amount: number; }
export interface Detail {
  tx_key: string; dt_str: string; 코드: string; amount: number; desc: string; 세부내역: string; 처리: string; 상계그룹: string;
  비고: string; 설명: string; memo: string; 행사출처: string; 문제: string; 구분: string; 수입: number | null; 지출: number | null;
  잔액: number; No: number; 비고표시?: string;
}
export interface PairRow { 짝번호: string; 종류: string; 결제일: string; 반환일: string; 금액: number | null; 거래명: string; 사유: string; No: string; }
export interface Recon {
  ok: boolean; 결산잔액: number; 통장잔액: number | null; 마지막거래: string; 차이: number | null;
  다른거래: number; 뒤거래: number; 상계제외: number; 설명안된차이: number | null;
}
export interface Totals { 세입: number; 세출: number; 잔액: number; 이월: number; 이월표시: boolean; 기초잔액: number; 상계입금: number; 상계출금: number; }
export interface UnitResult {
  unit: Row; lines: Line[]; detail: Detail[]; rows: DocRow[]; book: Book; warnings: string[]; recon: Recon;
  pairs: PairRow[]; zero: { dt_str: string; amount: number; category: string; desc: string }[]; totals: Totals;
}

const byTime = (a: Cls, b: Cls) => a.t - b.t || a.file_row - b.file_row;
const stable = <T>(v: T[], cmp: (a: T, b: T) => number) => v.map((x, i) => ({ x, i })).sort((a, b) => cmp(a.x, b.x) || a.i - b.i).map((o) => o.x);

export function unitOrder(cfg: Config): Row[] {
  const accIdx = (a: string) => cfg.accounts.findIndex((x) => x.통장 === a);
  return stable(cfg.units, (a, b) => accIdx(a.통장) - accIdx(b.통장) || Number(a.유형 !== "반기") - Number(b.유형 !== "반기") || Number(a.순서) - Number(b.순서));
}

export function settleUnit(cls: Cls[], u: Row, cfg: Config, book: Book): UnitResult {
  const acc = u.통장, sys = u.코드체계;
  const at: (Cls & { pos: number })[] = stable(cls.filter((c) => c.account === acc), byTime).map((c, i) => ({ ...c, pos: i + 1 }));
  const opening = at.length ? at[0].balance - at[0].amount : 0;
  const warnings: string[] = [];
  let scope: (c: Cls) => boolean, inDoc: (c: Cls) => boolean, carry: number;
  if (u.유형 === "반기") {
    scope = () => true;
    inDoc = (c) => c.처리 !== "제외";
    carry = opening;
  } else {
    const k = Number(u.순서);
    const prior = new Set(cfg.units.filter((x) => x.통장 === acc && x.유형 === "행사" && Number(x.순서) < k).map((x) => x.결산단위));
    scope = (c) => prior.has(c.행사) || c.행사 === u.결산단위;
    inDoc = (c) => c.행사 === u.결산단위 && c.처리 !== "제외";
    carry = opening + sum(at.filter((c) => prior.has(c.행사) && c.처리 === "일반").map((c) => c.amount));
  }
  const carryShown = u.이월행표시 === "Y" && !!u.이월항목 && carry !== 0;

  const rows: DocRow[] = at.filter(inDoc).map((c) => ({ ...c, 코드: "", 구분: c.amount > 0 ? "세입" : "세출", 세부내역: "", 신규코드: false, code_amount: 0 }));
  for (const r of rows) {
    if (r.처리 === "일반" && r.항목) {
      const lk = lookupCode(book, sys, r.항목, r.구분);
      book = lk.book;
      r.코드 = lk.row.코드; r.구분 = lk.row.구분; r.세부내역 = lk.row.세부내역; r.신규코드 = !!lk.row.신규코드;
    }
  }
  for (const r of rows) {
    if (r.처리 === "일반" && !r.항목) r.세부내역 = "구분 불가";
    if (r.처리 === "상계") r.세부내역 = /^가승인/.test(r.상계그룹) ? (r.amount < 0 ? "카드 가승인" : "가승인 취소") : r.amount < 0 ? "잘못 결제" : "잘못 결제 환불";
    r.code_amount = r.구분 === "세입" ? r.amount : -r.amount;
  }

  // 코드별 줄 (처음 나온 순서로 묶은 뒤 정렬)
  const g = rows.filter((r) => r.처리 === "일반");
  const groups = new Map<string, DocRow[]>();
  for (const r of g) { const k = `${r.구분}|${r.코드}|${r.세부내역}`; if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(r); }
  let lines: Line[] = [...groups.values()].map((ix) => {
    const r = ix[0];
    const meta = r.코드 ? book.find((b) => b.코드체계 === sys && b.코드 === r.코드) : undefined;
    return {
      구분: r.구분, 대분류코드: meta?.대분류코드 ?? "", 대분류명: meta?.대분류명 ?? "", 중분류코드: meta?.중분류코드 ?? "",
      중분류명: meta?.중분류명 ?? "", 코드: r.코드, 세부내역: r.세부내역, 비목: meta?.비목 ?? "",
      항목: [...new Set(ix.map((x) => x.항목))].join(", "), 금액: sum(ix.map((x) => x.code_amount)), 건수: ix.length,
      이월: false, 신규코드: ix.some((x) => x.신규코드), 예산액: null, 예산대비: "",
    };
  });
  if (carryShown) {
    const lk = lookupCode(book, sys, u.이월항목, "세입");
    book = lk.book;
    const m = lk.row;
    lines = [{ 구분: "세입", 대분류코드: m.대분류코드, 대분류명: m.대분류명, 중분류코드: m.중분류코드, 중분류명: m.중분류명, 코드: m.코드,
      세부내역: m.세부내역, 비목: m.비목, 항목: u.이월항목, 금액: carry, 건수: 0, 이월: true, 신규코드: !!m.신규코드, 예산액: null, 예산대비: "" }, ...lines];
  }
  const bud = book.filter((b) => b.코드체계 === sys && b.예산액);
  for (const l of lines) {
    const b = bud.find((x) => x.코드 === l.코드);
    l.예산액 = b ? Number(b.예산액) : null;
    l.예산대비 = l.구분 === "세출" ? pctLabel(l.금액, l.예산액) : "-";
  }
  const codeNum = (c: string) => (int(c) === null ? Infinity : int(c)!);
  lines = stable(lines, (a, b) => Number(a.구분 !== "세입") - Number(b.구분 !== "세입") || Number(a.코드 === "") - Number(b.코드 === "")
    || (codeNum(a.코드) === codeNum(b.코드) ? 0 : codeNum(a.코드) < codeNum(b.코드) ? -1 : 1) || Number(!a.이월) - Number(!b.이월));
  const income = sum(lines.filter((l) => l.구분 === "세입").map((l) => l.금액));
  const expense = sum(lines.filter((l) => l.구분 === "세출").map((l) => l.금액));

  // 잔액 대사
  const eDoc = carry + sum(rows.filter((r) => r.처리 === "일반").map((r) => r.amount));
  let bank: number | null = null, otherBefore = 0, scopeAfter = 0, nonregular = 0, lastDt = "", explained = 0;
  if (rows.length) {
    const tPos = Math.max(...rows.map((r) => r.pos));
    bank = at[tPos - 1].balance;
    otherBefore = sum(at.filter((c) => !scope(c) && c.pos <= tPos).map((c) => c.amount));
    scopeAfter = sum(at.filter((c) => scope(c) && c.pos > tPos).map((c) => c.amount));
    nonregular = sum(at.filter((c) => scope(c) && c.처리 !== "일반").map((c) => c.amount));
    explained = otherBefore - scopeAfter + nonregular;
    lastDt = at[tPos - 1].dt_str;
  }
  // 거래가 아직 없는 결산안(학기 중 아직 안 한 행사)은 대사할 것이 없으니 맞는 것으로 본다 (잔액대사 = "거래 없음")
  const reconOk = !rows.length || (bank !== null && bank === eDoc + explained);
  const recon: Recon = { ok: reconOk, 결산잔액: eDoc, 통장잔액: bank, 마지막거래: lastDt, 차이: bank === null ? null : bank - eDoc,
    다른거래: otherBefore, 뒤거래: -scopeAfter, 상계제외: nonregular, 설명안된차이: bank === null ? null : bank - (eDoc + explained) };

  if (!rows.length) warnings.push("이 결산안에 귀속된 거래가 없습니다.");
  if (rows.length && !reconOk)
    warnings.push(`잔액 안 맞음: 결산 잔액 ${won(eDoc)}원과 통장 잔액 ${won(bank)}원이 다르고, 설명되지 않는 차이가 ${won(recon.설명안된차이)}원입니다.`);
  const un = at.filter((c) => c.행사출처 === "미지정");
  if (un.length)
    warnings.push(`이 통장에 행사·항목이 지정되지 않은 거래가 ${un.length}건(${won(sum(un.map((c) => Math.abs(c.amount))))}원) 있습니다. ② 거래 정리에서 행사를 정하세요 (보기 '구분 불가').`);
  const pb: Cls[] = u.유형 === "반기" ? at.filter((c) => c.문제) : rows.filter((c) => c.문제);
  for (const msg of [...new Set(pb.map((c) => c.문제))]) {
    const x = pb.filter((c) => c.문제 === msg);
    warnings.push(`${msg} — ${x.length}건 (${x.slice(0, 4).map((c) => `${c.dt_str.slice(2, 10)} ${won(c.amount)}원`).join(", ")}). ② 거래 정리에서 그 거래를 고치세요.`);
  }
  const noitem = rows.filter((r) => r.처리 === "일반" && !r.항목 && r.행사출처 !== "미지정");
  if (noitem.length)
    warnings.push(`행사는 정했지만 항목이 비어 '구분 불가' 줄로 들어간 거래가 ${noitem.length}건(${won(sum(noitem.map((c) => Math.abs(c.amount))))}원) 있습니다. 항목을 지정하세요.`);
  const ty = /(19|20)[0-9]{2}(?=년)/.exec(u.문서제목)?.[0];
  const yrs = [...new Set(rows.map((r) => r.dt_str.slice(0, 4)))];
  if (ty && yrs.length && !yrs.includes(ty))
    warnings.push(`문서 제목의 연도(${ty}년)와 거래 연도(${yrs.join("·")})가 다릅니다. '학기 설정'(오른쪽 위 메뉴) → 결산안 목록(units.csv)의 문서제목을 고치세요.`);
  const nc = lines.filter((l) => l.신규코드);
  if (nc.length)
    warnings.push(`예산표에 없는 항목이 있어 임시 코드를 붙였습니다: ${nc.map((l) => `${l.코드} ${l.세부내역}`).join(", ")}. 맞는 항목이면 '학기 설정'의 예산·코드표(codes.csv)에 행을 추가하세요.`);

  // 세부 결산내역
  const start = u.유형 === "반기" ? opening : carryShown ? carry : 0;
  let bal = start;
  let detail: Detail[] = rows.map((r) => {
    bal += r.amount;
    return { tx_key: r.tx_key, dt_str: r.dt_str, 코드: r.코드, amount: r.amount, desc: r.desc, 세부내역: r.세부내역, 처리: r.처리,
      상계그룹: r.상계그룹, 비고: r.비고, 설명: r.설명, memo: r.memo, 행사출처: r.행사출처, 문제: r.문제,
      구분: r.amount > 0 ? "세입" : "세출", 수입: r.amount > 0 ? r.amount : null, 지출: r.amount < 0 ? -r.amount : null, 잔액: bal, No: 0 };
  });
  if (carryShown) {
    const first = lines.find((l) => l.이월)!;
    detail = [{ tx_key: "", dt_str: rows.length ? rows[0].dt_str : "", 코드: first.코드, amount: carry, desc: "-", 세부내역: first.세부내역,
      처리: "이월", 상계그룹: "", 비고: "", 설명: "", memo: "", 행사출처: "", 문제: "", 구분: "세입", 수입: carry, 지출: null, 잔액: carry, No: 0 }, ...detail];
  }
  detail.forEach((d, i) => (d.No = i + 1));
  const zero = u.유형 === "반기" ? at.filter((c) => c.처리 === "제외").map((c) => ({ dt_str: c.dt_str, amount: c.amount, category: c.category, desc: c.desc })) : [];
  return {
    unit: u, lines, detail, rows, book, warnings, recon, pairs: pairTable(detail), zero,
    totals: { 세입: income, 세출: expense, 잔액: income - expense, 이월: carry, 이월표시: carryShown, 기초잔액: opening,
      상계입금: sum(rows.filter((r) => r.처리 === "상계" && r.amount > 0).map((r) => r.amount)),
      상계출금: -sum(rows.filter((r) => r.처리 === "상계" && r.amount < 0).map((r) => r.amount)) },
  };
}

/** 잘못 결제 후 환불 내역 (짝마다 한 줄) */
export function pairTable(det: Detail[]): PairRow[] {
  const p = det.filter((d) => d.처리 === "상계");
  const groups = new Map<string, Detail[]>();
  for (const d of p) { if (!groups.has(d.상계그룹)) groups.set(d.상계그룹, []); groups.get(d.상계그룹)!.push(d); }
  return [...groups.values()].map((x) => {
    const out = x.find((d) => d.amount < 0), back = x.find((d) => d.amount > 0);
    const pre = /^가승인/.test(x[0].상계그룹);
    const why = [...x.map((d) => d.비고), ...x.map((d) => d.설명)].filter(Boolean);
    return { 짝번호: x[0].상계그룹, 종류: pre ? "카드 가승인·취소 (자동 짝)" : "잘못 결제 후 환불", 결제일: out?.dt_str ?? "", 반환일: back?.dt_str ?? "",
      금액: out ? -out.amount : null, 거래명: out?.desc ?? "", 사유: why.length ? why[0] : pre ? "카드 가승인 후 승인 취소 (자동)" : "",
      No: x.map((d) => d.No).join("·") };
  });
}

export function pairNote(pairs: PairRow[]): string {
  if (!pairs.length) return "";
  const part = (x: PairRow[], nm: string) => (x.length ? `${nm} ${x.length}쌍, 총 ${won(sum(x.map((p) => p.금액 ?? 0)))}원 — 세부 결산내역 No. ${x.map((p) => p.No).join(", ")} 참고` : null);
  const s = [part(pairs.filter((p) => p.종류 === "잘못 결제 후 환불"), "잘못 결제 후 환불"), part(pairs.filter((p) => p.종류 !== "잘못 결제 후 환불"), "카드 가승인·취소")].filter(Boolean);
  return `${s.join(" / ")}. 짝끼리 순액 0원이라 위 세입·세출 합계에는 넣지 않았습니다.`;
}

export interface Settlement { units: Record<string, UnitResult>; book: Book; }

export function settleAll(cls: Cls[], cfg: Config): Settlement {
  let book = makeCodeBook(cfg);
  const units: Record<string, UnitResult> = {};
  const accs = new Set(cls.map((c) => c.account));
  for (const u of unitOrder(cfg)) {
    if (!accs.has(u.통장)) continue;
    const r = settleUnit(cls, u, cfg, book);
    book = r.book;
    units[u.결산단위] = r;
  }
  return { units, book };
}

export function summaryTable(s: Settlement) {
  return Object.values(s.units).map((r) => ({
    결산단위: r.unit.결산단위, 통장: r.unit.통장, 유형: r.unit.유형, 이월: r.unit.유형 === "행사" ? r.totals.이월 : null, 이월표시: r.totals.이월표시,
    세입: r.totals.세입, 세출: r.totals.세출, 잔액: r.totals.잔액, 거래수: r.rows.length, 잔액대사: !r.rows.length ? "거래 없음" : r.recon.ok ? "일치" : "불일치",
    통장잔액: r.recon.통장잔액, 경고: r.warnings.length,
  }));
}

export function newCodesTable(s: Settlement) {
  return s.book.filter((b) => b.신규코드).map((b) => ({ 코드체계: b.코드체계, 구분: b.구분, 대분류코드: b.대분류코드, 중분류코드: b.중분류코드, 코드: b.코드, 항목: b.항목, 비고: b.비고 }));
}
