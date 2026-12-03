import { useState } from "react";
import { useApp } from "../state/store";
import { hwpxBytes, hwpxZip, titleCore, usagePeriod } from "../engine/hwpx";
import { assignmentsCsv } from "../engine/assign";
import { detailNoteRefs } from "../engine/remarks";
import { pairNote } from "../engine/settle";
import { download, useToast, won } from "../lib/ui";
import { clearLock, setLock, STATUS_LABEL, unitStatus, type UnitState } from "../engine/status";

const ST_ICON: Record<UnitState, string> = { "거래 없음": "·", "진행 중": "…", "끝난 듯": "⚑", 확정: "✔", "확정 뒤 바뀜": "⚠" };

export function Download() {
  const { d, asg, setCodeNote, replaceAsg, canEdit } = useApp();
  const toast = useToast();
  const units = d ? Object.values(d.settle.units) : [];
  const [sel, setSel] = useState<string>(units[0]?.unit.결산단위 ?? "");
  const [busy, setBusy] = useState(false);
  if (!d) return <p className="muted">먼저 ① 통장 내역을 올리세요.</p>;
  const r = d.settle.units[sel] ?? units[0];
  const un = d.cls.filter((c) => c.행사출처 === "미지정").length;
  const filled = units.filter((u) => u.rows.length > 0);   // 거래가 아직 없는 결산안은 받기·경고에서 뺀다
  const warnN = filled.reduce((s, u) => s + u.warnings.length, 0);
  const status = unitStatus(d.settle, d.bank.tx, asg);
  const st = status.find((s) => s.결산단위 === r.unit.결산단위)!;
  const changed = status.filter((s) => s.상태 === "확정 뒤 바뀜");

  async function all() {
    setBusy(true);
    try {
      download("한글결산안_전체.zip", await hwpxZip(filled, d!.cfg, d!.bank.meta), "application/zip");
    } finally { setBusy(false); }
  }
  async function one() {
    download(`${r.unit.결산단위}.hwpx`, await hwpxBytes(r, d!.cfg, d!.bank.meta[r.unit.통장]), "application/hwp+zip");
  }
  const notes = detailNoteRefs(r.detail.map((x) => x.비고표시 ?? ""));

  return (
    <section>
      <h2>결산안 받기</h2>
      <div className={`status ${un || warnN || changed.length ? "warn" : "good"}`}>
        {changed.length ? `⚠ 확정한 뒤 숫자가 바뀐 결산안: ${changed.map((c) => c.결산단위).join(", ")}. 이미 낸 결산안과 다릅니다 — 고친 것이 맞으면 다시 받고 '지금 숫자로 다시 확정'.`
          : un ? `✖ 구분 불가 거래 ${un}건이 남았습니다. 지금 받으면 결산안 맨 위에 빨간 '확인 필요' 칸이 들어갑니다.`
          : warnN ? `⚠ 결산안 경고 ${warnN}개 (③ 제출 전 확인에서 봅니다). 받은 결산안 맨 위에도 적힙니다.`
          : "✔ 고칠 것이 없습니다. 그대로 받아 한글에서 열면 됩니다."}
      </div>
      <div className="row">
        <button className="primary" onClick={all} disabled={busy}>{busy ? "만드는 중…" : `한글 결산안 ${filled.length}부 모두 받기 (zip)`}</button>
        <button onClick={() => download("정리기록_assignments.csv", assignmentsCsv(asg), "text/csv")}>정리 기록 받기 (CSV)</button>
      </div>
      <div className="units">
        {units.map((u) => { const s = status.find((x) => x.결산단위 === u.unit.결산단위)!; return (
          <button key={u.unit.결산단위} className={`ucard ${u.unit.결산단위 === r.unit.결산단위 ? "cur" : ""} st-${s.상태.replace(/ /g, "")}`} onClick={() => setSel(u.unit.결산단위)}>
            <strong>{u.unit.결산단위} <span className={`stchip st-${s.상태.replace(/ /g, "")}`}>{ST_ICON[s.상태]} {STATUS_LABEL[s.상태]}</span></strong>
            <span className="small muted">{u.unit.통장} · 거래 {u.rows.length}건</span>
            <span className="small">세입 {won(u.totals.세입)} / 세출 {won(u.totals.세출)}</span>
            <span className="small">잔액 <strong>{won(u.totals.잔액)}</strong>원 {u.recon.ok ? "✔" : "✖"}{u.rows.length && u.warnings.length ? ` ⚠${u.warnings.length}` : ""}</span>
          </button>
        ); })}
      </div>

      <article className="doc">
        <div className="dochead">
          <div className="muted small">{d.cfg.settings.find((s) => s.키 === "학생회명")?.값}</div>
          <h3>{r.unit.문서제목}</h3>
          <div className="row">
            {r.rows.length > 0 && <button onClick={one}>이 결산안만 받기 (.hwpx)</button>}
            {canEdit && r.rows.length > 0 && (st.상태 === "확정"
              ? <button onClick={() => replaceAsg(clearLock(asg, r.unit.결산단위), `${r.unit.결산단위} 확정 풀기`)}>확정 풀기</button>
              : <button className={st.상태 === "끝난 듯" || st.상태 === "확정 뒤 바뀜" ? "primary" : ""}
                  onClick={() => { replaceAsg(setLock(asg, r), `${r.unit.결산단위} 확정`); toast({ msg: `${r.unit.결산단위} 결산안을 확정했습니다. 숫자가 바뀌면 ③과 이 화면에서 알려 줍니다.` }); }}>
                  {st.상태 === "확정 뒤 바뀜" ? "지금 숫자로 다시 확정" : "이 결산안 확정"}</button>)}
          </div>
        </div>
        <p className={`unitstate st-${st.상태.replace(/ /g, "")}`}><b>{ST_ICON[st.상태]} {STATUS_LABEL[st.상태]}</b> — {st.설명}
          <span className="muted small"> · 확정 = 낸 결산안의 숫자를 기억해 두고, 나중에 정리를 고쳐 숫자가 달라지면 알려 줍니다.</span></p>
        {r.warnings.length > 0 && <div className="docwarn">{r.warnings.map((w, i) => <div key={i}>- {w}</div>)}</div>}
        <h4>1. {titleCore(r.unit.문서제목)} 결산 요약 <span className="muted small">(사용 시기: {usagePeriod(r, d.bank.meta[r.unit.통장])})</span></h4>
        {(["세입", "세출"] as const).map((side) => (
          <div key={side}>
            <h5>{side === "세입" ? "가. 세입내역 요약" : "나. 세출내역 요약"}</h5>
            <table className="grid doc-t">
              <thead><tr><th>코드</th><th>세부내역</th>{side === "세출" && <th className="num">예산액</th>}<th className="num">{side === "세출" ? "결산액" : "금액"}</th>{side === "세출" && <th>예산대비</th>}<th>비고 <span className="muted small">(고치면 결산안에 그대로)</span></th></tr></thead>
              <tbody>
                {r.lines.filter((l) => l.구분 === side).map((l) => (
                  <tr key={`${l.코드}|${l.세부내역}`}>
                    <td>{l.코드}</td><td>{l.세부내역}</td>
                    {side === "세출" && <td className="num">{l.예산액 === null ? "-" : won(l.예산액)}</td>}
                    <td className="num">{won(l.금액)}</td>
                    {side === "세출" && <td>{l.예산대비}</td>}
                    <td>
                      {l.코드 ? (
                        <input className="note" defaultValue={l.비고} key={`${r.unit.결산단위}|${l.코드}|${l.비고}`} title={l.비고고침 ? `자동 비고: ${l.자동비고}` : "자동으로 만든 비고"}
                          onBlur={(e) => { const v = e.target.value; if (v !== l.비고) { setCodeNote(r.unit.결산단위, l.코드, v === l.자동비고 ? "" : v); toast({ msg: v.trim() ? "비고를 고쳤습니다." : "자동 비고로 되돌렸습니다." }); } }} />
                      ) : l.비고}
                      {l.비고고침 && <span className="muted small"> ✎</span>}
                    </td>
                  </tr>
                ))}
                <tr className="tot"><td colSpan={side === "세출" ? 3 : 2}>합계</td><td className="num">{won(side === "세입" ? r.totals.세입 : r.totals.세출)}</td><td colSpan={side === "세출" ? 2 : 1} /></tr>
              </tbody>
            </table>
          </div>
        ))}
        <p className="right small">세입 {won(r.totals.세입)}원 - 세출 {won(r.totals.세출)}원 = 잔액 {won(r.totals.잔액)}원</p>
        {r.pairs.length > 0 && <p className="small">※ {pairNote(r.pairs)}</p>}
        <h4>3. 세부 결산내역 <span className="muted small">{r.detail.length}줄</span></h4>
        <div className="tablewrap tall">
          <table className="grid small doc-t">
            <thead><tr><th>No</th><th>일시</th><th>코드</th><th>구분</th><th>세부내역</th><th>거래명</th><th className="num">수입</th><th className="num">지출</th><th className="num">잔액</th><th>비고</th></tr></thead>
            <tbody>{r.detail.map((x, i) => (
              <tr key={i}><td>{x.No}</td><td className="nowrap">{x.dt_str.slice(2, 10)}</td><td>{x.코드}</td><td>{x.구분}</td><td>{x.세부내역}</td><td>{x.desc}</td>
                <td className="num">{won(x.수입)}</td><td className="num">{won(x.지출)}</td><td className="num">{won(x.잔액)}</td><td>{notes.text[i]}</td></tr>
            ))}</tbody>
          </table>
        </div>
        {notes.notes.map((n) => <p key={n} className="small muted">{n}</p>)}
        <p className="muted small">잔액 대사: 결산 잔액 {won(r.recon.결산잔액)}원 / 마지막 거래 후 통장 {won(r.recon.통장잔액)}원 → {r.recon.ok ? "일치" : "불일치"}</p>
      </article>
    </section>
  );
}
