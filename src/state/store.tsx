// 앱 상태: 올린 통장 파일 + 기준표 + 정리 기록(사람이 정한 것). 결산은 매번 다시 계산한다.
// 결산 공간(팀 공간): 로그인한 부원끼리 Supabase 로 공유하고, 바뀐 줄만 서버에 보낸다. 브라우저에는 저장하지 않는다.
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
import { createWorkspace, deleteReceipts, fetchRows, listReceipts, loadWorkspace, myEmail, photoUrls, receiptKey, saveRows, subscribe, updateDataset, upsertReceipts, uploadPhoto, type Row } from "../lib/team";
import { applyRemote, applySaveResult, diffRows } from "../lib/teamSync";
import { applyRefundPairs, autoRefundPairs, rejectRefundPairs } from "../engine/status";
export { bundleState };

export interface Dataset {
  kind: "example" | "mine";
  label: string;
  config: Record<string, string>;
  bank: { name: string; text: string }[];
}

export { KEEP };
export type { Patch };

// 예전 '혼자 쓰기'가 브라우저에 남긴 저장분은 지운다
try { localStorage.removeItem("scf.web.v1"); } catch { /* 없어도 됨 */ }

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
  /** 영수증 목록 바꾸기. photos = 새로 읽은 사진(팀 공간이면 서버에 올림) */
  setReceipts: (r: Receipt[], photos?: Record<string, Blob>) => void;
  /** 영수증 사진 주소 (행사/사진 → 보기 주소) */
  photos: Record<string, string>;
  /** 학기 설정·통장 파일 바꾸기 (팀 공간이면 국장만) */
  updateDataset: (next: Dataset, note: string) => Promise<void>;
  // ---- 팀 공간 ----
  team: TeamState | null;
  people: { email: string; where: string }[];
  canEdit: boolean;
  syncing: boolean;
  notice: string | null;
  clearNotice: () => void;
  openTeam: (id: string) => Promise<void>;
  createTeam: (name: string, ds?: Dataset, asg?: Assignment[]) => Promise<string>;
  leaveTeam: () => void;
  setWhere: (w: string) => void;
  /** 통장 파일을 열 때 자동으로 정한 환불 쌍 (알림과 '환불이 아니면 되돌리기') */
  autoRefund: { keys: string[]; text: string } | null;
  rejectAutoRefund: (keys: string[]) => void;
  clearAutoRefund: () => void;
}
export interface TeamState { id: string; name: string; role: string; me: string }
const C = createContext<Ctx | null>(null);
export const useApp = () => useContext(C)!;

