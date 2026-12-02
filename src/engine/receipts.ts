// 영수증 사진으로 지출 정하기 — R 12_receipts.R (parse_receipt_text, match_receipts, apply_receipts, guess_item).
// 사진 → 글자(OCR)는 브라우저의 tesseract.js 가 하고(src/lib/ocr.ts), 여기서는 글자 → 금액·날짜·가게·품목,
// 그리고 영수증 ↔ 통장 거래 맞추기를 한다. 하나로 정해질 때만 '맞음' (잘못 맞추지 않는 것이 우선).
import type { Config } from "./config";
import type { Cls } from "./classify";
import { applyPatch, type Assignment } from "./assign";
import { won } from "./settle";

export interface Receipt {
  사진: string; 행사: string; 금액: number | null; 날짜: string; 시각: string; 가게: string; 품목: string;
  읽기: string; 고침: string; 다른금액: string; 사진시각: string;
}
export interface Matched extends Receipt { 거래키: string; 결과: string; 후보: number; 거래: string; }

const TOTAL_WORDS = ["받을금액", "결제금액", "총결제금액", "합계", "총액", "합계금액", "판매총액", "청구금액", "승인금액",
  "카드승인", "카드결제", "신용카드", "신용승인", "요금", "총구매액", "결제액", "카드금액"];
const SKIP_RE = /사업자|TEL|전화|카드번호|승인번호|차량번호|대표|주소|가맹점번호|단말기|No[.]/i;
const TOTAL_RE = new RegExp(TOTAL_WORDS.join("|"));
const NOT_ITEM_RE = new RegExp(["과세", "부가", "면세", "공급가", "할인", ...TOTAL_WORDS].join("|"));
const nospace = (x: string) => x.replace(/\s+/g, "");
const hangulN = (x: string) => (x.match(/[가-힣]/g) ?? []).length;

export function fixDigits(x: string): string {
  for (let k = 0; k < 2; k++) {
    x = x.replace(/(?<=[0-9,.])[Oo](?=[0-9,.]|$)/g, "0");
    x = x.replace(/(?<=[0-9,.])[lI|](?=[0-9,.]|$)/g, "1");
    x = x.replace(/(?<=[0-9])[Oo]|[Oo](?=[0-9]{2})/g, "0");
  }
  return x;
}

/** 한 줄의 금액들 (날짜·시각·전화번호처럼 보이는 숫자는 뺌) */
export function lineAmounts(s0: string): number[] {
  let s = fixDigits(s0);
  s = s.replace(/(19|20)?[0-9]{2}[-./년][ ]?[0-9]{1,2}[-./월][ ]?[0-9]{1,2}일?/g, " ");
  s = s.replace(/[0-9]{1,2}:[0-9]{2}(:[0-9]{2})?/g, " ");
  s = s.replace(/[0-9*]+-[0-9*-]+/g, " ");
  const m = s.match(/(?<![0-9.,])[0-9]{1,3}([,.][0-9]{3})+(?![0-9])|(?<![0-9.,])[0-9]{3,7}(?![0-9.,])/g) ?? [];
  return m.map((x) => Number(x.replace(/[,.]/g, ""))).filter((v) => v >= 100 && v < 1e8);
}

const CONFUSE: Record<string, string[]> = { "1": ["4", "7"], "4": ["1"], "7": ["1"], "3": ["8"], "8": ["3", "6", "0"], "6": ["8", "5"], "5": ["6"], "0": ["8"] };
/** OCR 이 자주 헷갈리는 숫자 하나를 바꾼 값들 */
export function digitVariants(v: number | null): number[] {
  if (v === null || Number.isNaN(v)) return [];
  const s = String(v), out: string[] = [];
  for (let i = 0; i < s.length; i++) for (const r of CONFUSE[s[i]] ?? []) out.push(s.slice(0, i) + r + s.slice(i + 1));
  return [...new Set(out.filter((x) => !x.startsWith("0")).map(Number).filter((n) => n >= 100))];
}
const firstCell = (x: string) => x.trim().replace(/^[^가-힣A-Za-z0-9]+/, "").replace(/\s{2,}.*$/, "").trim();

export interface Parsed { 금액: number | null; 다른금액: number[]; 날짜: string; 시각: string; 가게: string; 품목: string; 확실: boolean; }

