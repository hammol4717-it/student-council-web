// 앱 상태: 올린 통장 파일 + 기준표 + 정리 기록(사람이 정한 것). 결산은 매번 다시 계산한다.
// 이 시연판은 서버 없이 브라우저에만 저장한다 (localStorage). 로그인·DB 는 다음 단계.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { EXAMPLE } from "../example";
import { readRaw } from "../engine/csv";
import { loadConfig, type Config } from "../engine/config";
import { readBankFiles, type BankRead } from "../engine/read";
import { applyPatch, CODE_NOTE_ACC, isCodeNote, KEEP, loadAssignments, type Assignment, type Patch } from "../engine/assign";
import { classify, type Cls } from "../engine/classify";
import { settleAll, type Settlement } from "../engine/settle";
import { addRemarks, applyCodeNotes } from "../engine/remarks";
import { findBundles, type Bundle } from "../engine/bundles";
import { bundleState, todoFor } from "../engine/flow";
import type { Receipt } from "../engine/receipts";
export { bundleState };

export interface Dataset {
  kind: "example" | "mine";
  label: string;
  config: Record<string, string>;
  bank: { name: string; text: string }[];
}
interface Saved { ds: Dataset; asg: Assignment[]; receipts?: Receipt[] }

export { KEEP };
export type { Patch };

const LS_KEY = "scf.web.v1";
const load = (): Saved | null => { try { const s = localStorage.getItem(LS_KEY); return s ? (JSON.parse(s) as Saved) : null; } catch { return null; } };
const save = (s: Saved | null) => { try { if (s) localStorage.setItem(LS_KEY, JSON.stringify(s)); else localStorage.removeItem(LS_KEY); } catch { /* 저장 못 해도 화면은 그대로 */ } };

export const exampleDataset = (): Dataset => ({ kind: "example", label: "2026 예시 (익명)", config: EXAMPLE.config, bank: EXAMPLE.bank });

export interface Derived {
  cfg: Config;
  bank: BankRead;
  cls: Cls[];
  settle: Settlement;
  bundles: Bundle[];
  byKey: Map<string, Cls>;
  todoKeys: string[];
  openBundles: Bundle[];
  error?: undefined;
}

function derive(ds: Dataset, asg: Assignment[]): Derived {
  const cfg = loadConfig(ds.config);
  const bank = readBankFiles(ds.bank.map((f) => ({ name: f.name, raw: readRaw(f.text) })), cfg);
  const { cls } = classify(bank.tx, asg, cfg);
  const settle = applyCodeNotes(addRemarks(settleAll(cls, cfg), cfg), asg);
  const bundles = findBundles(cls, cfg);
  const byKey = new Map(cls.map((c) => [c.tx_key, c]));
  const openBundles = bundles.filter((b) => ["남음", "일부 남음"].includes(bundleState(b, byKey)));
  const newKeys = new Set(Object.values(settle.units).flatMap((r) => r.rows.filter((x) => x.신규코드).map((x) => x.tx_key)));
  return { cfg, bank, cls, settle, bundles, byKey, todoKeys: todoFor(cls, bundles, newKeys), openBundles };
}


interface Ctx {
  ds: Dataset | null;
  asg: Assignment[];
  d: Derived | null;
  error: string | null;
  canUndo: boolean;
  start: (ds: Dataset, asg?: Assignment[]) => void;
  reset: () => void;
  /** 여러 거래를 한 번에 정한다 (KEEP 이나 없는 칸은 그대로) */
  assign: (keys: string[], patch: Patch, note?: string) => void;
  setCodeNote: (unit: string, code: string, text: string) => void;
  undo: () => string | null;
  importAssignments: (csv: string) => void;
  /** 정리 기록을 통째로 바꾼다 (영수증으로 정하기 등, 되돌리기 가능) */
  replaceAsg: (next: Assignment[], note: string) => void;
  receipts: Receipt[];
  setReceipts: (r: Receipt[]) => void;
}
const C = createContext<Ctx | null>(null);
export const useApp = () => useContext(C)!;

export function AppProvider({ children }: { children: ReactNode }) {
  const init = load();
  const [ds, setDs] = useState<Dataset | null>(init?.ds ?? null);
  const [asg, setAsg] = useState<Assignment[]>(init?.asg ?? []);
  const [receipts, setReceipts] = useState<Receipt[]>(init?.receipts ?? []);
  // 되돌리기 기록과 최신 정리 기록은 ref 로도 들고 있는다 (알림 안의 '되돌리기'가 예전 화면의 함수를 불러도 맞게)
  const histRef = useRef<{ asg: Assignment[]; note: string }[]>([]);
  const asgRef = useRef<Assignment[]>(asg);
  const [histLen, setHistLen] = useState(0);
  const setBoth = (a: Assignment[]) => { asgRef.current = a; setAsg(a); };

  useEffect(() => save(ds ? { ds, asg, receipts } : null), [ds, asg, receipts]);

  const derived = useMemo(() => {
    if (!ds) return { d: null, error: null };
    try { return { d: derive(ds, asg), error: null }; } catch (e) { return { d: null, error: (e as Error).message }; }
  }, [ds, asg]);

  const push = useCallback((next: Assignment[], note: string) => {
    histRef.current = [...histRef.current.slice(-29), { asg: asgRef.current, note }];
    setHistLen(histRef.current.length);
    setBoth(next);
  }, []);

  const assign = useCallback((keys: string[], patch: Patch, note = "정하기") => {
    const d = derived.d;
    if (!d || !keys.length) return;
    push(applyPatch(asgRef.current, keys, patch, d.byKey), note);
  }, [derived.d, push]);

  const setCodeNote = useCallback((unit: string, code: string, text: string) => {
    const rest = asgRef.current.filter((a) => !(isCodeNote(a) && a.거래일시 === unit && a.순번 === code));
    const t = text.trim();
    push(t ? [...rest, { 통장: CODE_NOTE_ACC, 거래일시: unit, 거래금액: "0", 순번: code, 행사: "", 항목: "", 처리: "일반", 상계그룹: "", 확인완료: "", 비고: t, 설명: "" }] : rest, "비고 고치기");
  }, [push]);

  const undo = useCallback(() => {
    const last = histRef.current[histRef.current.length - 1];
    if (!last) return null;
    histRef.current = histRef.current.slice(0, -1);
    setHistLen(histRef.current.length);
    setBoth(last.asg);
    return last.note;
  }, []);

  const value: Ctx = {
    ds, asg, d: derived.d, error: derived.error, canUndo: histLen > 0,
    start: (nds, a = []) => { setDs(nds); setBoth(a); setReceipts([]); histRef.current = []; setHistLen(0); },
    reset: () => { setDs(null); setBoth([]); setReceipts([]); histRef.current = []; setHistLen(0); },
    assign, setCodeNote, undo,
    importAssignments: (csv) => push(loadAssignments(csv), "정리 기록 가져오기"),
    replaceAsg: (next, note) => push(next, note),
    receipts, setReceipts,
  };
  return <C.Provider value={value}>{children}</C.Provider>;
}

export const exampleAssignments = () => loadAssignments(EXAMPLE.assignments);
export const fileToDataset = (files: { name: string; text: string }[], config: Record<string, string>): Dataset =>
  ({ kind: "mine", label: files.map((f) => f.name).join(", "), config, bank: files });
