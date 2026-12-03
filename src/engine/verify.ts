// 검증 — R 07_verify.R: 정답 대조, 환불로 추정, 구분 불가 목록, 원자료 대비, 잘못 결제 후 환불 목록,
// 통장 전체 닫힘 검사, 결산안 경고, 새 학기 점검.
import { readTable } from "./csv";
import { actionLabel, cfgValue, type Config } from "./config";
import { assignKey, isCodeNote, isMetaRow, type Assignment } from "./assign";
import type { Cls } from "./classify";
import type { BankRead, Tx } from "./read";
import { newCodesTable, won, type Settlement } from "./settle";

const sum = (v: number[]) => v.reduce((s, x) => s + x, 0);
const byTime = (a: Tx, b: Tx) => a.t - b.t || a.file_row - b.file_row;

export interface AnswerRow { 결산단위: string; 검사: string; 코드: string; 기대값: string; 근거: string; 산출값: string; 결과: "PASS" | "FAIL" | "SKIP" | ""; }

export function compareAnswers(s: Settlement, keyCsv: string): AnswerRow[] {
  return readTable(keyCsv).map((k) => {
    const out: AnswerRow = { 결산단위: k.결산단위, 검사: k.검사, 코드: k.코드, 기대값: k.기대값, 근거: k.근거, 산출값: "", 결과: "" };
    const r = s.units[k.결산단위];
    if (!r) return { ...out, 산출값: "(결산단위 없음)", 결과: "FAIL" };
    const ls = r.lines.filter((l) => l.코드 === k.코드);
    let v: number | string | null = null;
    switch (k.검사) {
      case "세입합계": v = r.totals.세입; break;
      case "세출합계": v = r.totals.세출; break;
      case "잔액": v = r.totals.잔액; break;
      case "이월": case "이전행사순액": v = r.totals.이월; break;
      case "상계합계": v = r.totals.상계입금; break;
      case "코드금액": v = ls.length ? sum(ls.map((l) => l.금액)) : null; break;
      case "예산대비": v = ls.length ? ls[0].예산대비 : null; break;
      case "비고": v = ls.length ? ls[0].비고 ?? null : null; break;
    }
    out.산출값 = v === null ? "NA" : typeof v === "number" ? Math.round(v).toFixed(0) : v;
    out.결과 = v !== null && out.산출값 === k.기대값 ? "PASS" : "FAIL";
    return out;
  });
}

/** 환불로 추정: 같은 통장, 같은 금액·반대 부호, 결제 뒤 14일 안의 (참가비가 아닌) 입금. 제안만 한다. */
export function offsetCandidates(cls: Cls[], days = 14) {
  const pay = cls.filter((c) => c.처리 === "일반" && c.amount < 0 && ["체크카드결제", "자동이체(기타)"].includes(c.category));
  const inc = cls.filter((c) => c.처리 === "일반" && c.amount > 0 && c.항목 !== "참가비");
  return pay.flatMap((i) => inc.filter((j) => j.account === i.account && j.amount === -i.amount && j.t - i.t >= 0 && j.t - i.t <= days * 864e5)
    .map((j) => ({ 통장: i.account, 출금일시: i.dt_str, 출금내용: i.desc, 금액: -i.amount, 입금일시: j.dt_str, 입금내용: j.desc, 출금키: i.tx_key, 입금키: j.tx_key })));
}

export function unassignedTable(cls: Cls[]) {
  return cls.filter((c) => c.행사출처 === "미지정").map((c) => ({ 통장: c.account, 거래일시: c.dt_str, 금액: c.amount, 거래구분: c.category, desc: c.desc, 항목: c.항목, 처리: actionLabel(c.처리), tx_key: c.tx_key }));
}

export function rawVsSettled(cls: Cls[], s: Settlement) {
  return Object.values(s.units).filter((r) => r.unit.유형 === "반기").map((r) => {
    const at = cls.filter((c) => c.account === r.unit.통장);
    const rawIn = sum(at.filter((c) => c.amount > 0).map((c) => c.amount)), rawOut = -sum(at.filter((c) => c.amount < 0).map((c) => c.amount));
    const t = r.totals;
    return { 결산단위: r.unit.결산단위, 통장입금: rawIn, 세입: t.세입, 입금차이: rawIn - t.세입, 상계입금: t.상계입금, 통장출금: rawOut, 세출: t.세출,
      출금차이: rawOut - t.세출, 상계출금: t.상계출금, 설명됨: rawIn - t.세입 === t.상계입금 && rawOut - t.세출 === t.상계출금 };
  });
}

