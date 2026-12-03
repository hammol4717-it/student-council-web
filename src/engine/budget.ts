// 예산안 한글 파일(.hwp / .hwpx) → 학기 설정 — R 15_budget.R 을 그대로 옮김.
// 학교 예산안 양식([별지 제1호])은 표 모양이 같아서, 글자만 뽑아 '세 자리 코드' 칸을 기준으로 줄을 다시 짠다.
//   .hwpx : zip 안 Contents/section*.xml 의 표 칸(hp:tc)·글자(hp:t)
//   .hwp  : 한글 5.0 바이너리. 복합 문서(CFB) 안 BodyText/Section* 를 풀어(raw deflate, 브라우저 DecompressionStream)
//           문단 글자(67)·칸 시작(72)·표 시작(77) 레코드만 본다.
import JSZip from "jszip";
import type { Config, Row } from "./config";
import { won } from "./keys";

// ---- 한글 5.0 (.hwp) ----
const END = 0xfffffffa;
function cfb(buf: Uint8Array) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const sig = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  if (!sig.every((b, i) => buf[i] === b)) throw new Error("한글(.hwp) 파일이 아닙니다 (복합 문서 머리가 없음).");
  const u16 = (o: number) => dv.getUint16(o, true), u32 = (o: number) => dv.getUint32(o, true);
  const ss = 1 << u16(0x1e), ms = 1 << u16(0x20), cutoff = u32(0x38);
  const sec = (i: number) => buf.subarray(ss * (i + 1), ss * (i + 2));
  const secU32 = (i: number) => { const s = sec(i); const d = new DataView(s.buffer, s.byteOffset, s.byteLength); return Array.from({ length: ss / 4 }, (_, k) => d.getUint32(4 * k, true)); };
  let difat = Array.from({ length: 109 }, (_, k) => u32(0x4c + 4 * k));
  let nxt = u32(0x44), n = u32(0x48);
  while (n-- > 0 && nxt < END) { const v = secU32(nxt); difat = difat.concat(v.slice(0, -1)); nxt = v[v.length - 1]; }
  difat = difat.filter((x) => x < END).slice(0, u32(0x2c));
  const fat = difat.flatMap(secU32);
  const chain = (start: number) => { const out: number[] = []; for (let i = start; i < END && out.length <= fat.length; i = fat[i]) out.push(i); return out; };
  const cat = (parts: Uint8Array[], size: number) => { const o = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let p0 = 0; for (const p of parts) { o.set(p, p0); p0 += p.length; } return o.subarray(0, size); };
  const readChain = (start: number, size: number) => cat(chain(start).map(sec), size);
  const dir = cat(chain(u32(0x30)).map(sec), Infinity);
  const dd = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  const ent = Array.from({ length: dir.length / 128 }, (_, k) => {
    const o = 128 * k, nl = dd.getUint16(o + 64, true);
    return { name: nl > 2 ? new TextDecoder("utf-16le").decode(dir.subarray(o, o + nl - 2)) : "", type: dir[o + 66],
      left: dd.getUint32(o + 68, true), right: dd.getUint32(o + 72, true), child: dd.getUint32(o + 76, true),
      start: dd.getUint32(o + 116, true), size: dd.getUint32(o + 120, true) };
  });
  const root = ent[0];
  const mini = readChain(root.start, root.size);
  const minifat = u32(0x40) > 0 ? chain(u32(0x3c)).flatMap(secU32) : [];
  const readMini = (start: number, size: number) => { const parts: Uint8Array[] = []; for (let i = start; i < END && parts.length <= minifat.length; i = minifat[i]) parts.push(mini.subarray(ms * i, ms * (i + 1))); return cat(parts, size); };
  const paths: string[] = new Array(ent.length).fill("");
  const walk = (k: number, prefix: string) => {
    if (k >= END || k >= ent.length) return;
    const e = ent[k]; paths[k] = prefix + e.name;
    walk(e.left, prefix); walk(e.right, prefix);
    if ((e.type === 1 || e.type === 5) && k > 0) walk(e.child, `${prefix}${e.name}/`);
  };
  walk(root.child, "");
  return { names: paths, read: (p: string) => { const k = paths.indexOf(p); if (k < 0) return null; const e = ent[k]; return e.size < cutoff ? readMini(e.start, e.size) : readChain(e.start, e.size); } };
}