/** 영수증 글자 → 합계 금액·날짜·시각·가게·품목 (R parse_receipt_text) */
export function parseReceiptText(text: string, yearHint?: number): Parsed {
  const out: Parsed = { 금액: null, 다른금액: [], 날짜: "", 시각: "", 가게: "", 품목: "", 확실: false };
  if (!text) return out;
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const ns = lines.map(nospace);
  const skip = ns.map((x) => SKIP_RE.test(x));
  const isTotal = ns.map((x, i) => TOTAL_RE.test(x) && !skip[i]);
  const tot = lines.filter((_, i) => isTotal[i]).flatMap(lineAmounts);
  if (tot.length) {
    const cnt = new Map<number, number>(); tot.forEach((v) => cnt.set(v, (cnt.get(v) ?? 0) + 1));
    const mx = Math.max(...cnt.values());
    out.금액 = Math.max(...[...cnt.entries()].filter(([, n]) => n === mx).map(([v]) => v));
    out.확실 = true;
  } else {
    const allv = lines.filter((_, i) => !skip[i]).flatMap(lineAmounts);
    if (allv.length) out.금액 = Math.max(...allv);
  }
  const vat = lines.filter((_, i) => /부가/.test(ns[i])).flatMap(lineAmounts);
  const base = lines.filter((_, i) => /과세|공급가/.test(ns[i])).flatMap(lineAmounts);
  const sums = vat.flatMap((a) => base.map((b) => a + b));
  if (!out.확실 && out.금액 !== null && sums.includes(out.금액)) out.확실 = true;

  // 날짜·시각: 택시는 '하차' 줄, 아니면 처음 나온 날짜
  const dl = lines.map(fixDigits);
  const pat = /(?<![0-9])((?:19|20)[0-9]{2}|[0-9]{2})[ ]?[-./년][ ]?([0-9]{1,2})[ ]?[-./월][ ]?([0-9]{1,2})(?![0-9])/;
  const pat2 = /(?<![0-9])(20[2-3][0-9])[^ ]*[ ]+([01]?[0-9])[^ ]*[ ]+([0-3]?[0-9])/;
  const tpat = /(?<![0-9])([01]?[0-9]|2[0-3])[:;]([0-5][0-9])/;
  const dateish = ns.map((x) => /판매|일시|거래|날짜|승인일|하차|발행/.test(x));
  const has = dl.map((x, i) => pat.test(x) && !skip[i]);
  const has2 = dl.map((x, i) => !has[i] && pat2.test(x) && !skip[i] && dateish[i]);
  const idx = (f: (i: number) => boolean) => lines.map((_, i) => i).filter(f);
  const order = [...new Set([...idx((i) => has[i] && /하차/.test(ns[i])), ...idx((i) => has[i] && !/승차/.test(ns[i])), ...idx((i) => has[i]), ...idx((i) => has2[i])])];
  for (const k of order) {
    const s = dl[k], p = has[k] ? pat : pat2;
    const m = p.exec(s)!;
    let y = Number(m[1]); if (y < 100) y = 2000 + y;
    const mo = Number(m[2]), d = Number(m[3]);
    if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) continue;
    if (yearHint !== undefined && Math.abs(y - yearHint) > 1) y = yearHint;
    out.날짜 = `${String(y).padStart(4, "0")}.${String(mo).padStart(2, "0")}.${String(d).padStart(2, "0")}`;
    const rest = s.replace(p, " ");
    const tm = tpat.exec(rest) ?? /(?<![0-9])([01][0-9]|2[0-3])([0-5][0-9])(?![0-9])/.exec(rest);
    if (tm) out.시각 = `${String(Number(tm[1])).padStart(2, "0")}:${tm[2]}`;
    break;
  }
  if (!out.시각) {
    const t = idx((i) => tpat.test(dl[i]) && !skip[i] && !/승차/.test(ns[i]));
    if (t.length) { const tm = tpat.exec(dl[t[0]])!; out.시각 = `${String(Number(tm[1])).padStart(2, "0")}:${tm[2]}`; }
  }
  // 가게: 위쪽 네 줄 중 한글 두 글자 이상인 첫 줄
  for (const i of idx((i) => !skip[i] && !has[i] && !has2[i] && !isTotal[i]).slice(0, 4)) {
    const g = firstCell(lines[i]).replace(/[^가-힣A-Za-z0-9()&. ]/g, "").replace(/영수증/g, "").trim();
    if (hangulN(g) >= 2) { out.가게 = g; break; }
  }
  if (ns.some((x) => /택시|승차|하차|주행거리/.test(x))) out.가게 = "택시";
  // 품목: 머리글(상품명·품명·메뉴) 다음부터 합계·과세 줄 전까지
  let h = idx((i) => /상품명|품명|메뉴|품목/.test(ns[i]));
  let e = idx((i) => NOT_ITEM_RE.test(ns[i]));
  if (!h.length) { const dline = idx((i) => has[i] || has2[i]); h = [dline.length ? dline[0] : Math.min(2, lines.length - 1)]; }
  if (h.length && h[0] >= 0) {
    e = e.filter((x) => x > h[0]);
    const to = e.length ? e[0] - 1 : Math.min(lines.length - 1, h[0] + 8);
    if (to > h[0]) {
      const raw = lines.slice(h[0] + 1, to + 1).filter((z) => !/상품명|품명|메뉴|판매|일시|TEL|사업자|승차|하차|주행/.test(nospace(z))).filter((z) => lineAmounts(z).length > 0);
      const it = raw.map((z) => {
        let x = firstCell(fixDigits(z)).replace(/^[^가-힣A-Za-z0-9]+|[^가-힣A-Za-z0-9)]+$/g, "");
        x = x.replace(/\s+[0-9][0-9,. ]*$/, "").trim();
        return x.replace(/^[0-9]+\s+/, "").trim();
      });
      const good = it.filter((x) => hangulN(x) >= 2 && !/[A-Za-z]{2,}/.test(x.replace(/kg|ml|cc/gi, "")) && !/[0-9]{5,}/.test(x));
      if (good.length) out.품목 = good.slice(0, 3).join(", ") + (good.length > 3 ? ` 외 ${good.length - 3}개` : "");
      const last = raw.map((z) => { const v = lineAmounts(z); return v[v.length - 1]; });
      if (last.length) out.다른금액.push(last.reduce((a, b) => a + b, 0));
    }
  }
  if (out.가게 === "택시") out.품목 = "";
  out.다른금액.push(...sums, ...digitVariants(out.금액));
  out.다른금액 = [...new Set(out.다른금액.filter((v) => v >= 100))].filter((v) => v !== out.금액);
  return out;
}

