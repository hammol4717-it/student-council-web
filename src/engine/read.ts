// 카카오뱅크 거래내역 읽기 — R 02_read.R (parse_bank, read_bank_dir, check_balance, summarise_accounts, find_duplicates).
// 표 위에 제목·계좌번호·안내문이 있고 "거래일시" 행이 머리글이다. 날짜가 아닌 행(합계 등)은 버린다.
import type { Config } from "./config";
import { addTxKeys, parseWon } from "./keys";

export interface Tx {
  account: string;
  file: string;
  file_row: number;
  dt_str: string;
  /** 거래일시를 UTC 로 본 밀리초 (한국은 서머타임이 없어 차이 계산이 R 과 같다) */
  t: number;
  type: string;
  amount: number;
  balance: number;
  category: string;
  desc: string;
  memo: string;
  seq: number;
  tx_key: string;
}
export interface BankMeta {
  account_no: string | null;
  last4: string | null;
  period: string | null;
  account: string;
  file: string;
  dropped: { file_row: number; 내용: string }[];
}

const BANK_COLS = ["거래일시", "구분", "거래금액", "거래 후 잔액", "거래구분", "내용"] as const;
const DT_RE = /^(\d{4})\.(\d{2})\.(\d{2}) (\d{2}):(\d{2}):(\d{2})$/;