// 한글 본문 스트림은 압축 끝 뒤에 남는 바이트가 있을 수 있다 → 나온 데까지 모으고 '끝 뒤 쓰레기' 오류는 무시한다
async function inflateRaw(x: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const w = ds.writable.getWriter();
  w.write(new Uint8Array(x) as Uint8Array<ArrayBuffer>).catch(() => {}); w.close().catch(() => {});
  const r = ds.readable.getReader(); const parts: Uint8Array[] = [];
  try { for (;;) { const { done, value } = await r.read(); if (done) break; parts.push(value); } } catch { /* 끝 뒤 남는 바이트 */ }
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function paraText(x: Uint8Array): string {
  const v = new Uint16Array(x.buffer.slice(x.byteOffset, x.byteOffset + (x.length & ~1)));
  let out = "";
  for (let i = 0; i < v.length;) {
    const c = v[i];
    if (c < 32) { i += [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23].includes(c) ? 8 : 1; continue; }
    out += String.fromCharCode(c); i++;
  }
  return out;
}

export async function hwpTokens(buf: Uint8Array): Promise<string[]> {
  const f = cfb(buf);
  const hdr = f.read("FileHeader");
  if (!hdr) throw new Error("한글(.hwp) 파일이 아닙니다 (FileHeader 없음).");
  const props = new DataView(hdr.buffer, hdr.byteOffset).getUint32(36, true);
  if (props & 2) throw new Error("암호가 걸린 한글 파일입니다. 한글에서 암호를 풀고 저장한 뒤 올리세요.");
  const secs = f.names.filter((n) => /^BodyText\/Section\d+$/.test(n)).sort((a, b) => Number(a.slice(16)) - Number(b.slice(16)));
  const out: string[] = [];
  for (const s of secs) {
    let d: Uint8Array = f.read(s)!;
    if (props & 1) d = await inflateRaw(d);
    const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
    for (let o = 0; o + 4 <= d.length;) {
      const h = dv.getUint32(o, true); o += 4;
      const tag = h & 0x3ff; let size = h >>> 20;
      if (size === 0xfff) { size = dv.getUint32(o, true); o += 4; }
      if (tag === 77) out.push("[TABLE]");
      else if (tag === 72) out.push("[CELL]");
      else if (tag === 67 && size > 0) out.push(paraText(d.subarray(o, o + size)));
      o += size;
    }
  }
  return out;
}

// ---- 한글 표준 (.hwpx) ----
const unesc = (x: string) => x.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
export async function hwpxTokens(buf: Uint8Array): Promise<string[]> {
  const z = await JSZip.loadAsync(buf);
  const secs = Object.keys(z.files).filter((n) => /^Contents\/section\d+\.xml$/.test(n)).sort((a, b) => Number(a.replace(/\D/g, "")) - Number(b.replace(/\D/g, "")));
  if (!secs.length) throw new Error("한글(.hwpx) 파일 안에 본문이 없습니다.");
  const out: string[] = [];
  for (const s of secs) {
    const x = await z.file(s)!.async("string");
    let cur = "";
    const flush = () => { if (cur) out.push(cur); cur = ""; };
    for (const m of x.matchAll(/<hp:tbl[ >]|<hp:tc[ >]|<\/hp:p>|<hp:t>([^<]*)<\/hp:t>/g)) {
      const t = m[0];
      if (t.startsWith("<hp:tbl")) { flush(); out.push("[TABLE]"); }
      else if (t.startsWith("<hp:tc")) { flush(); out.push("[CELL]"); }
      else if (t === "</hp:p>") flush();
      else cur += unesc(m[1] ?? "");
    }
    flush();
  }
  return out;
}

export function tokenTables(tk: string[]) {
  const tabs: { title: string; cells: string[] }[] = [];
  let cells: string[] | null = null, cur: string[] | null = null, title = "", last = "";
  const flushCell = () => { if (cur) { cells!.push(cur.join(" ").trim()); cur = null; } };
  const flushTab = () => { flushCell(); if (cells) tabs.push({ title, cells }); cells = null; };
  for (const t of tk) {
    if (t === "[TABLE]") { flushTab(); title = last; cells = []; }
    else if (t === "[CELL]") { flushCell(); if (!cells) cells = []; cur = []; }
    else if (cur) cur.push(t);
    else { flushTab(); last = t; }
  }
  flushTab();
  return tabs;
}

// ---- 예산안 읽기 ----
const isCode3 = (x: string) => /^[1-9][0-9]{2}$/.test(x);
const moneyOf = (x: string): string | null => { const v = x.replace(/[ ,원]/g, ""); return /^-?[0-9]+$/.test(v) ? v : v === "-" || v === "" ? "" : null; };
interface BRow { 대분류코드: string; 대분류명: string; 중분류코드: string; 중분류명: string; 코드: string; rest: string[] }
function budgetRows(cells: string[]): BRow[] {
  const out: BRow[] = []; let big = ["", ""], mid = ["", ""];
  for (let i = 0; i < cells.length;) {
    const x = cells[i];
    if (!isCode3(x)) { i++; continue; }
    let j = i + 1; const rest: string[] = [];
    while (j < cells.length && !isCode3(cells[j]) && !/^합 *계/.test(cells[j])) rest.push(cells[j++]);
    if (/00$/.test(x)) { big = [x, rest[0] ?? ""]; mid = ["", ""]; }
    else if (/0$/.test(x)) mid = [x, rest[0] ?? ""];
    else out.push({ 대분류코드: big[0], 대분류명: big[1], 중분류코드: mid[0], 중분류명: mid[1], 코드: x, rest });
    i = /0$/.test(x) ? i + 2 : j;
  }
  return out;
}
export interface BudgetLine { 구분: "세입" | "세출"; 대분류코드: string; 대분류명: string; 중분류코드: string; 중분류명: string; 코드: string; 세부내역: string; 비목: string; 예산액: string; 비고: string }
export interface Budget { 제목: string; 연도: number | null; 반기: string; 세입: BudgetLine[]; 세출: BudgetLine[] }

function toLines(rows: BRow[], side: "세입" | "세출"): BudgetLine[] {
  return rows.map((r) => {
    const m = r.rest.map(moneyOf);
    const k = r.rest.findIndex((x, i) => m[i] !== null && x.replace(/-/g, "") !== "" && /[0-9-]/.test(x));
    const amt = k >= 0 ? m[k]! : "";
    const before = k >= 0 ? r.rest.slice(0, k) : r.rest;
    const after = (k >= 0 ? r.rest.slice(k + 1) : []).filter((x) => !/^[0-9.]+ *%$/.test(x) && x !== "-" && x !== "");
    const base = { 대분류코드: r.대분류코드, 대분류명: r.대분류명, 중분류코드: r.중분류코드, 중분류명: r.중분류명, 코드: r.코드, 예산액: amt };
    return side === "세입"
      ? { 구분: side, ...base, 세부내역: before[0] ?? "", 비목: "", 비고: after.join(" ") }
      : { 구분: side, ...base, 비목: before[0] ?? "", 세부내역: before[1] ?? after[0] ?? "", 비고: "" };
  });
}

export async function readBudget(name: string, buf: Uint8Array): Promise<Budget> {
  const ext = name.toLowerCase().split(".").pop();
  const tk = ext === "hwpx" ? await hwpxTokens(buf) : ext === "hwp" ? await hwpTokens(buf) : (() => { throw new Error("예산안은 한글 파일(.hwp 또는 .hwpx)로 올려 주세요."); })();
  const all = tk.filter((t) => t !== "[TABLE]" && t !== "[CELL]").join(" ");
  const ttl = /(19|20)[0-9]{2}년 ?[상하]반기[^ ]* *세입·세출 *예산안|(19|20)[0-9]{2}년[^.]{0,30}예산안/.exec(all)?.[0] ?? "";
  const inc: BRow[] = [], sum: BRow[] = [], det: BRow[] = [];
  for (const t of tokenTables(tk)) {
    const head = t.cells.slice(0, 8).join(" ");
    const rows = budgetRows(t.cells);
    if (!rows.length) continue;
    if (/금액/.test(head) && /내역/.test(head) && !/비목/.test(head)) inc.push(...rows);
    else if (/비목/.test(head) && /세부내역/.test(head)) det.push(...rows);
    else if (/비목/.test(head)) sum.push(...rows);
  }
  const income = toLines(inc, "세입"), eSum = toLines(sum, "세출"), eDet = toLines(det, "세출");
  const expense = eSum.length ? eSum : eDet;
  if (eSum.length && eDet.length) for (const e of expense) {
    const m = eDet.find((x) => x.코드 === e.코드);
    if (m?.세부내역) e.세부내역 = m.세부내역;
    if (m && !e.예산액) e.예산액 = m.예산액;
  }
  if (!income.length && !expense.length) throw new Error("예산안 표(세입·세출 요약)를 찾지 못했습니다. 학교 예산안 양식([별지 제1호])인지 확인하세요.");
  const y = /^(19|20)[0-9]{2}/.exec(ttl)?.[0];
  return { 제목: ttl, 연도: y ? Number(y) : null, 반기: /하반기/.test(ttl) ? "하반기" : /상반기/.test(ttl) ? "상반기" : "", 세입: income, 세출: expense };
}

// ---- 예산안 → 학기 설정 (R budget_to_cfg 와 같은 규칙) ----
const wonS = (v: string) => (v && /^-?\d+$/.test(v) ? won(Number(v)) : "");
export function budgetToConfig(b: Budget, cfg: Config, system = "학생회비") {
  let codes: Row[] = cfg.codes.map((c) => ({ ...c }));
  let units: Row[] = cfg.units.map((u) => ({ ...u }));
  const ch: { 무엇: string; 내용: string }[] = [];
  const note = (무엇: string, 내용: string) => ch.push({ 무엇, 내용 });
  const rows = [...b.세입, ...b.세출];
  for (const r of rows) {
    const hit = codes.filter((c) => c.코드체계 === system && c.코드 === r.코드 && c.구분 === r.구분);
    if (hit.length) {
      const m = hit[0];
      for (const h of hit) Object.assign(h, { 대분류코드: r.대분류코드, 대분류명: r.대분류명, 중분류코드: r.중분류코드, 중분류명: r.중분류명 });
      if (r.세부내역 && m.세부내역 !== r.세부내역) {
        if (m.항목 === m.세부내역) { note("항목 이름", `${r.코드} ${m.항목} → ${r.세부내역}`); m.항목 = r.세부내역; }
        note("세부내역", `${r.코드} ${m.세부내역} → ${r.세부내역}`); m.세부내역 = r.세부내역;
      }
      if (r.구분 === "세출" && r.비목) m.비목 = r.비목;
      if ((m.예산액 ?? "") !== r.예산액) { note("예산액", `${r.코드} ${m.세부내역}: ${wonS(m.예산액 ?? "")} → ${wonS(r.예산액)}`); m.예산액 = r.예산액; }
    } else {
      codes.push({ 코드체계: system, 구분: r.구분, 대분류코드: r.대분류코드, 대분류명: r.대분류명, 중분류코드: r.중분류코드, 중분류명: r.중분류명,
        코드: r.코드, 항목: r.세부내역, 세부내역: r.세부내역, 비목: r.비목, 예산액: r.예산액, 비고: "예산안에서 추가" });
      note("새 코드", `${r.코드} ${r.세부내역} (${r.구분}, 예산 ${wonS(r.예산액)}원)`);
    }
  }
  const keep = new Set(rows.map((r) => `${r.구분}|${r.코드}`));
  const gone = codes.filter((c) => c.코드체계 === system && (c.예산액 ?? "") !== "" && !keep.has(`${c.구분}|${c.코드}`));
  gone.forEach((c) => note("지운 코드", `${c.코드} ${c.세부내역} (이번 예산안에 없음)`));
  codes = codes.filter((c) => !gone.includes(c));
  // 행사: 세부 사업분야마다 — 세목 하나면 그 이름, 여럿이면 세목의 세부내역. 예비비는 행사가 아니다.
  const ex = b.세출.filter((e) => !/예비비/.test(e.대분류명));
  const groups = [...new Set(ex.map((e) => e.중분류코드))].map((g) => ex.filter((e) => e.중분류코드 === g));
  const ev = [...new Set(groups.flatMap((g) => (g.length === 1 ? [g[0].중분류명] : g.map((e) => e.세부내역))).filter(Boolean))];
  const half = units.find((u) => u.코드체계 === system && u.유형 === "반기");
  if (half && b.연도) {
    const t = `${b.연도}년 ${b.반기} 세입·세출 결산안`.replace(/ {2,}/g, " ");
    if (half.문서제목 !== t) { note("결산안 제목", `${half.문서제목} → ${t}`); half.문서제목 = t; }
  }
  const acc = half?.통장 ?? units.find((u) => u.코드체계 === system)?.통장 ?? "";
  const sysEv = units.filter((u) => u.코드체계 === system && u.유형 === "행사");
  const carry = sysEv.map((u) => u.이월항목).find(Boolean) ?? "";
  const prefix = cfg.accounts.find((a) => a.통장 === acc)?.파일이름 ?? "fee";
  for (const e of ev.filter((e) => !units.some((u) => u.결산단위 === e))) {
    const k = Math.max(0, ...units.filter((u) => u.통장 === acc).map((u) => Number(u.순서) || 0)) + 1;
    units = [...units, { 결산단위: e, 통장: acc, 유형: "행사", 순서: String(k), 코드체계: system,
      문서제목: `${b.연도 ? `${b.연도}년 ` : ""}${e} 결산안`, 출력파일: `${prefix}_event${k}`, 이월행표시: carry ? "Y" : "N", 이월항목: carry }];
    note("새 행사", `${e} (결산안 목록 ${k}번째)`);
  }
  const old = sysEv.map((u) => u.결산단위).filter((u) => !ev.includes(u));
  if (old.length) note("예산안에 없는 행사", `${old.join(", ")} — 그대로 둡니다. 이번 학기에 없으면 결산안 목록에서 지우세요`);
  return { cfg: { ...cfg, codes, units }, changes: ch };
}