/** 사진 찍은 시각: 파일 이름(IMG_20260320_2309…) → 없으면 파일 시각(휴대폰으로 바로 찍은 사진) */
export function photoTime(name: string, lastModified?: number): string {
  const m = /(?<![0-9])(20[2-3][0-9])([01][0-9])([0-3][0-9])[_-]?([0-2][0-9])([0-5][0-9])/.exec(name);
  if (m) return `${m[1]}.${m[2]}.${m[3]} ${m[4]}:${m[5]}`;
  if (lastModified) {
    const d = new Date(lastModified + 9 * 3600e3); // 한국 시각
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getUTCFullYear()}.${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
  }
  return "";
}

const dtOf = (date: string, time: string): number | null => {
  const m = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(date);
  const t = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!m || !t) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +t[1], +t[2]);
};
const dayOf = (ms: number) => Math.floor(ms / 864e5);

/** 영수증 ↔ 거래 맞추기 (R match_receipts). 같은 금액·행사 통장의 출금·날짜 ±tol 일 */
export function matchReceipts(rc: Receipt[], cls: Cls[], cfg: Config, tolDays = 3): Matched[] {
  const out: Matched[] = rc.map((r) => ({ ...r, 다른금액: r.다른금액 ?? "", 사진시각: r.사진시각 ?? "", 거래키: "", 결과: "", 후보: 0, 거래: "" }));
  const n = out.length;
  if (!n) return out;
  const ev = cfg.units.filter((u) => u.유형 === "행사");
  const pool = cls.filter((c) => c.amount < 0 && !c.rule_id && c.처리 !== "제외" && c.category !== "수수료");
  const rdt = out.map((r) => dtOf(r.날짜, r.시각 || "12:00"));
  const ptime = out.map((r) => { const m = /^(\d{4}\.\d{2}\.\d{2}) (\d{2}:\d{2})$/.exec(r.사진시각); return m ? dtOf(m[1], m[2]) : null; });
  const hasTime = out.map((r) => !!r.시각);
  const cands: ({ j: Cls[]; dd: (number | null)[] } | null)[] = Array(n).fill(null);
  const score = Array(n).fill(Infinity);
  const usedAlt: (number | null)[] = Array(n).fill(null);
  const find = (i: number, amt: number, acc: string) => {
    let j = pool.filter((c) => c.account === acc && Math.abs(c.amount) === amt);
    const r = rdt[i];
    if (r !== null) j = j.filter((c) => Math.abs(c.t - r) / 60e3 <= tolDays * 1440 + 720);
    const other = j.filter((c) => c.a_행사 && c.a_행사 !== out[i].행사 && c.a_처리 !== "상계");
    j = j.filter((c) => !other.includes(c) && c.a_처리 !== "상계");
    return { j, other };
  };
  out.forEach((r, i) => {
    const acc = ev.filter((u) => u.결산단위 === r.행사).map((u) => u.통장);
    if (r.금액 === null) { r.결과 = "금액 없음"; return; }
    if (!acc.length) { r.결과 = "행사 이름이 학기 설정에 없음"; return; }
    const f = find(i, r.금액, acc[0]);
    let j = f.j;
    if (!j.length && r.고침 !== "Y" && r.다른금액) {
      const alt = r.다른금액.split(";").map(Number).filter((x) => !Number.isNaN(x) && x !== 0);
      const hit = alt.map((a) => ({ a, f: find(i, a, acc[0]) })).filter((z) => z.f.j.length > 0);
      if (hit.length === 1) { j = hit[0].f.j; usedAlt[i] = hit[0].a; }
    }
    if (!j.length) {
      r.결과 = f.other.length ? `다른 행사(${[...new Set(f.other.map((c) => c.a_행사))].join(", ")})로 정해진 거래와 금액이 같음` : "맞는 거래 없음";
      return;
    }
    let dd: (number | null)[];
    const rd = rdt[i];
    if (rd !== null) {
      dd = j.map((c) => (hasTime[i] ? Math.abs(c.t - rd) / 60e3 : Math.abs(dayOf(c.t) - dayOf(rd)) * 1440));
      const o = j.map((_, k) => k).sort((a, b) => (dd[a] as number) - (dd[b] as number) || a - b);
      j = o.map((k) => j[k]); dd = o.map((k) => dd[k]);
    } else dd = j.map(() => null);
    cands[i] = { j, dd };
    score[i] = dd[0] === null ? 1e9 : dd[0];
  });
  // 같은 행사·같은 금액 영수증이 여럿이면 시간 순서대로 짝짓기 (1분 간격 택시 두 대 등)
  const amtUsed = out.map((r, i) => usedAlt[i] ?? r.금액);
  const grp = out.map((r, i) => `${r.행사} ${amtUsed[i]}`);
  for (const g of [...new Set(grp.filter((_, i) => cands[i] && hasTime[i]))]) {
    let ii = out.map((_, i) => i).filter((i) => grp[i] === g && cands[i] && hasTime[i] && rdt[i] !== null);
    if (ii.length < 2) continue;
    let jj = [...new Set(ii.flatMap((i) => cands[i]!.j))];
    jj = cls.filter((c) => jj.includes(c)); // 거래 순서 (R sort(unique(j)))
    if (jj.length !== ii.length) continue;
    ii = [...ii].sort((a, b) => (rdt[a]! - rdt[b]!) || a - b);
    jj = jj.map((c, k) => ({ c, k })).sort((a, b) => a.c.t - b.c.t || a.k - b.k).map((x) => x.c);
    const gap = ii.map((i, q) => Math.abs(jj[q].t - rdt[i]!) / 60e3);
    if (gap.some((x) => x > 30)) continue;
    ii.forEach((i, q) => { cands[i] = { j: [jj[q]], dd: [gap[q]] }; score[i] = -1; });
  }
  // 가까운 영수증부터 거래를 하나씩 가져간다
  const taken = new Set<Cls>();
  const ord = out.map((_, i) => i).sort((a, b) => (score[a] === score[b] ? a - b : score[a] < score[b] ? -1 : 1));
  for (const i of ord) {
    const cd = cands[i]; if (!cd) continue;
    const r = out[i];
    const keep = cd.j.map((c) => !taken.has(c));
    let j = cd.j.filter((_, k) => keep[k]);
    const dd = cd.dd.filter((_, k) => keep[k]);
    r.후보 = j.length;
    if (!j.length) { r.결과 = "같은 금액 거래를 다른 영수증이 가져감"; continue; }
    let sure = j.length === 1 ||
      (dd[0] !== null && hasTime[i] && (dd[0] as number) <= 30 && (dd[1] as number) > (dd[0] as number)) ||
      (dd[0] !== null && !hasTime[i] && dd[0] === 0 && (dd[1] as number) > 0);
    let viaPhoto = false;
    const pt = ptime[i];
    if (!sure && !r.날짜 && pt !== null) {
      const pd = j.map((c) => Math.abs(c.t - pt) / 3600e3);
      if (pd.filter((x) => x <= 12).length === 1) { j = [...j.filter((_, k) => pd[k] <= 12), ...j.filter((_, k) => pd[k] > 12)]; sure = true; viaPhoto = true; }
    }
    if (!sure) { r.결과 = `후보 ${j.length}건 — 날짜·시각으로 못 고름`; continue; }
    const k = j[0]; taken.add(k);
    r.거래키 = k.tx_key;
    r.거래 = `${k.dt_str.slice(0, 16)} ${k.desc} ${won(Math.abs(k.amount))}원`;
    r.결과 = k.a_행사 === r.행사 ? "이미 이 행사로 정해짐" : "맞음";
    if (viaPhoto) r.결과 += " (영수증 날짜를 못 읽어 사진 찍은 시각으로 고름)";
    if (usedAlt[i] !== null) { r.결과 += ` (읽은 금액 ${won(r.금액)}원 → ${won(usedAlt[i])}원으로 봄)`; r.금액 = usedAlt[i]; }
  }
  return out;
}