/** 모든 결산안의 잘못 결제 후 환불 (짝마다 한 줄, 행사 결산안 우선) */
export function allPairs(s: Settlement) {
  let x = Object.values(s.units).flatMap((r) => r.pairs.map((p) => ({ 통장: r.unit.통장, 결산안: r.unit.결산단위, 유형: r.unit.유형, ...p })));
  x = x.map((v, i) => ({ v, i })).sort((a, b) => Number(a.v.유형 !== "행사") - Number(b.v.유형 !== "행사") || a.i - b.i).map((o) => o.v);
  const seen = new Set<string>();
  const ev = x.filter((p) => { const k = `${p.통장}|${p.짝번호}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return ev.map((p, i) => ({ p, i })).sort((a, b) => cmp(a.p.통장, b.p.통장) || cmp(a.p.결제일, b.p.결제일) || a.i - b.i)
    .map(({ p }) => ({ 통장: p.통장, 짝번호: p.짝번호, 종류: p.종류, 결제일: p.결제일, 반환일: p.반환일, 금액: p.금액, 거래명: p.거래명, 사유: p.사유, 행사결산안: p.유형 === "행사" ? p.결산안 : "" }));
}

export function docWarnings(s: Settlement) {
  return Object.values(s.units).flatMap((r) => r.warnings.map((w) => ({ 결산안: r.unit.결산단위, 경고: w })));
}

/** 통장 전체 닫힘: 기초 잔액 + 결산안에 들어간 모든 거래의 순액 = 통장 마지막 잔액 */
export function accountClosure(cls: Cls[], s: Settlement) {
  const res = Object.values(s.units);
  return [...new Set(cls.map((c) => c.account))].map((acc) => {
    const at = cls.filter((c) => c.account === acc).sort(byTime);
    let docs = res.filter((r) => r.unit.통장 === acc && r.unit.유형 === "행사");
    if (!docs.length) docs = res.filter((r) => r.unit.통장 === acc);
    const keys = docs.flatMap((r) => r.rows.map((x) => x.tx_key));
    const ks = new Set(keys);
    const opening = at[0].balance - at[0].amount, closing = at[at.length - 1].balance;
    const inDocs = sum(at.filter((c) => ks.has(c.tx_key)).map((c) => c.amount));
    const outside = at.filter((c) => !ks.has(c.tx_key) && c.amount !== 0);
    const dup = keys.length - ks.size;
    const ok = opening + inDocs === closing && dup === 0 && outside.length === 0;
    return { 통장: acc, 기초잔액: opening, 결산안순액: inDocs, 계산잔액: opening + inDocs, 통장마지막잔액: closing,
      결산안밖금액: closing - opening - inDocs, 결산안밖건수: outside.length, 중복건수: dup, 결과: ok ? "닫힘" : "안 닫힘" };
  });
}

/** 정리 기록 검사 (R check_assignments). 결과: 문제 문장 목록 */
export function checkAssignments(a0: Assignment[], tx: Tx[], cfg: Config): string[] {
  const probs: string[] = [];
  const notes = a0.filter(isCodeNote);
  const units = new Set(cfg.units.map((u) => u.결산단위));
  const badN = notes.filter((n) => !units.has(n.거래일시) || !n.순번);
  if (badN.length)
    probs.push(`코드별 비고 중 결산안 목록에 없는 결산안·코드 ${badN.length}개는 쓰지 않았습니다: ${[...new Set(badN.map((n) => `${n.거래일시} ${n.순번}`))].join(", ")}`);
  const a = a0.filter((x) => !isMetaRow(x));
  if (!a.length) return probs;
  const key = a.map(assignKey);
  const dupd = [...new Set(key.filter((k, i) => key.indexOf(k) !== i))];
  if (dupd.length) probs.push(`같은 거래가 두 번 지정됐습니다: ${dupd.join(", ")}`);
  const txk = new Set(tx.map((x) => x.tx_key));
  const nomatch = key.filter((k) => !txk.has(k));
  if (nomatch.length) probs.push(`거래내역에 없는 지정 ${nomatch.length}건 (일시·금액·순번 확인): ${nomatch.slice(0, 5).join(", ")}`);
  const badAct = [...new Set(a.map((x) => x.처리).filter((v) => !["일반", "상계", "제외"].includes(v)))];
  if (badAct.length) probs.push(`처리 값은 보통·잘못 결제 후 환불·결산에서 빼기 중 하나입니다: ${badAct.join(", ")}`);
  const ev = new Set(cfg.units.filter((u) => u.유형 === "행사").map((u) => `${u.통장} ${u.결산단위}`));
  const bad = [...new Set(a.filter((x) => x.행사 && !ev.has(`${x.통장} ${x.행사}`)).map((x) => `${x.통장} ${x.행사}`))];
  if (bad.length) probs.push(`units.csv 에 없는 행사(통장 확인) — 이 거래들은 구분 불가로 둡니다: ${bad.join(", ")}`);
  const sp = a.filter((x) => x.처리 === "상계");
  if (sp.length) {
    if (sp.some((x) => !x.상계그룹)) probs.push("잘못 결제 후 환불 거래에 환불 짝이 비어 있습니다 (합계에 넣고 경고합니다).");
    const tot = new Map<string, number>();
    for (const x of sp.filter((y) => y.상계그룹)) tot.set(`${x.통장} ${x.상계그룹}`, (tot.get(`${x.통장} ${x.상계그룹}`) ?? 0) + (Number(x.거래금액.replace(/[,\s원]/g, "")) || 0));
    const nz = [...tot.keys()].sort().filter((k) => tot.get(k) !== 0);
    if (nz.length) probs.push(`환불 짝끼리 합이 0원이 아닙니다 (합계에 넣고 경고합니다): ${nz.map((k) => `${k}(${tot.get(k)}원)`).join(", ")}`);
  }
  return probs;
}

export interface SeasonRow { 수준: "문제" | "주의" | "정상"; 점검: string; 내용: string; }

/** 새 학기 점검 (R season_check) */
export function seasonCheck(bank: BankRead, cfg: Config, asg: Assignment[] | null, cls: Cls[] | null, s: Settlement | null): SeasonRow[] {
  const out: SeasonRow[] = [];
  const add = (수준: SeasonRow["수준"], 점검: string, 내용: string) => out.push({ 수준, 점검, 내용 });
  const tx = bank.tx;
  const loaded = [...new Set(tx.map((x) => x.account))];
  for (const f of bank.failed) add("문제", "통장표", `'${f.파일}'를 읽지 못했습니다. ${f.이유.replace(/[\r\n]+/g, " ")}`);
  for (const a of cfg.accounts.filter((x) => !loaded.includes(x.통장)))
    add("주의", "통장표", `${a.통장} 통장(계좌 끝 ${a.계좌끝4자리}) 거래내역이 없어 이 통장 결산안은 만들지 않습니다. 끝자리가 바뀌었다면 학기 설정(오른쪽 위 '더 보기') → 1. 통장(accounts.csv)에서 계좌끝4자리를 고치세요.`);
  if (loaded.length) add("정상", "통장표", `통장표와 맞는 거래내역: ${loaded.map((a) => `${a}(${tx.filter((x) => x.account === a).length}건)`).join(", ")}`);
  if (tx.length) {
    const known = new Set([...cfgValue(cfg, "알려진거래구분", "").split("|"), ...cfg.rules.map((r) => r.거래구분).filter((x) => x !== "*")]);
    const cats = [...new Set(tx.map((x) => x.category))];
    const newc = cats.filter((c) => !known.has(c));
    for (const k of newc)
      add("문제", "거래구분", `처음 보는 거래구분 '${k}' ${tx.filter((x) => x.category === k).length}건 (${[...new Set(tx.filter((x) => x.category === k).map((x) => x.account))].join("·")}). 규칙이 없으니 ② 거래 정리의 '3 한 건씩'에서 행사·항목을 정하세요. (고급) 해마다 나오면 config/rules.csv 에 규칙을 더하고 config/settings.csv 의 알려진거래구분에 넣으세요.`);
    if (!newc.length) add("정상", "거래구분", `거래구분 ${cats.length}종 모두 아는 것`);
    if (cls) {
      const x = cls.filter((c) => c.amount > 0 && !c.rule_id && !c.assigned);
      if (x.length) {
        const cnt = new Map<string, number>();
        for (const c of x) cnt.set(c.category, (cnt.get(c.category) ?? 0) + 1);
        const parts = [...cnt.keys()].sort().map((k) => `${k} ${cnt.get(k)}건`);
        add("주의", "규칙 없는 입금", `규칙에 걸리지 않고 지정도 안 된 입금 ${x.length}건 (${parts.join(", ")}). 참가비·지원금 등은 ② 거래 정리에서 행사·항목을 정하세요 ('1 묶음 확인'부터).`);
      }
    }
    for (const acc of loaded) if (!cfg.units.some((u) => u.통장 === acc)) add("문제", "행사표", `${acc} 통장의 결산안이 학기 설정의 결산안 목록(units.csv)에 하나도 없습니다.`);
    const yrs = [...new Set(tx.map((x) => x.dt_str.slice(0, 4)))];
    const uu = cfg.units.filter((u) => loaded.includes(u.통장));
    const ty = uu.map((u) => /(19|20)[0-9]{2}(?=년)/.exec(u.문서제목)?.[0] ?? "");
    const badt = uu.filter((_, i) => ty[i] && !yrs.includes(ty[i]));
    if (badt.length)
      add("문제", "행사표", `결산안 제목의 연도가 거래 연도(${yrs.join("·")})와 다릅니다: ${uu.map((u, i) => (ty[i] && !yrs.includes(ty[i]) ? `${u.결산단위}(${ty[i]}년)` : null)).filter(Boolean).join(", ")}. 학기 설정(오른쪽 위 '더 보기') → 결산안 목록(units.csv)의 문서제목을 고치세요.`);
    if (cls) {
      const ev = cfg.units.filter((u) => u.유형 === "행사" && loaded.includes(u.통장));
      const used = new Set(cls.map((c) => c.행사));
      const empty = ev.filter((u) => !used.has(u.결산단위)).map((u) => u.결산단위);
      if (empty.length) add("주의", "행사표", `거래가 하나도 지정되지 않은 행사: ${empty.join(", ")}. 아직 지정 전이면 괜찮습니다. 열리지 않은 행사라면 학기 설정의 결산안 목록(units.csv)에서 지우세요.`);
      if (!empty.length && !badt.length) add("정상", "행사표", `행사 ${ev.length}개 모두 거래가 있음`);
    }
    if (asg) for (const p of checkAssignments(asg, tx, cfg)) add("문제", "지정 파일", p);
    if (s) {
      const nc = newCodesTable(s);
      if (nc.length) add("주의", "예산·코드표", `예산표에 없는 항목이 지정돼 임시 코드를 붙였습니다: ${nc.map((n) => `${n.코드체계} '${n.항목}'→${n.코드}`).join(", ")}. 맞는 항목이면 '학기 설정'의 예산·코드표에 행을 추가하고, 오타면 ② 거래 정리에서 항목을 고치세요.`);
      else add("정상", "예산·코드표", "지정한 항목이 모두 코드표에 있음");
    }
    if (cls) {
      const pb = cls.filter((c) => c.문제);
      for (const msg of [...new Set(pb.map((c) => c.문제))])
        add("문제", "분류", `${msg} — ${pb.filter((c) => c.문제 === msg).length}건. ② 거래 정리의 '3 한 건씩'(모든 거래 → 찾기)에서 그 거래의 처리·환불 짝·행사를 고치세요.`);
      const un = cls.filter((c) => c.행사출처 === "미지정");
      if (un.length) add("문제", "구분 불가", `행사를 정하지 못한 거래(구분 불가) ${un.length}건(${won(sum(un.map((c) => c.amount)))}원). ② 거래 정리에서 보기 '구분 불가'를 고른 뒤 행사·항목을 정하세요.`);
    }
    if (s && cls && Object.keys(s.units).length) {
      for (const c of accountClosure(cls, s)) {
        if (c.결과 === "닫힘") add("정상", "통장 닫힘", `${c.통장}: 기초 ${won(c.기초잔액)}원 + 결산안 순액 ${won(c.결산안순액)}원 = 통장 마지막 잔액 ${won(c.통장마지막잔액)}원`);
        else add("문제", "통장 닫힘", `${c.통장}: 어느 결산안에도 안 들어간 거래 ${c.결산안밖건수}건, ${won(c.결산안밖금액)}원${c.중복건수 ? `, 두 결산안에 들어간 거래 ${c.중복건수}건` : ""}. 구분 불가 거래에 행사를 정하세요.`);
      }
    }
  }
  const lv = { 문제: 0, 주의: 1, 정상: 2 };
  return out.map((r, i) => ({ r, i })).sort((a, b) => lv[a.r.수준] - lv[b.r.수준] || a.i - b.i).map((o) => o.r);
}
