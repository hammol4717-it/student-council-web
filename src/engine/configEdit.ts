// 학기 설정 고치기 — R 01_config.R validate_config, 11_app.R add_event_cfg 와 같은 규칙.
// 기준표는 CSV 글자로 저장한다 (R 버전 config/ 와 같은 파일이라 그대로 옮겨 쓸 수 있다).
import { CONFIG_FILES, loadConfig, type Config, type Row } from "./config";

export const CONFIG_SCHEMA: Record<(typeof CONFIG_FILES)[number], string[]> = {
  accounts: ["통장", "계좌끝4자리", "파일이름", "설명"],
  settings: ["키", "값", "설명"],
  units: ["결산단위", "통장", "유형", "순서", "코드체계", "문서제목", "출력파일", "이월행표시", "이월항목"],
  codes: ["코드체계", "구분", "대분류코드", "대분류명", "중분류코드", "중분류명", "코드", "항목", "세부내역", "비목", "예산액", "비고"],
  rules: ["우선순위", "통장", "거래구분", "부호", "금액", "내용패턴", "처리", "항목", "자동귀속", "설명"],
  anon_exclude: ["패턴", "방식", "종류", "설명"],
  anon_replace: ["패턴", "바꿀값", "설명"],
  items_standard: ["항목", "구분", "설명", "예시"],
};
const ACTION_SAVE: Record<string, string> = { 일반: "보통", 제외: "결산에서 빼기", 가승인: "가승인" };

/** 표 → CSV 글자 (UTF-8 BOM, R write_csv_bom 과 같은 모양) */
export function tableToCsv(name: (typeof CONFIG_FILES)[number], rows: Row[]): string {
  const cols = CONFIG_SCHEMA[name];
  const q = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const body = rows.map((r) => cols.map((c) => q(name === "rules" && c === "처리" ? ACTION_SAVE[r[c]] ?? r[c] ?? "" : r[c] ?? "")).join(","));
  return "﻿" + [cols.join(","), ...body].join("\n") + "\n";
}
export function configToFiles(cfg: Config): Record<string, string> {
  return Object.fromEntries(CONFIG_FILES.map((n) => [`${n}.csv`, tableToCsv(n, cfg[n])]));
}

