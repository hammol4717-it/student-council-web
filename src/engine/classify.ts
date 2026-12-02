// 거래 분류 — R 05_classify.R. 규칙 → 지정 → 짝 검사 → 가승인 자동 짝 → 행사 귀속 → 짝은 같은 행사로.
import { cfgValue, normalizeAction, type Config, type Row } from "./config";
import { assignKey, isCodeNote, type Assignment } from "./assign";
import type { Tx } from "./read";

export interface Cls extends Tx {
  a_행사: string;
  a_항목: string;
  a_처리: string;
  a_상계그룹: string;
  a_확인완료: string;
  a_비고: string;
  a_설명: string;
  assigned: boolean;
  문제: string;
  a_행사_원문: string;
  rule_id: string;
  r_처리: string;
  r_항목: string;
  r_자동귀속: string;
  처리: string;
  상계그룹: string;
  항목: string;
  비고: string;
  설명: string;
  행사: string;
  행사출처: string;
}
export interface Classified {
  cls: Cls[];
  preauthUnpaired: string[];
}

export const addProblem = (cur: string, msg: string) => (cur ? `${cur} / ${msg}` : msg);
export const fmtInt = (x: number) => Math.round(x).toLocaleString("en-US");

function ruleMatch(r: Row, x: Tx): boolean {
  if (r.통장 !== "*" && x.account !== r.통장) return false;
  if (r.거래구분 !== "*" && x.category !== r.거래구분) return false;
  if (r.부호 === "+" && !(x.amount > 0)) return false;
  if (r.부호 === "-" && !(x.amount < 0)) return false;
  if (r.금액 !== "*" && Math.abs(x.amount) !== Number(r.금액)) return false;
  if (r.내용패턴 && !new RegExp(r.내용패턴).test(x.desc)) return false;
  return true;
}

/** 시간순 비교 (같은 시각은 파일 행 순서) */
const byTime = (a: Tx, b: Tx) => a.t - b.t || a.file_row - b.file_row;

export function classify(tx: Tx[], asg: Assignment[], cfg: Config): Classified {
  const amap = new Map<string, Assignment>();
  for (const a of asg) if (!isCodeNote(a)) { const k = assignKey(a); if (!amap.has(k)) amap.set(k, a); }
  const evUnits = new Set(cfg.units.filter((u) => u.유형 === "행사").map((u) => `${u.통장} ${u.결산단위}`));
  const rules = [...cfg.rules].sort((a, b) => Number(a.우선순위) - Number(b.우선순위));

  const cls: Cls[] = tx.map((x) => {
    const a = amap.get(x.tx_key);
    const c = {
      ...x,
      a_행사: a?.행사 ?? "", a_항목: a?.항목 ?? "", a_처리: a ? normalizeAction(a.처리) : "", a_상계그룹: a?.상계그룹 ?? "",
      a_확인완료: a?.확인완료 ?? "", a_비고: a?.비고 ?? "", a_설명: a?.설명 ?? "", assigned: !!a, 문제: "",
    } as Cls;
    c.a_행사_원문 = c.a_행사;
    if (c.a_행사 && !evUnits.has(`${c.account} ${c.a_행사}`)) {
      c.문제 = `units.csv 에 없는 행사 '${c.a_행사}' → 구분 불가로 둠`;
      c.a_행사 = "";
    }
    const r = rules.find((rr) => ruleMatch(rr, c));
    c.rule_id = r ? r.우선순위 : "";
    c.r_처리 = r ? r.처리 : "";
    c.r_항목 = r ? r.항목 : "";
    c.r_자동귀속 = r ? r.자동귀속 : "N";
    c.처리 = c.assigned && c.a_처리 ? c.a_처리 : c.r_처리 || "일반";
    c.상계그룹 = c.a_상계그룹;
    if (c.처리 === "제외" && c.amount !== 0) {
      c.문제 = addProblem(c.문제, "0원이 아닌데 '결산에서 빼기'로 표시됨 → 합계에 넣음");
      c.처리 = "일반";
    }
    return c;
  });

  // 사람이 표시한 잘못 결제 후 환불의 짝 검사
  const pi = cls.filter((c) => c.처리 === "상계");
  if (pi.length) {
    const g = (c: Cls) => `${c.account} ${c.상계그룹}`;
    const n = new Map<string, number>(), s = new Map<string, number>();
    for (const c of pi) { n.set(g(c), (n.get(g(c)) ?? 0) + 1); s.set(g(c), (s.get(g(c)) ?? 0) + c.amount); }
    for (const c of pi) {
      const why = !c.상계그룹 ? "환불 짝이 비어 있음"
        : n.get(g(c))! < 2 ? "짝이 한 줄뿐 (반환 또는 결제가 없음)"
        : s.get(g(c)) !== 0 ? `짝끼리 합이 0원이 아님 (${fmtInt(s.get(g(c))!)}원)` : "";
      if (why) {
        c.문제 = addProblem(c.문제, `잘못 결제 후 환불 짝이 맞지 않음: ${why} → 합계에 넣음`);
        c.처리 = "일반";
      }
    }
  }

  // 카드 가승인: 같은 통장·같은 금액·반대 부호, 72시간 안의 쌍을 시간순으로 짝짓기
  const pre = cls.filter((c) => c.처리 === "가승인");
  pre.forEach((c) => (c.상계그룹 = ""));
  const used = new Set<Cls>();
  let gno = 0;
  for (const c of pre.filter((p) => p.amount < 0)) {
    const j = pre.find((d) => !used.has(d) && d.account === c.account && d.amount === -c.amount && d.t - c.t >= 0 && d.t - c.t <= 72 * 3600e3);
    if (j) {
      gno++;
      used.add(c); used.add(j);
      c.처리 = j.처리 = "상계";
      c.상계그룹 = j.상계그룹 = `가승인-${gno}`;
    }
  }
  const unpaired = cls.filter((c) => c.처리 === "가승인");
  for (const c of unpaired) {
    c.처리 = "일반";
    c.문제 = addProblem(c.문제, "짝(취소)이 없는 카드 가승인 → 합계에 넣음");
  }

  for (const c of cls) {
    c.항목 = c.처리 === "일반" ? c.a_항목 || c.r_항목 : c.a_항목 || "";
    c.비고 = c.a_비고;
    c.설명 = c.a_설명;
  }
  assignEvents(cls, Number(cfgValue(cfg, "캐시백_결제연결_초", "5")));
  alignPairEvents(cls);
  return { cls, preauthUnpaired: unpaired.map((c) => c.tx_key) };
}