export function AppProvider({ children }: { children: ReactNode }) {
  const [ds, setDs] = useState<Dataset | null>(null);
  const [asg, setAsg] = useState<Assignment[]>([]);
  const [receipts, setReceiptsState] = useState<Receipt[]>([]);
  const rcRef = useRef<Receipt[]>(receipts);
  const setRc = (r: Receipt[]) => { rcRef.current = r; setReceiptsState(r); };
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const photoPath = useRef<Map<string, string>>(new Map());   // 행사/사진 → 저장소 경로 (팀 공간)
  // 되돌리기 기록과 최신 정리 기록은 ref 로도 들고 있는다 (알림 안의 '되돌리기'가 예전 화면의 함수를 불러도 맞게)
  const histRef = useRef<{ asg: Assignment[]; note: string }[]>([]);
  const asgRef = useRef<Assignment[]>(asg);
  const [histLen, setHistLen] = useState(0);
  const setBoth = (a: Assignment[]) => { asgRef.current = a; setAsg(a); };
  const [team, setTeam] = useState<TeamState | null>(null);
  const teamRef = useRef<TeamState | null>(null);
  const verRef = useRef<Map<string, number>>(new Map());
  const subRef = useRef<ReturnType<typeof subscribe> | null>(null);
  const [people, setPeople] = useState<{ email: string; where: string }[]>([]);
  const [syncing, setSyncing] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);


  // 팀 공간: 바뀐 줄만 서버에 저장 (내가 본 버전과 다르면 다른 부원 값이 이긴다)
  const sync = useCallback((prev: Assignment[], next: Assignment[]) => {
    const t = teamRef.current;
    if (!t) return;
    const rows = diffRows(prev, next, verRef.current);
    if (!rows.length) return;
    setSyncing((n) => n + 1);
    saveRows(t.id, rows).then(async ({ conflicts, versions }) => {
      const fresh = conflicts.length ? await fetchRows(t.id, conflicts) : [];
      setBoth(applySaveResult(asgRef.current, verRef.current, versions, conflicts, fresh));
      if (conflicts.length) setNotice(`다른 부원이 방금 고친 거래 ${conflicts.length}건은 그 사람이 정한 값으로 두었습니다.`);
    }).catch((e: Error) => setNotice(`서버에 저장하지 못했습니다: ${e.message}`)).finally(() => setSyncing((n) => n - 1));
  }, []);

  // 다른 부원의 변경이 오면 반영
  const onRemote = useCallback((r: Row | { key: string; deleted: true }) => {
    const next = applyRemote(asgRef.current, verRef.current, r);
    if (next) setBoth(next);
  }, []);
  // 영수증 사진 주소를 받아 둔다 (비공개 저장소의 1시간짜리 주소)
  const refreshPhotos = useCallback(async (paths: Map<string, string>) => {
    const want = [...paths.entries()];
    if (!want.length) return;
    try {
      const urls = await photoUrls(want.map(([, p]) => p));
      setPhotos((cur) => ({ ...cur, ...Object.fromEntries(want.filter(([, p]) => urls[p]).map(([k, p]) => [k, urls[p]])) }));
    } catch { /* 사진 주소를 못 받아도 표는 보인다 */ }
  }, []);
  const onRemoteReceipt = useCallback((r: { key: string; deleted: true } | { key: string; data: Receipt; photo: string | null }) => {
    if ("deleted" in r) { setRc(rcRef.current.filter((x) => receiptKey(x) !== r.key)); photoPath.current.delete(r.key); return; }
    setRc([...rcRef.current.filter((x) => receiptKey(x) !== r.key), r.data]);
    if (r.photo && photoPath.current.get(r.key) !== r.photo) { photoPath.current.set(r.key, r.photo); void refreshPhotos(new Map([[r.key, r.photo]])); }
  }, [refreshPhotos]);

  const openTeam = useCallback(async (id: string) => {
    const w = await loadWorkspace(id);
    const me = await myEmail();
    subRef.current?.close();
    verRef.current = new Map(w.rows.map((r) => [r.key, r.version]));
    const t = { id, name: w.name, role: w.role, me };
    teamRef.current = t;
    setTeam(t);
    setDs(w.ds);
    setBoth(w.rows.map((r) => r.data));
    histRef.current = []; setHistLen(0);
    let rcs: { key: string; data: Receipt; photo: string | null }[] = [];
    try { rcs = await listReceipts(id); } catch { /* 영수증 표가 아직 없는 서버 */ }
    setRc(rcs.map((r) => r.data));
    photoPath.current = new Map(rcs.filter((r) => r.photo).map((r) => [r.key, r.photo!]));
    setPhotos({});
    void refreshPhotos(photoPath.current);
    subRef.current = subscribe(id, me, { onRow: onRemote, onPeople: setPeople, onReceipt: onRemoteReceipt, onDataset: (nds) => setDs(nds) });
  }, [onRemote, onRemoteReceipt, refreshPhotos]);

  const leaveTeam = useCallback(() => {
    subRef.current?.close(); subRef.current = null;
    teamRef.current = null; setTeam(null); setPeople([]);
    setDs(null); setBoth([]); setRc([]); setPhotos({}); photoPath.current = new Map();
    histRef.current = []; setHistLen(0);
  }, []);
  useEffect(() => () => subRef.current?.close(), []);

  const derived = useMemo(() => {
    if (!ds) return { d: null, error: null };
    try { return { d: derive(ds, asg), error: null }; } catch (e) { return { d: null, error: (e as Error).message }; }
  }, [ds, asg]);

  const push = useCallback((next: Assignment[], note: string) => {
    if (teamRef.current?.role === "회장단") { setNotice("회장단은 보기만 할 수 있습니다."); return; }
    const prev = asgRef.current;
    histRef.current = [...histRef.current.slice(-29), { asg: prev, note }];
    setHistLen(histRef.current.length);
    setBoth(next);
    sync(prev, next);
  }, [sync]);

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

  // 통장 파일(데이터)이 열리거나 바뀌면, 서로 하나씩만 맞는 환불 쌍을 '잘못 결제 후 환불'로 자동으로 정한다
  const [autoRefund, setAutoRefund] = useState<{ keys: string[]; text: string } | null>(null);
  const autoDone = useRef<Dataset | null>(null);
  useEffect(() => {
    const d = derived.d;
    if (!d || !ds || autoDone.current === ds) return;
    autoDone.current = ds;
    if (teamRef.current?.role === "회장단") return;
    const pairs = autoRefundPairs(d.cls, asgRef.current);
    if (!pairs.length) return;
    const r = applyRefundPairs(asgRef.current, pairs, d.byKey);
    push(r.asg, "환불 쌍 자동 적용");
    setAutoRefund({ keys: r.keys, text: `환불 쌍 ${pairs.length}개를 '잘못 결제 후 환불'로 자동으로 정했습니다: ${pairs.map((p) => `${p.출금일시.slice(5, 10)} ${p.금액.toLocaleString("en-US")}원`).join(", ")}` });
  }, [derived.d, ds, push]);

  const undo = useCallback(() => {
    const last = histRef.current[histRef.current.length - 1];
    if (!last) return null;
    histRef.current = histRef.current.slice(0, -1);
    setHistLen(histRef.current.length);
    const prev = asgRef.current;
    setBoth(last.asg);
    sync(prev, last.asg);
    return last.note;
  }, [sync]);

  const value: Ctx = {
    ds, asg, d: derived.d, error: derived.error, canUndo: histLen > 0,
    start: (nds, a = []) => { setDs(nds); setBoth(a); setRc([]); setPhotos({}); histRef.current = []; setHistLen(0); },
    reset: () => { setDs(null); setBoth([]); setRc([]); setPhotos({}); histRef.current = []; setHistLen(0); },
    assign, setCodeNote, undo,
    importAssignments: (csv) => push(loadAssignments(csv), "정리 기록 가져오기"),
    replaceAsg: (next, note) => push(next, note),
    receipts, photos,
    setReceipts: (next, blobs = {}) => {
      const prev = rcRef.current;
      setRc(next);
      const local = Object.fromEntries(Object.entries(blobs).map(([k, b]) => [k, URL.createObjectURL(b)]));
      if (Object.keys(local).length) setPhotos((cur) => ({ ...cur, ...local }));
      const t = teamRef.current;
      if (!t) return;
      if (t.role === "회장단") { setNotice("회장단은 보기만 할 수 있습니다."); return; }
      const pm = new Map(prev.map((r) => [receiptKey(r), r])), nm = new Map(next.map((r) => [receiptKey(r), r]));
      const changed = [...nm].filter(([k, r]) => JSON.stringify(pm.get(k)) !== JSON.stringify(r));
      const gone = [...pm.keys()].filter((k) => !nm.has(k));
      setSyncing((n) => n + 1);
      (async () => {
        const rows = [];
        for (const [k, r] of changed) {
          let p = photoPath.current.get(k) ?? null;
          if (blobs[k]) { p = await uploadPhoto(t.id, blobs[k]); photoPath.current.set(k, p); }
          rows.push({ key: k, data: r, photo: p });
        }
        await upsertReceipts(t.id, rows);
        await deleteReceipts(t.id, gone, gone.map((k) => photoPath.current.get(k)).filter((x): x is string => !!x));
        gone.forEach((k) => photoPath.current.delete(k));
      })().catch((e: Error) => setNotice(`영수증을 서버에 저장하지 못했습니다: ${e.message}`)).finally(() => setSyncing((n) => n - 1));
    },
    updateDataset: async (next, note) => {
      const t = teamRef.current;
      if (t) {
        if (t.role !== "국장") throw new Error("팀 공간의 학기 설정·통장 파일은 국장만 바꿀 수 있습니다.");
        await updateDataset(t.id, next);
      }
      setDs(next);
      setNotice(note);
    },
    team, people, canEdit: !team || team.role !== "회장단", syncing: syncing > 0, notice, clearNotice: () => setNotice(null),
    openTeam, leaveTeam,
    createTeam: async (name, nds, nasg) => {
      const d0 = nds ?? ds;
      if (!d0) throw new Error("먼저 데이터를 고르세요.");
      const id = await createWorkspace(name, d0, nasg ?? asgRef.current);
      await openTeam(id);
      return id;
    },
    setWhere: (w) => subRef.current?.where(w),
    autoRefund,
    rejectAutoRefund: (keys) => { push(rejectRefundPairs(asgRef.current, keys), "자동 환불 짝 되돌리기"); setAutoRefund(null); },
    clearAutoRefund: () => setAutoRefund(null),
  };
  return <C.Provider value={value}>{children}</C.Provider>;
}

export const exampleAssignments = () => loadAssignments(EXAMPLE.assignments);
export const fileToDataset = (files: { name: string; text: string }[], config: Record<string, string>): Dataset =>
  ({ kind: "mine", label: files.map((f) => f.name).join(", "), config, bank: files });
