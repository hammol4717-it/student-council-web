// 학기 설정: 기준표(통장·결산안 목록·예산·코드표·문서 정보·분류 규칙)를 화면에서 고친다. 저장할 때 R 과 같은 규칙으로 검사한다.
import { useEffect, useMemo, useState } from "react";
import JSZip from "jszip";
import { useApp } from "../state/store";
import { loadConfig, type Config, type Row } from "../engine/config";
import { addEvent, CONFIG_SCHEMA, configToFiles, setTitleYear, validateConfig } from "../engine/configEdit";
import { decodeKr } from "../engine/csv";
import { PRESETS, type PresetId } from "../presets";
import { download, Help, useToast } from "../lib/ui";
import { budgetToConfig, readBudget } from "../engine/budget";

type TName = keyof typeof CONFIG_SCHEMA;
const DOC_KEYS = ["학생회명", "작성직함", "작성자", "검토", "결재", "기록물관리자"];
const LABEL: Partial<Record<TName, string>> = { accounts: "통장", units: "결산안 목록 (행사)", codes: "예산·코드표", rules: "분류 규칙", items_standard: "표준 항목표", settings: "설정 전체" };

function Table({ name, rows, onChange, filter }: { name: TName; rows: Row[]; onChange: (r: Row[]) => void; filter?: (r: Row) => boolean }) {
  const cols = CONFIG_SCHEMA[name];
  const idx = rows.map((r, i) => ({ r, i })).filter(({ r }) => !filter || filter(r));
  const set = (i: number, c: string, v: string) => onChange(rows.map((r, k) => (k === i ? { ...r, [c]: v } : r)));
  return (
    <div className="tablewrap cfgtab">
      <table className="grid small">
        <thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}<th /></tr></thead>
        <tbody>
          {idx.map(({ r, i }) => (
            <tr key={i}>
              {cols.map((c) => <td key={c}><input value={r[c] ?? ""} onChange={(e) => set(i, c, e.target.value)} /></td>)}
              <td><button className="link danger" title="이 줄 지우기" onClick={() => onChange(rows.filter((_, k) => k !== i))}>✕</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="small" onClick={() => onChange([...rows, Object.fromEntries(cols.map((c) => [c, ""]))])}>+ 줄 더하기</button>
    </div>
  );
}

export function Settings() {
  const { ds, d, updateDataset, team } = useApp();
  const toast = useToast();
  const saved = useMemo(() => (ds ? loadConfig(ds.config) : null), [ds]);
  const [cfg, setCfg] = useState<Config | null>(saved);
  const [problems, setProblems] = useState<string[]>([]);
  const [sys, setSys] = useState<string>("");
  const [newEv, setNewEv] = useState({ name: "", acc: "" });
  const [bud, setBud] = useState<{ file: string; title: string; n: string; next: Config; changes: { 무엇: string; 내용: string }[] } | { error: string } | null>(null);
  useEffect(() => { setCfg(saved); setProblems([]); }, [saved]);
  if (!ds || !cfg || !saved) return <p className="muted">먼저 ① 통장 내역을 올리세요. 학기 설정은 올린 데이터의 기준표를 고칩니다.</p>;

  const dirty = JSON.stringify(cfg) !== JSON.stringify(saved);
  const readOnly = !!team && team.role !== "국장";
  const put = (name: TName, rows: Row[]) => setCfg({ ...cfg, [name]: rows });
  const setting = (k: string) => cfg.settings.find((s) => s.키 === k)?.값 ?? "";
  const setSetting = (k: string, v: string) => put("settings", cfg.settings.some((s) => s.키 === k) ? cfg.settings.map((s) => (s.키 === k ? { ...s, 값: v } : s)) : [...cfg.settings, { 키: k, 값: v, 설명: "" }]);
  const systems = [...new Set(cfg.codes.map((c) => c.코드체계))];
  const txYears = [...new Set((d?.cls ?? []).map((c) => c.dt_str.slice(0, 4)))];
  const titleYears = [...new Set(cfg.units.map((u) => /(19|20)[0-9]{2}(?=년)/.exec(u.문서제목)?.[0]).filter(Boolean))] as string[];
  const yearFix = txYears.length === 1 && titleYears.some((y) => y !== txYears[0]) ? txYears[0] : null;

  async function save() {
    const p = validateConfig(cfg!);
    setProblems(p);
    if (p.length) { toast({ msg: `고칠 곳 ${p.length}가지가 있어 저장하지 않았습니다.` }); return; }
    try { await updateDataset({ ...ds!, config: configToFiles(cfg!) }, "학기 설정을 저장했습니다. 결산을 다시 계산했습니다."); }
    catch (e) { toast({ msg: (e as Error).message }); }
  }
  async function exportZip() {
    const z = new JSZip();
    for (const [f, t] of Object.entries(configToFiles(cfg!))) z.file(`config/${f}`, t);
    download("학기설정_config.zip", await z.generateAsync({ type: "uint8array" }), "application/zip");
  }
  // 예산안 한글 파일(.hwp·.hwpx) → 예산·코드표와 결산안 목록 (engine/budget.ts, R 15_budget.R 과 같은 규칙)
  async function onBudget(list: FileList | null) {
    const f = list?.[0];
    if (!f) return;
    try {
      const b = await readBudget(f.name, new Uint8Array(await f.arrayBuffer()));
      const x = budgetToConfig(b, cfg!);
      setBud({ file: f.name, title: b.제목 || f.name, n: `세입 ${b.세입.length}줄 · 세출 ${b.세출.length}줄`, next: x.cfg, changes: x.changes });
    } catch (e) { setBud({ error: (e as Error).message }); }
  }
  async function importFiles(list: FileList | null) {
    if (!list?.length) return;
    const files: Record<string, string> = { ...ds!.config };
    for (const f of [...list]) {
      if (/\.zip$/i.test(f.name)) {
        const z = await JSZip.loadAsync(await f.arrayBuffer());
        for (const e of Object.values(z.files)) if (/\.csv$/i.test(e.name)) files[e.name.split("/").pop()!] = decodeKr(await e.async("uint8array"));
      } else if (/\.csv$/i.test(f.name)) files[f.name] = decodeKr(new Uint8Array(await f.arrayBuffer()));
    }
    try { setCfg(loadConfig(files)); toast({ msg: "가져왔습니다. 확인한 뒤 '저장'을 누르세요." }); } catch (e) { toast({ msg: (e as Error).message }); }
  }

  return (
    <section className="settings">
      <h2>학기 설정 <Help text="새 학기마다 바뀌는 것(통장 끝자리, 행사, 예산·코드)을 여기서 고칩니다. 코드는 고치지 않습니다. R 버전의 config/ 폴더와 같은 파일입니다." /></h2>
      {readOnly && <p className="notice">팀 공간의 학기 설정은 국장만 바꿀 수 있습니다. 지금은 보기만 됩니다.</p>}
      <div className="row">
        <button className="primary" disabled={!dirty || readOnly} onClick={save}>저장{dirty ? " (바뀐 것 있음)" : ""}</button>
        <button disabled={!dirty} onClick={() => { setCfg(saved); setProblems([]); }}>저장 전으로</button>
        <span className="spacer" />
        <select value="" onChange={(e) => { const id = e.target.value as PresetId; if (id && confirm(`기준표를 '${PRESETS[id].label}'로 바꿀까요? (저장해야 반영)`)) setCfg(loadConfig(PRESETS[id].files)); }}>
          <option value="">기준표 묶음 불러오기…</option>
          {(Object.keys(PRESETS) as PresetId[]).map((k) => <option key={k} value={k}>{PRESETS[k].label}</option>)}
        </select>
        <button onClick={exportZip}>기준표 받기 (zip)</button>
        <label className="filebtn">기준표 가져오기<input type="file" accept=".zip,.csv" multiple hidden onChange={(e) => { importFiles(e.target.files); e.target.value = ""; }} /></label>
      </div>
      {problems.length > 0 && <ul className="warns error">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {yearFix && <p className="notice">거래는 {yearFix}년인데 결산안 제목은 {titleYears.join("·")}년입니다. <button onClick={() => setCfg(setTitleYear(cfg, yearFix))}>제목을 {yearFix}년으로 바꾸기</button></p>}

      <div className="card budget">
        <div className="card-title">예산안 한글 파일로 채우기</div>
        <p className="muted small">학교 예산안 양식([별지 제1호]) 한글 파일(.hwp 또는 .hwpx)을 올리면 예산·코드표(코드·세부내역·예산액)와 결산안 목록(행사)을 예산안에 맞춥니다. 무엇이 바뀌는지 먼저 보여 주고, 넣은 뒤에도 '저장'을 눌러야 저장됩니다.</p>
        <label className="filebtn">예산안 고르기<input type="file" accept=".hwp,.hwpx" hidden disabled={readOnly} onChange={(e) => { onBudget(e.target.files); e.target.value = ""; }} /></label>
        {bud && "error" in bud && <p className="error small">예산안을 읽지 못했습니다: {bud.error}</p>}
        {bud && !("error" in bud) && (
          <div className="budget-preview">
            <p><b>{bud.title}</b> — {bud.n}을 읽었습니다.</p>
            {bud.changes.length ? (
              <table className="grid small"><thead><tr><th>무엇</th><th>내용</th></tr></thead>
                <tbody>{bud.changes.map((c, i) => <tr key={i}><td className="nowrap">{c.무엇}</td><td>{c.내용}</td></tr>)}</tbody></table>
            ) : <p className="muted small">지금 학기 설정과 같습니다. 바뀌는 것이 없습니다.</p>}
            {bud.changes.length > 0 && <div className="row">
              <button className="primary" disabled={readOnly} onClick={() => { setCfg(bud.next); setBud(null); toast({ msg: "예산안 내용을 표에 넣었습니다. 결산안 목록·예산·코드표를 확인하고 '저장'을 누르세요." }); }}>이대로 학기 설정에 넣기 ({bud.changes.length}곳)</button>
              <button className="ghost" onClick={() => setBud(null)}>닫기</button></div>}
          </div>
        )}
      </div>

      <h3>문서 정보 <span className="muted small">한글 결산안 머리 칸에 들어갑니다</span></h3>
      <div className="form4">
        {DOC_KEYS.map((k) => <label key={k}>{k}<input value={setting(k)} onChange={(e) => setSetting(k, e.target.value)} /></label>)}
      </div>

      <h3>1. 통장 <span className="muted small">카카오뱅크 계좌 끝 4자리로 어느 통장 파일인지 압니다</span></h3>
      <Table name="accounts" rows={cfg.accounts} onChange={(r) => put("accounts", r)} />

      <h3>2. 결산안 목록 <span className="muted small">반기 결산안 1부 + 행사마다 1부. 순서는 이월(앞 행사 잔액)이 이어지는 순서. 날짜는 넣지 않습니다</span></h3>
      <Table name="units" rows={cfg.units} onChange={(r) => put("units", r)} />
      <div className="row">
        <input placeholder="새 행사 이름 (예: 성년의 날)" value={newEv.name} onChange={(e) => setNewEv({ ...newEv, name: e.target.value })} style={{ maxWidth: 240 }} />
        <select value={newEv.acc} onChange={(e) => setNewEv({ ...newEv, acc: e.target.value })} style={{ maxWidth: 160 }}>
          <option value="">통장 고르기</option>{cfg.accounts.map((a) => <option key={a.통장}>{a.통장}</option>)}
        </select>
        <button disabled={!newEv.name.trim() || !newEv.acc || cfg.units.some((u) => u.결산단위 === newEv.name.trim())}
          onClick={() => { setCfg(addEvent(cfg, newEv.name.trim(), newEv.acc)); setSys(newEv.name.trim()); setNewEv({ name: "", acc: "" }); }}>+ 새 행사 (표준 항목으로 코드까지)</button>
      </div>

      <h3>3. 예산·코드표 <span className="muted small">예산안의 코드·항목·예산액. 행사를 고르면 그 행사 것만 보입니다</span></h3>
      <select value={sys} onChange={(e) => setSys(e.target.value)} style={{ maxWidth: 260 }}>
        <option value="">모든 결산안 ({cfg.codes.length}줄)</option>
        {systems.map((s) => <option key={s} value={s}>{s} ({cfg.codes.filter((c) => c.코드체계 === s).length}줄)</option>)}
      </select>
      <Table name="codes" rows={cfg.codes} onChange={(r) => put("codes", r)} filter={sys ? (r) => r.코드체계 === sys : undefined} />

      <details>
        <summary>고급: 분류 규칙 · 표준 항목표 · 설정 전체</summary>
        {(["rules", "items_standard", "settings"] as TName[]).map((n) => (
          <div key={n}><h4>{LABEL[n]}</h4><Table name={n} rows={cfg[n]} onChange={(r) => put(n, r)} /></div>
        ))}
      </details>
    </section>
  );
}