const ITEM_HINTS: [RegExp, RegExp][] = [
  [/택시|카카오T|버스|코레일|KTX|고속/i, /교통/],
  [/편의점|이마트24|지에스|GS25|CU|씨유|세븐일레븐|미니스톱/i, /간식|편의점|음료/],
  [/홈플러스|이마트|롯데마트|마트|식자재|하나로/i, /식품|장보기/],
  [/다이소|문구|오피스/i, /물품|소모품|잡비/],
  [/인쇄|프린트|현수막|출력/i, /인쇄|홍보/],
];
/** 가게 종류 → 그 행사 예산표(세출)에서 이름이 맞는 항목이 하나일 때만 */
export function guessItem(store: string, event: string, cfg: Config): string {
  const u = cfg.units.filter((x) => x.결산단위 === event).map((x) => x.코드체계);
  const pool = [...new Set(cfg.codes.filter((c) => u.includes(c.코드체계) && c.구분 === "세출").map((c) => c.항목))];
  const std = [...new Set(cfg.items_standard.filter((x) => x.구분 === "세출").map((x) => x.항목))];
  for (const [g, it] of ITEM_HINTS) {
    if (!g.test(store)) continue;
    const hit = (pool.length ? pool : std).filter((x) => it.test(x));
    return hit.length === 1 ? hit[0] : "";
  }
  return "";
}