const isInt = (s: string) => /^-?\d+$/.test(s);
/** 기준표 검사 (R validate_config). 결과: 고칠 문장 목록 */
export function validateConfig(cfg: Config): string[] {
  const p: string[] = [];
  const a = cfg.accounts, u = cfg.units, cd = cfg.codes, r = cfg.rules;
  const dup = (v: string[]) => [...new Set(v.filter((x, i) => v.indexOf(x) !== i))];
  if (dup(a.map((x) => x.통장)).length) p.push("통장: 통장 이름이 겹칩니다.");
  const bad4 = a.filter((x) => !/^[0-9]{4}$/.test(x.계좌끝4자리));
  if (bad4.length) p.push(`통장: 계좌 끝 4자리는 숫자 4자리여야 합니다 (${bad4.map((x) => x.통장 || "이름 없음").join(", ")}).`);
  if (dup(u.map((x) => x.결산단위)).length) p.push(`결산안 목록: 이름이 겹칩니다 (${dup(u.map((x) => x.결산단위)).join(", ")}).`);
  const accs = new Set(a.map((x) => x.통장));
  const badAcc = [...new Set(u.filter((x) => !accs.has(x.통장)).map((x) => x.통장))];
  if (badAcc.length) p.push(`결산안 목록: 통장 목록에 없는 통장 (${badAcc.join(", ")}).`);
  if (u.some((x) => !["반기", "행사"].includes(x.유형))) p.push("결산안 목록: 유형은 '반기' 또는 '행사'만 씁니다.");
  if (u.some((x) => !["Y", "N"].includes(x.이월행표시))) p.push("결산안 목록: 이월 줄 표시는 Y 또는 N 입니다.");
  for (const acc of accs) {
    const o = u.filter((x) => x.통장 === acc && x.유형 === "행사").map((x) => x.순서);
    if (o.some((x) => !isInt(x)) || dup(o).length) p.push(`결산안 목록: ${acc} 통장 행사의 순서가 비었거나 겹칩니다.`);
  }
  const datePat = /(19|20)[0-9]{2}[.-][01]?[0-9][.-][0-3]?[0-9]/;
  for (const [nm, t] of [["결산안 목록", u], ["예산·코드표", cd], ["분류 규칙", r]] as const)
    if (t.some((x) => Object.values(x).some((v) => datePat.test(v)))) p.push(`${nm}에 날짜가 들어 있습니다. 행사 날짜는 기준표에 두지 않습니다 (해마다 바뀜).`);
  if (cd.length) {
    if (cd.some((x) => !["세입", "세출"].includes(x.구분))) p.push("예산·코드표: 구분은 '세입' 또는 '세출'입니다.");
    const badCode = cd.filter((x) => !/^[0-9]{3}$/.test(x.코드)).length;
    if (badCode) p.push(`예산·코드표: 코드는 숫자 3자리입니다 (${badCode}줄).`);
    const keyDup = dup(cd.map((x) => `${x.코드체계} ${x.항목}`));
    if (keyDup.length) p.push(`예산·코드표: 같은 코드체계 안에 항목이 겹칩니다: ${keyDup.join(", ")}`);
    const sys = new Set(cd.map((x) => x.코드체계));
    const badSys = [...new Set(u.filter((x) => !sys.has(x.코드체계)).map((x) => x.코드체계))];
    if (badSys.length) p.push(`결산안 목록: 예산·코드표에 없는 코드체계 (${badSys.join(", ")}).`);
    if (cd.some((x) => x.예산액 && !/^[0-9]+$/.test(x.예산액))) p.push("예산·코드표: 예산액은 쉼표 없는 정수(원)로 적습니다.");
    const sig = new Map<string, Set<string>>(), bud = new Map<string, number>();
    for (const x of cd) {
      const k = `${x.코드체계} ${x.코드}`;
      if (!sig.has(k)) sig.set(k, new Set());
      sig.get(k)!.add(`${x.구분} ${x.대분류코드} ${x.중분류코드}`);
      if (x.예산액) bud.set(k, (bud.get(k) ?? 0) + 1);
    }
    const inc = [...sig].filter(([, s]) => s.size > 1).map(([k]) => k);
    if (inc.length) p.push(`예산·코드표: 같은 코드인데 구분·대분류·중분류가 다릅니다: ${inc.join(", ")}`);
    const b2 = [...bud].filter(([, n]) => n > 1).map(([k]) => k);
    if (b2.length) p.push(`예산·코드표: 한 코드의 예산액은 한 줄에만 적습니다: ${b2.join(", ")}`);
    const first = cd.filter((x) => x.코드 && x.코드[0] !== x.대분류코드[0]).map((x) => `${x.코드체계} ${x.코드}`);
    if (first.length) p.push(`예산·코드표: 코드의 첫 자리가 대분류와 다릅니다: ${[...new Set(first)].join(", ")}`);
    const ci = u.filter((x) => x.이월항목 && !cd.some((c) => c.코드체계 === x.코드체계 && c.항목 === x.이월항목));
    if (ci.length) p.push(`결산안 목록: 이월 항목이 예산·코드표에 없습니다: ${ci.map((x) => `${x.결산단위} ${x.이월항목}`).join(", ")}`);
  }
  if (r.some((x) => !["+", "-", "*"].includes(x.부호))) p.push("분류 규칙: 부호는 +, -, * 중 하나입니다.");
  if (r.some((x) => !(x.금액 === "*" || /^[0-9]+$/.test(x.금액)))) p.push("분류 규칙: 금액은 * 또는 정수입니다.");
  if (r.some((x) => !["일반", "제외", "가승인"].includes(x.처리))) p.push("분류 규칙: 처리는 보통, 결산에서 빼기, 가승인 중 하나입니다.");
  if (r.some((x) => !["Y", "N"].includes(x.자동귀속))) p.push("분류 규칙: 자동귀속은 Y 또는 N 입니다.");
  const pr = r.map((x) => x.우선순위);
  if (pr.some((x) => !isInt(x)) || dup(pr).length) p.push("분류 규칙: 우선순위가 비었거나 겹칩니다.");
  const badRe = r.filter((x) => { try { if (x.내용패턴) new RegExp(x.내용패턴); return false; } catch { return true; } });
  if (badRe.length) p.push(`분류 규칙: 내용 패턴이 잘못된 정규식입니다 (${badRe.map((x) => x.내용패턴).join(", ")}).`);
  const it = cfg.items_standard;
  if (dup(it.map((x) => x.항목)).length) p.push("표준 항목표: 항목 이름이 겹칩니다.");
  return p;
}