// 행사 귀속: 지정 > 캐시백(결제 뒤 N초 안) > 같거나 이후의 첫 지정 행사 > 마지막 지정 행사 > 미지정
function assignEvents(cls: Cls[], cashbackSec: number) {
  for (const c of cls) {
    c.행사 = c.a_행사;
    c.행사출처 = c.행사 ? "지정" : "";
  }
  const auto = (c: Cls) => !c.행사 && c.처리 !== "제외" && (c.r_자동귀속 === "Y" || c.처리 === "상계");
  for (const acc of [...new Set(cls.map((c) => c.account))]) {
    const ord = cls.filter((c) => c.account === acc).sort(byTime);
    const pos = new Map(ord.map((c, i) => [c, i]));
    const anchors = ord.filter((c) => c.a_행사);
    const pays = ord.filter((c) => c.category === "체크카드결제" && c.amount < 0 && c.a_행사);
    for (const c of ord.filter(auto)) {
      if (c.항목 === "캐시백" || c.category === "캐시백") {
        const near = pays.filter((p) => c.t - p.t >= 0 && c.t - p.t <= cashbackSec * 1000 && pos.get(p)! < pos.get(c)!);
        if (near.length) {
          c.행사 = near[near.length - 1].a_행사;
          c.행사출처 = "자동(캐시백-결제)";
          continue;
        }
      }
      const later = anchors.find((a) => a.t >= c.t);
      if (later) {
        c.행사 = later.a_행사;
        c.행사출처 = "자동(다음 지정 행사)";
      } else if (anchors.length) {
        c.행사 = anchors[anchors.length - 1].a_행사;
        c.행사출처 = "자동(마지막 지정 행사)";
      }
    }
  }
  for (const c of cls) if (!c.행사출처) c.행사출처 = c.처리 === "제외" ? "제외" : "미지정";
}

// 짝 두 줄은 같은 행사로 (사람이 한쪽만 정했으면 그 행사, 아니면 먼저 줄의 행사)
function alignPairEvents(cls: Cls[]) {
  const idx = cls.filter((c) => c.처리 === "상계" && c.상계그룹);
  for (const g of [...new Set(idx.map((c) => `${c.account} ${c.상계그룹}`))]) {
    const m = idx.filter((c) => `${c.account} ${c.상계그룹}` === g).sort(byTime);
    const human = [...new Set(m.map((c) => c.a_행사).filter(Boolean))];
    const target = human.length === 1 ? human[0] : m[0].행사;
    if (human.length > 1)
      for (const c of m) c.문제 = addProblem(c.문제, `짝 두 줄이 서로 다른 행사(${human.join(", ")})로 지정됨 → '${target}'로 맞춤`);
    for (const c of m.filter((x) => x.행사 !== target)) {
      c.행사 = target;
      c.행사출처 = target ? "자동(짝과 같은 행사)" : "미지정";
    }
  }
}
