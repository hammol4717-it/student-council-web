import { useMemo, useRef, useState } from "react";
import { exampleAssignments, exampleDataset, fileToDataset, useApp } from "../state/store";
import { decodeKr, gridToCsv } from "../engine/csv";
import { readXlsxRaw } from "../engine/xlsx";
import { assignmentsCsv } from "../engine/assign";
import { loadConfig } from "../engine/config";
import { configToFiles, setAccountLast4, setTitleYear } from "../engine/configEdit";
import { summariseAccounts } from "../engine/read";
import { classify } from "../engine/classify";
import { findBundles } from "../engine/bundles";
import { workload } from "../engine/flow";
import { PRESETS, type PresetId } from "../presets";
import { download, Help, useToast, won } from "../lib/ui";

const readText = async (f: File) => decodeKr(new Uint8Array(await f.arrayBuffer()));
export async function readBankFile(f: File) {
  return { name: f.name, text: /\.xlsx$/i.test(f.name) ? gridToCsv(await readXlsxRaw(new Uint8Array(await f.arrayBuffer()))) : await readText(f) };
}

/** 이번 학기 작업량: 규칙이 알아서 / 묶음으로 한 번에 / 한 건씩 (아무것도 안 정했을 때 기준) */
export function WorkloadPanel() {
  const { d } = useApp();
  const w = useMemo(() => {
    if (!d) return [];
    const { cls } = classify(d.bank.tx, [], d.cfg);
    return workload(cls, findBundles(cls, d.cfg));
  }, [d]);
  if (!w.length) return null;
  const tot = w.reduce((s, x) => ({ 전체: s.전체 + x.전체, 규칙: s.규칙 + x.규칙, 묶음: s.묶음 + x.묶음, 한건씩: s.한건씩 + x.한건씩, 묶음수: s.묶음수 + x.묶음수 }), { 전체: 0, 규칙: 0, 묶음: 0, 한건씩: 0, 묶음수: 0 });
  const pct = (n: number, t: number) => (t ? Math.round((n / t) * 1000) / 10 : 0);
  const rows = [...w, { 통장: "합계", ...tot }];
  return (
    <div className="workload">
      <h3>이번 학기 작업량 <Help text="아무것도 정하지 않았을 때 기준. 규칙 = 이자·캐시백·수수료·0원·가승인처럼 알아서 정해지는 거래, 묶음 = 같은 금액 입금·같은 가게·택시·환불 송금처럼 묶음 하나로 한 번에 정하는 거래, 한 건씩 = 사람이 하나씩 판단할 거래" /></h3>
      <p className="muted small">거래 {tot.전체}건 중 사람이 하나씩 판단할 거래는 <b>{tot.한건씩}건({pct(tot.한건씩, tot.전체)}%)</b>입니다. 나머지는 규칙이 알아서 정하거나({pct(tot.규칙, tot.전체)}%), 묶음 {tot.묶음수}개로 한 번에 정합니다({pct(tot.묶음, tot.전체)}%).</p>
      {rows.map((x) => (
        <div key={x.통장} className="wl-row">
          <span className="wl-name">{x.통장} <span className="muted">{x.전체}건</span></span>
          <span className="wl-bar" role="img" aria-label={`규칙 ${x.규칙}, 묶음 ${x.묶음}, 한 건씩 ${x.한건씩}`}>
            {x.규칙 > 0 && <span className="seg s-auto" style={{ flexGrow: x.규칙 }} title={`규칙 ${x.규칙}건`} />}
            {x.묶음 > 0 && <span className="seg s-bundle" style={{ flexGrow: x.묶음 }} title={`묶음 ${x.묶음}건`} />}
            {x.한건씩 > 0 && <span className="seg s-hand" style={{ flexGrow: x.한건씩 }} title={`한 건씩 ${x.한건씩}건`} />}
          </span>
          <span className="wl-nums small">규칙 {x.규칙} · 묶음 {x.묶음} · <b>한 건씩 {x.한건씩}</b></span>
        </div>
      ))}
      <div className="wl-legend small"><span><i className="s-auto" />규칙이 알아서</span><span><i className="s-bundle" />묶음으로 한 번에</span><span><i className="s-hand" />한 건씩 판단</span></div>
    </div>
  );
}