/** 새 행사 더하기 (R add_event_cfg): 결산안 목록에 한 줄, 예산·코드표에 표준 항목으로 코드 */
export function addEvent(cfg: Config, name: string, acc: string): Config {
  const u = cfg.units, ev = u.filter((x) => x.통장 === acc && x.유형 === "행사");
  const last = ev.length ? ev.reduce((a, b) => (Number(b.순서) > Number(a.순서) ? b : a)) : null;
  const yr = u.map((x) => /(19|20)[0-9]{2}년/.exec(x.문서제목)?.[0]).find(Boolean) ?? "";
  const carry = last ? last.이월행표시 : "N";
  const carryItem = carry === "Y" ? last?.이월항목 || "이월금" : "";
  const nu: Row = { 결산단위: name, 통장: acc, 유형: "행사", 순서: String(ev.length ? Math.max(...ev.map((x) => Number(x.순서))) + 1 : 1), 코드체계: name,
    문서제목: `${yr} ${name} 세입·세출 결산안`.trim(), 출력파일: `event_added_${u.length + 1}`, 이월행표시: carry, 이월항목: carryItem };
  const std = cfg.items_standard;
  const inc = std.length ? std.filter((x) => x.구분 === "세입").map((x) => x.항목) : ["참가비"];
  const out = std.length ? std.filter((x) => x.구분 === "세출").map((x) => x.항목) : ["식비", "식품비", "교통비", "물품비", "기타비"];
  const row = (gb: string, big: string, bign: string, mid: string, midn: string, code: string, item: string): Row =>
    ({ 코드체계: name, 구분: gb, 대분류코드: big, 대분류명: bign, 중분류코드: mid, 중분류명: midn, 코드: code, 항목: item, 세부내역: item, 비목: gb === "세출" ? item : "", 예산액: "", 비고: "" });
  const rows: Row[] = [];
  if (carryItem) rows.push(row("세입", "100", "이월금", "110", "이월금", "111", carryItem));
  inc.forEach((it, k) => rows.push(row("세입", "200", "사업 수익금", "210", name, String(210 + k + 1), it)));
  rows.push(row("세입", "300", "기타수익", "310", "이자·캐시백", "311", "예금이자"), row("세입", "300", "기타수익", "310", "이자·캐시백", "311", "캐시백"));
  out.forEach((it, k) => rows.push(row("세출", "400", "비정기사업비", "410", name, String(410 + k + 1), it)));
  return { ...cfg, units: [...u, nu], codes: [...cfg.codes, ...rows] };
}

/** 결산안 제목의 연도를 바꾼다 ("2026년" → "2027년") */
export function setTitleYear(cfg: Config, year: string): Config {
  return { ...cfg, units: cfg.units.map((x) => ({ ...x, 문서제목: x.문서제목.replace(/(19|20)[0-9]{2}(?=년)/, year) })) };
}
/** 바뀐 계좌 끝자리 등록 */
export function setAccountLast4(cfg: Config, acc: string, last4: string): Config {
  return { ...cfg, accounts: cfg.accounts.map((x) => (x.통장 === acc ? { ...x, 계좌끝4자리: last4 } : x)) };
}
export const reloadConfig = (files: Record<string, string>) => loadConfig(files);
