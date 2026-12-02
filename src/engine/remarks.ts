// 비고 자동 생성 — R 08_remarks.R. 생성형 AI 없이 규칙으로.
//   요약표 비고: 금액 나열(이자·캐시백) / "학생07 외 62명" / 품목을 금액 큰 순으로 " + " 연결
//   세부 결산내역 비고: 품목 > 설명 > 메모, 짝 줄은 "짝 S1 · 사유", 문제는 "※ …"
import { cfgValue, type Config } from "./config";
import { codeNotes, type Assignment } from "./assign";
import type { Cls } from "./classify";
import { won, type Settlement } from "./settle";

const PERSON_CATEGORIES = ["일반입금", "일반이체"];
const CHECK_TEXT = "용도 확인 필요";
const sum = (v: number[]) => v.reduce((s, x) => s + x, 0);

export const needsCheck = (x: Pick<Cls, "설명" | "a_확인완료">) => x.설명.includes(CHECK_TEXT) && x.a_확인완료 !== "Y";

function parseKv(s: string): [string, string][] {
  if (!s) return [];
  return s.split(";").map((p) => { const [k, v] = p.split("="); return [k.trim(), (v ?? "").trim()] as [string, string]; });
}
export function cleanItemNote(v: string, cfg: Config): string {
  const bad = cfgValue(cfg, "품목무효_문구", "").split("|");
  return bad.includes(v.trim()) ? "" : v;
}
const personKey = (d: string) => d.replace(/^토스 +/, "").replace(/ *[(].*[)]$/, "").replace(/\s/g, "").toUpperCase();

function lineRemark(g0: Cls[], cfg: Config): string {
  const listing = parseKv(cfgValue(cfg, "비고_금액나열", ""));
  const names = listing.map((l) => l[0]);
  const g = g0.map((x, i) => ({ x, i })).sort((a, b) => a.x.t - b.x.t || a.x.file_row - b.x.file_row || a.i - b.i).map((o) => o.x);
  let out: string;
  if (g.length && g.every((x) => names.includes(x.항목))) {
    const items = new Set(g.map((x) => x.항목));
    out = listing.filter(([k]) => items.has(k)).map(([k, lab]) => `${lab} : ${g.filter((x) => x.항목 === k).map((x) => Math.abs(x.amount)).join("+")}`).join(" / ");
  } else if (g.length >= 2 && g.every((x) => PERSON_CATEGORIES.includes(x.category))) {
    const n = new Set(g.map((x) => personKey(x.desc))).size;
    out = n >= 2 ? `${g[0].desc} 외 ${n - 1}명` : `${g[0].desc} (${g.length}건)`;
  } else {
    const o = g.map((x, i) => ({ x, i })).sort((a, b) => Math.abs(b.x.amount) - Math.abs(a.x.amount) || a.i - b.i).map((v) => v.x);
    const notes = [...new Set(o.map((x) => cleanItemNote(x.비고, cfg)).filter(Boolean))];
    if (notes.length) out = notes.join(" + ");
    else if (g.every((x) => x.rule_id) && !g.some((x) => x.assigned)) out = [...new Set(g.map((x) => x.desc))].join(" + ");
    else out = "";
  }
  if (g.some(needsCheck)) out = `${out} (용도 확인 필요)`.trim();
  return out;
}

export function addRemarks(s: Settlement, cfg: Config): Settlement {
  for (const r of Object.values(s.units)) {
    const g = r.rows.filter((x) => x.처리 === "일반");
    for (const l of r.lines) {
      if (l.이월) { l.비고 = r.unit.유형 === "행사" ? "앞 행사들의 순액 합" : ""; continue; }
      const k = `${l.구분}|${l.코드}|${l.세부내역}`;
      l.비고 = lineRemark(g.filter((x) => `${x.구분}|${x.코드}|${x.세부내역}` === k), cfg);
    }
    for (const d of r.detail) {
      const note = cleanItemNote(d.비고, cfg);
      let t = note || d.설명 || d.memo;
      if (d.처리 === "상계") t = `짝 ${d.상계그룹} · ${t || (/^가승인/.test(d.상계그룹) ? "카드 가승인 자동 짝" : "사유 미기재")}`;
      if (d.문제) t = `${t} ※ ${d.문제}`.trim();
      if (d.처리 === "이월") t = "";
      d.비고표시 = t;
    }
    const rr = r.rows;
    const flags = rr.filter(needsCheck);
    if (flags.length)
      r.warnings.push(`용도 확인이 필요한 거래 ${flags.length}건(${won(sum(flags.map((x) => Math.abs(x.amount))))}원)이 있습니다. 확인한 뒤 ② 거래 정리에서 비고에 내용을 적고 '용도 확인 … 모두 확인완료' 버튼을 누르세요.`);
    const pat = cfgValue(cfg, "비고필수_항목패턴", "기타|잡비");
    const vague = rr.filter((x) => x.처리 === "일반" && pat && new RegExp(pat).test(x.항목) && !cleanItemNote(x.비고, cfg));
    if (vague.length)
      r.warnings.push(`'${[...new Set(vague.map((x) => x.항목))].join("·")}' 같은 항목인데 무엇을 샀는지(비고)가 비어 있는 거래가 ${vague.length}건(${won(sum(vague.map((x) => Math.abs(x.amount))))}원) 있습니다. 비고에 품목을 적으세요.`);
    const dn = rr.filter((x) => x.a_확인완료 === "Y" && !cleanItemNote(x.비고, cfg));
    if (dn.length) r.warnings.push(`'확인완료'로 표시했지만 비고(확인한 내용)가 비어 있는 거래가 ${dn.length}건 있습니다.`);
  }
  return s;
}

/** 손으로 고친 코드별 비고를 덮어쓴다 (자동비고 = 자동으로 만든 것) */
export function applyCodeNotes(s: Settlement, asg: Assignment[]): Settlement {
  const notes = codeNotes(asg);
  for (const r of Object.values(s.units)) {
    const n = notes.filter((x) => x.결산단위 === r.unit.결산단위);
    for (const l of r.lines) {
      l.자동비고 = l.비고;
      const m = l.코드 ? n.find((x) => x.코드 === l.코드) : undefined;
      l.비고고침 = !!m;
      if (m) l.비고 = m.비고;
    }
  }
  return s;
}

/** 세부 결산내역의 40자 넘는 비고 → '주1' + 표 아래 주석 */
export function detailNoteRefs(x: string[], max = 40): { text: string[]; notes: string[] } {
  const pre = x.map((s) => /^짝 [^ ]+ · /.exec(s)?.[0] ?? "");
  const body = x.map((s, i) => s.slice(pre[i].length));
  const u: string[] = [];
  const text = x.map((s, i) => {
    if ([...body[i]].length <= max) return s;
    let k = u.indexOf(body[i]);
    if (k < 0) { u.push(body[i]); k = u.length - 1; }
    return `${pre[i]}주${k + 1}`;
  });
  return { text, notes: u.map((b, i) => `주${i + 1}) ${b}`) };
}