export function Upload({ go }: { go: (tab: string) => void }) {
  const { ds, d, error, start, reset, asg, importAssignments, updateDataset, team } = useApp();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const moreRef = useRef<HTMLInputElement>(null);
  const asgRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [preset, setPreset] = useState<PresetId>("2027");

  async function onFiles(list: FileList | null) {
    if (!list?.length) return;
    const fs = [...list].filter((f) => /\.(csv|xlsx)$/i.test(f.name));
    if (!fs.length) { toast({ msg: "카카오뱅크 거래내역 파일(.xlsx 또는 .csv)을 골라 주세요." }); return; }
    setBusy(true);
    const files: { name: string; text: string }[] = [];
    for (const f of fs) { try { files.push(await readBankFile(f)); } catch (e) { toast({ msg: `${f.name}: ${(e as Error).message}` }); } }
    setBusy(false);
    if (!files.length) return;
    start(fileToDataset(files, PRESETS[preset].files));
  }
  // 지금 데이터에 통장 파일 더하기 (같은 이름이면 바꿈). 같은 통장의 다른 파일은 남겨 두고 읽을 때 합친다 (겹친 거래는 한 번만)
  async function onMore(list: FileList | null) {
    if (!list?.length || !ds) return;
    const add: { name: string; text: string }[] = [];
    for (const f of [...list]) { try { add.push(await readBankFile(f)); } catch (e) { toast({ msg: `${f.name}: ${(e as Error).message}` }); } }
    const bank = [...ds.bank.filter((b) => !add.some((a) => a.name === b.name)), ...add];
    try { await updateDataset({ ...ds, kind: "mine", label: bank.map((b) => b.name).join(", "), bank }, `통장 파일 ${add.length}개를 올렸습니다. 같은 통장의 전에 올린 파일과 합칩니다 (겹친 기간의 거래는 한 번만). 정한 내용은 그대로입니다.`); }
    catch (e) { toast({ msg: (e as Error).message }); }
  }
  async function fixConfig(f: (c: ReturnType<typeof loadConfig>) => ReturnType<typeof loadConfig>, note: string) {
    if (!ds) return;
    try { await updateDataset({ ...ds, config: configToFiles(f(loadConfig(ds.config))) }, note); } catch (e) { toast({ msg: (e as Error).message }); }
  }
  async function onAsg(list: FileList | null) {
    const f = list?.[0];
    if (!f) return;
    importAssignments(await readText(f));
    toast({ msg: `정리 기록 '${f.name}'을 가져왔습니다.` });
  }

  if (!ds || (!d && !error)) {
    return (
      <section className="start">
        <h2>통장 내역 올리기</h2>
        <p className="muted">카카오뱅크에서 내려받은 거래내역을 올리면, 거래를 정리해 학교 양식의 한글 결산안까지 만듭니다.</p>
        <div className="cards3">
          <button className="card big" onClick={() => { start(exampleDataset()); go("flow"); }}>
            <strong>2026 예시로 처음부터 정리해 보기</strong>
            <span>학생회비·비학생회비 통장 432건. 아무것도 정하지 않은 새 학기 상태에서 묶음 → 영수증 → 한 건씩 순서로 정리합니다.</span>
          </button>
          <button className="card big" onClick={() => { start(exampleDataset(), exampleAssignments()); go("download"); }}>
            <strong>정리가 끝난 2026 예시 보기</strong>
            <span>2026 실제 결산을 그대로 재현한 상태. 결산안 9부를 바로 미리 보고 한글 파일로 받습니다.</span>
          </button>
          <div className="card big mine">
            <strong>내 통장 파일로 시작</strong>
            <span>카카오뱅크 앱에서 받은 엑셀(.xlsx) 그대로, 또는 CSV. 두 통장이면 두 파일을 같이 고릅니다.</span>
            <label className="small">기준표 (행사·예산)
              <select value={preset} onChange={(e) => setPreset(e.target.value as PresetId)}>
                {(Object.keys(PRESETS) as PresetId[]).map((k) => <option key={k} value={k}>{PRESETS[k].label}</option>)}
              </select>
            </label>
            <button className="primary" onClick={() => fileRef.current?.click()} disabled={busy}>{busy ? "읽는 중…" : "파일 고르기"}</button>
          </div>
        </div>
        <input ref={fileRef} type="file" accept=".csv,.xlsx" multiple hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
        <p className="muted small">예시의 이름은 모두 '학생01'처럼 바꾼 익명입니다. 2026 예시는 실제 결산안과 55칸을 대조해 모두 일치합니다. 행사·예산은 올린 뒤 '학기 설정'에서 고칩니다.</p>
      </section>
    );
  }

  const txYears = [...new Set((d?.cls ?? []).map((c) => c.dt_str.slice(0, 4)))];
  const titleYears = d ? [...new Set(d.cfg.units.map((u) => /(19|20)[0-9]{2}(?=년)/.exec(u.문서제목)?.[0]).filter(Boolean))] as string[] : [];
  const yearFix = txYears.length === 1 && titleYears.some((y) => y !== txYears[0]) ? txYears[0] : null;
  const canChange = !team || team.role === "국장";
  return (
    <section>
      <h2>통장 내역 올리기</h2>
      {error && <p className="error">읽지 못했습니다: {error}</p>}
      {d && (
        <>
          <p><strong>{ds.label}</strong> — 거래 {d.cls.length}건을 읽었습니다.{" "}
            {d.cls.length > 0 && <button className="link" onClick={() => go("flow")}>② 거래 정리로 →</button>}</p>
          {d.bank.failed.length > 0 && (
            <div className="fixcard">
              <strong>올린 파일 확인</strong>
              {d.bank.failed.map((f) => (
                <div key={f.파일} className="fixrow">
                  <span className="error">✖ {f.파일}: {f.이유}</span>
                  {f.last4 && canChange && (
                    <span>이 파일은 <b>계좌 끝자리 {f.last4}</b> 통장입니다. 어느 통장인가요?{" "}
                      {d.cfg.accounts.map((a) => (
                        <button key={a.통장} onClick={() => fixConfig((c) => setAccountLast4(c, a.통장, f.last4!), `${a.통장} 통장의 계좌 끝자리를 ${f.last4}로 바꾸고 다시 읽었습니다.`)}>{a.통장}</button>
                      ))}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
          {yearFix && canChange && (
            <p className="notice">거래는 {yearFix}년인데 결산안 제목은 {titleYears.join("·")}년입니다.{" "}
              <button onClick={() => fixConfig((c) => setTitleYear(c, yearFix), `결산안 제목을 ${yearFix}년으로 바꿨습니다.`)}>결산안 제목을 {yearFix}년으로 바꾸기</button></p>
          )}
          {d.cls.length > 0 && (
            <table className="grid">
              <thead><tr><th>통장</th><th>파일</th><th>조회기간</th><th>거래</th><th>입금 합계</th><th>출금 합계</th><th>마지막 잔액</th><th>잔액 이어짐</th></tr></thead>
              <tbody>
                {summariseAccounts(d.bank.tx).map((a) => (
                  <tr key={a.통장}>
                    <td>{a.통장}</td><td>{d.bank.meta[a.통장]?.file}{d.bank.meta[a.통장]?.files && <span className="muted small"> (파일 {d.bank.meta[a.통장]!.files!.length}개를 합침 · 겹친 거래 {d.bank.meta[a.통장]!.overlap}건은 한 번만)</span>}</td><td>{d.bank.meta[a.통장]?.period}</td>
                    <td className="num">{a.거래수}</td><td className="num">{won(a.입금합계)}</td><td className="num">{won(a.출금합계)}</td>
                    <td className="num">{won(a.마지막잔액)}</td><td>{a.잔액연속 === "정상" ? "✔ 정상" : `✖ ${a.잔액연속}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {canChange && <div className="row"><button onClick={() => moreRef.current?.click()}>통장 파일 더 올리기·바꾸기</button><span className="muted small">같은 이름의 파일은 새 파일로 바뀌고, 정한 내용은 그대로 남습니다.</span></div>}
          <input ref={moreRef} type="file" accept=".csv,.xlsx" multiple hidden onChange={(e) => { onMore(e.target.files); e.target.value = ""; }} />
          <WorkloadPanel />
        </>
      )}
      <h3>정리 기록</h3>
      <p className="muted">{team ? "팀 공간에서는 정한 내용이 서버에 바로 저장되고 부원끼리 공유됩니다." : "정한 내용은 이 브라우저에 자동 저장됩니다."} 파일로 받아 두면 R 버전(student-council-finance)에서도 그대로 이어 갈 수 있습니다.</p>
      <div className="row">
        <button onClick={() => download("정리기록_assignments.csv", assignmentsCsv(asg), "text/csv")}>정리 기록 받기 (CSV)</button>
        <button onClick={() => asgRef.current?.click()}>정리 기록 가져오기</button>
        {!team && <button className="danger" onClick={() => { if (confirm("올린 파일과 정리 기록을 이 브라우저에서 지우고 처음으로 갈까요?")) reset(); }}>처음으로 (지우기)</button>}
      </div>
      <input ref={asgRef} type="file" accept=".csv" hidden onChange={(e) => onAsg(e.target.files)} />
    </section>
  );
}