export function parseDt(s: string): number | null {
  const m = DT_RE.exec(s);
  if (!m) return null;
  const [y, mo, d, h, mi, se] = m.slice(1).map(Number);
  const t = Date.UTC(y, mo - 1, d, h, mi, se);
  const back = new Date(t);
  if (back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null; // 2월 30일 같은 날짜
  return t;
}

export class BankError extends Error {
  /** 계좌 끝자리를 통장표에서 못 찾았을 때 그 끝자리 (화면이 어느 통장인지 묻는다) */
  last4?: string;
}

export function parseBank(raw: string[][], cfg: Config, file: string): { tx: Tx[]; meta: BankMeta } {
  const hdrRow = raw.findIndex((r) => r.includes("거래일시"));
  if (hdrRow < 0) throw new BankError("'거래일시' 머리글 행을 찾지 못했습니다. 카카오뱅크 거래내역 파일이 맞는지 확인하세요.");
  const hdr = raw[hdrRow];
  const idx = BANK_COLS.map((c) => hdr.indexOf(c));
  if (idx.some((i) => i < 0))
    throw new BankError(`필수 열을 찾지 못했습니다 (${file}): ${BANK_COLS.filter((_, k) => idx[k] < 0).join(", ")}`);
  const memoIdx = hdr.indexOf("메모");

  // 표 위 안내 영역: 계좌번호 끝 4자리, 조회기간 (R 은 열 단위로 펼쳐서 처음 맞는 칸을 쓴다)
  const above = raw.slice(0, hdrRow);
  const cells: string[] = [];
  for (let j = 0; j < (above[0]?.length ?? 0); j++) for (const r of above) cells.push(r[j] ?? "");
  const acctM = cells.map((c) => /[0-9*]{2,}-[0-9*]{2,}-[0-9*]*[0-9]{4}/.exec(c)?.[0]).find(Boolean) ?? null;
  const perM = cells.map((c) => /[0-9]{4}[.][0-9]{2}[.][0-9]{2} *[-~] *[0-9]{4}[.][0-9]{2}[.][0-9]{2}/.exec(c)?.[0]).find(Boolean) ?? null;
  const last4 = acctM ? acctM.slice(-4) : null;
  if (!last4) throw new BankError(`파일 상단에서 계좌번호를 찾지 못했습니다: ${file}`);
  const acc = cfg.accounts.find((a) => a.계좌끝4자리 === last4);
  if (!acc) { const e = new BankError(`계좌 끝자리 ${last4} 인 통장이 통장표에 없습니다 (${file}).`); e.last4 = last4; throw e; }
  const account = acc.통장;

  const dropped: BankMeta["dropped"] = [];
  let tx: Omit<Tx, "seq" | "tx_key">[] = [];
  raw.slice(hdrRow + 1).forEach((r, k) => {
    const fileRow = hdrRow + 2 + k; // R 의 행 번호 (1부터)
    const dt = r[idx[0]];
    const t = parseDt(dt);
    if (t === null) {
      const txt = r.filter((x) => x !== "").join(" | ");
      if (txt) dropped.push({ file_row: fileRow, 내용: txt });
      return;
    }
    tx.push({
      account, file, file_row: fileRow, dt_str: dt, t,
      type: r[idx[1]], amount: parseWon(r[idx[2]]) as number, balance: parseWon(r[idx[3]]) as number,
      category: r[idx[4]], desc: r[idx[5]], memo: memoIdx < 0 ? "" : r[memoIdx],
    });
  });
  const bad = tx.filter((x) => x.amount === null || x.balance === null || !x.category);
  if (bad.length)
    throw new BankError(`금액·잔액·거래구분이 비었거나 숫자가 아닌 거래가 있습니다 (${file}, 파일 ${bad.map((b) => b.file_row).join(", ")}행).`);
  // 최신이 위인 파일이면 뒤집는다. 같은 시각은 파일 순서를 지킨다.
  const sorted = (v: number[]) => v.every((x, i) => i === 0 || v[i - 1] <= x);
  const ts = tx.map((x) => x.t);
  if (tx.length > 1 && !sorted(ts) && sorted([...ts].reverse())) tx = tx.reverse();
  const rowsAsc = sorted(tx.map((x) => x.file_row));
  tx = tx
    .map((x, i) => ({ x, i }))
    .sort((a, b) => a.x.t - b.x.t || (rowsAsc ? a.x.file_row - b.x.file_row : b.x.file_row - a.x.file_row) || a.i - b.i)
    .map((o) => o.x);
  return {
    tx: addTxKeys(tx),
    meta: { account_no: acctM, last4, period: perM ? perM.replace(/ /g, "") : null, account, file, dropped },
  };
}

export interface BankRead {
  tx: Tx[];
  meta: Record<string, BankMeta>;
  failed: { 파일: string; 이유: string; last4?: string }[];
}

/** 여러 파일 읽기 (파일 이름 순, R list.files 와 같음). 하나를 못 읽으면 그 파일만 건너뛴다. */
export function readBankFiles(files: { name: string; raw: string[][] }[], cfg: Config): BankRead {
  const failed: BankRead["failed"] = [];
  const parts: { tx: Tx[]; meta: BankMeta }[] = [];
  for (const f of [...files].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    try {
      parts.push(parseBank(f.raw, cfg, f.name));
    } catch (e) {
      failed.push({ 파일: f.name, 이유: (e as Error).message, ...((e as BankError).last4 ? { last4: (e as BankError).last4 } : {}) });
    }
  }
  // 하나도 못 읽어도 멈추지 않고 이유를 돌려준다 (화면이 '어느 통장인지 고르기' 등으로 바로 고치게)
  if (!parts.length) return { tx: [], meta: {}, failed };
  const accs = parts.map((p) => p.meta.account);
  const dup = accs.find((a, i) => accs.indexOf(a) !== i);
  if (dup) throw new BankError(`같은 통장(${dup})의 거래내역 파일이 두 개 이상 있습니다. 하나만 남겨 주세요.`);
  return { tx: parts.flatMap((p) => p.tx), meta: Object.fromEntries(parts.map((p) => [p.meta.account, p.meta])), failed };
}

export function checkBalance(tx: Tx[]) {
  if (!tx.length) return { ok: true, opening: null as number | null, closing: null as number | null, breaks: [] as Tx[] };
  const opening = tx[0].balance - tx[0].amount;
  const breaks = tx.filter((x, i) => (i === 0 ? opening : tx[i - 1].balance) + x.amount !== x.balance);
  return { ok: !breaks.length, opening, closing: tx[tx.length - 1].balance, breaks };
}

export function summariseAccounts(tx: Tx[]) {
  const accs = [...new Set(tx.map((x) => x.account))].sort();
  return accs.map((a) => {
    const d = tx.filter((x) => x.account === a);
    const cb = checkBalance(d);
    return {
      통장: a, 거래수: d.length, 영원거래: d.filter((x) => x.amount === 0).length,
      입금합계: d.filter((x) => x.amount > 0).reduce((s, x) => s + x.amount, 0),
      출금합계: -d.filter((x) => x.amount < 0).reduce((s, x) => s + x.amount, 0),
      시작잔액: cb.opening, 마지막잔액: cb.closing, 첫거래: d[0].dt_str, 마지막거래: d[d.length - 1].dt_str,
      잔액연속: cb.ok ? "정상" : `끊김 ${cb.breaks.length}곳`,
    };
  });
}

export function findDuplicates(tx: Tx[]) {
  const g = tx.map((x) => `${x.account}|${x.dt_str}|${x.amount}|${x.desc}`);
  const cnt = new Map<string, number>();
  g.forEach((k) => cnt.set(k, (cnt.get(k) ?? 0) + 1));
  return tx.filter((_, i) => cnt.get(g[i])! > 1);
}