/** 맞은 영수증 → 정리 기록 (행사 = 영수증 행사, 빈 비고에 품목, 빈 항목은 같은 가게의 정한 항목 또는 가게 종류로) */
export function applyReceipts(asg: Assignment[], m: Matched[], cls: Cls[], cfg: Config): { asg: Assignment[]; n: number } {
  const ok = m.filter((r) => /^(맞음|이미 이 행사로 정해짐)/.test(r.결과) && r.거래키);
  const byKey = new Map(cls.map((c) => [c.tx_key, c]));
  let out = asg;
  for (const r of ok) {
    const c = byKey.get(r.거래키);
    if (!c) continue;
    let item = c.a_항목;
    if (!item) {
      const known = cls.filter((x) => x.a_항목 && x.desc === c.desc && x.a_행사 === r.행사).map((x) => x.a_항목);
      if (known.length) {
        const cnt = new Map<string, number>(); known.forEach((x) => cnt.set(x, (cnt.get(x) ?? 0) + 1));
        item = [...cnt.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
      } else item = guessItem(`${c.desc} ${r.가게}`, r.행사, cfg);
    }
    out = applyPatch(out, [r.거래키], { 행사: r.행사, 항목: item, ...(c.a_비고 ? {} : r.품목 ? { 비고: r.품목 } : {}) }, byKey);
  }
  return { asg: out, n: ok.length };
}

/** R 이 저장한 '영수증_읽은결과.csv' 모양 → Receipt (예시 영수증 불러오기용) */
export function receiptsFromRows(rows: Record<string, string>[]): Receipt[] {
  return rows.map((x) => ({ 사진: x.사진, 행사: x.행사, 금액: x.금액 && /\d/.test(x.금액) ? Number(x.금액.replace(/[^0-9]/g, "")) : null,
    날짜: x.날짜 ?? "", 시각: x.시각 ?? "", 가게: x.가게 ?? "", 품목: x.품목 ?? "", 읽기: x.읽기 ?? "", 고침: x.고침 ?? "", 다른금액: x.다른금액 ?? "", 사진시각: x.사진시각 ?? "" }));
}
