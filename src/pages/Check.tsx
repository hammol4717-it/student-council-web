import { useApp } from "../state/store";
import { EXAMPLE } from "../example";
import { accountClosure, compareAnswers, docWarnings, seasonCheck } from "../engine/verify";
import { unitStatus } from "../engine/status";
import { won } from "../lib/ui";
import { WorkloadPanel } from "./Upload";

const ICON = { 문제: "✖", 주의: "⚠", 정상: "✔" } as const;

export function Check({ go }: { go: (tab: string) => void }) {
  const { d, ds, asg } = useApp();
  if (!d) return <p className="muted">먼저 ① 통장 내역을 올리세요.</p>;
  const season = seasonCheck(d.bank, d.cfg, asg, d.cls, d.settle);
  const closure = accountClosure(d.cls, d.settle);
  const warns = docWarnings({ ...d.settle, units: Object.fromEntries(Object.entries(d.settle.units).filter(([, u]) => u.rows.length > 0)) });   // 거래 없는 결산안 빼고
  const status = unitStatus(d.settle, d.bank.tx, asg);
  const locked = status.filter((s) => s.상태 === "확정" || s.상태 === "확정 뒤 바뀜");
  const changed = locked.filter((s) => s.상태 === "확정 뒤 바뀜");
  const empty = status.filter((s) => s.상태 === "거래 없음");
  const answers = ds?.kind === "example" ? compareAnswers(d.settle, EXAMPLE.answerKey) : null;
  const pass = answers?.filter((a) => a.결과 === "PASS").length ?? 0;
  const bad = season.filter((s) => s.수준 === "문제").length + changed.length;
  return (
    <section>
      <h2>제출 전 확인</h2>
      <p className={bad ? "error" : "ok"}>{bad ? `✖ 고칠 것 ${bad}가지가 남았습니다.` : "✔ 고칠 것이 없습니다. ④ 결산안을 받으세요."}</p>
      <ul className="season">
        {season.map((s, i) => (
          <li key={i} className={`lv-${s.수준}`}>
            <span className="ic">{ICON[s.수준]}</span>
            <span className="what">{s.점검}</span>
            <span>{s.내용}</span>
            {s.수준 !== "정상" && /거래 정리|구분 불가|분류/.test(s.내용) && <button className="link" onClick={() => go("flow")}>② 거래 정리로</button>}
          </li>
        ))}
      </ul>
      {locked.length > 0 && (<>
        <h3>확정한 결산안 <span className="muted small">확정한 뒤 정리를 고쳐 숫자가 달라지면 이미 낸 결산안과 다릅니다</span></h3>
        <ul className="season">{locked.map((s) => (
          <li key={s.결산단위} className={s.상태 === "확정" ? "lv-정상" : "lv-문제"}>
            <span className="ic">{s.상태 === "확정" ? "✔" : "✖"}</span><span className="what">{s.결산단위}</span><span>{s.설명}</span>
            {s.상태 !== "확정" && <button className="link" onClick={() => go("download")}>④ 결산안 받기로</button>}
          </li>))}</ul>
      </>)}
      {empty.length > 0 && <p className="muted small">아직 거래가 없는 결산안 {empty.length}부({empty.map((s) => s.결산단위).join(", ")})는 잔액·경고 검사에서 뺐습니다. 학기 중이면 괜찮습니다.</p>}
      <WorkloadPanel />
      <h3>통장 닫힘 <span className="muted small">기초 잔액 + 모든 결산안의 순액 = 통장 마지막 잔액이면 빠진 돈이 없습니다</span></h3>
      <table className="grid">
        <thead><tr><th>통장</th><th className="num">기초</th><th className="num">결산안 순액</th><th className="num">계산 잔액</th><th className="num">통장 마지막 잔액</th><th>결과</th></tr></thead>
        <tbody>{closure.map((c) => (
          <tr key={c.통장}><td>{c.통장}</td><td className="num">{won(c.기초잔액)}</td><td className="num">{won(c.결산안순액)}</td>
            <td className="num">{won(c.계산잔액)}</td><td className="num">{won(c.통장마지막잔액)}</td>
            <td>{c.결과 === "닫힘" ? "✔ 닫힘" : `✖ 결산안 밖 ${c.결산안밖건수}건 ${won(c.결산안밖금액)}원`}</td></tr>
        ))}</tbody>
      </table>
      {warns.length > 0 && (<>
        <h3>결산안 경고 <span className="muted small">받은 한글 결산안 맨 위에도 빨갛게 적힙니다</span></h3>
        <ul className="warns">{warns.map((w, i) => <li key={i}><strong>{w.결산안}</strong> {w.경고}</li>)}</ul>
      </>)}
      {answers && (<>
        <h3>2026 실제 결산안과 대조 <span className={pass === answers.length ? "ok" : "error"}>{pass} / {answers.length} 일치</span></h3>
        <p className="muted small">예시 데이터일 때만 보입니다. 2026 실제 결산안의 합계·코드별 금액·예산 대비·비고 55칸과 이 웹의 계산을 비교합니다.</p>
        <details><summary>55칸 보기</summary>
          <table className="grid small">
            <thead><tr><th>결산안</th><th>검사</th><th>코드</th><th>실제 결산안</th><th>이 웹</th><th>결과</th></tr></thead>
            <tbody>{answers.map((a, i) => (
              <tr key={i}><td>{a.결산단위}</td><td>{a.검사}</td><td>{a.코드}</td><td>{a.기대값}</td><td>{a.산출값}</td>
                <td className={a.결과 === "PASS" ? "ok" : "bad"}>{a.결과}</td></tr>
            ))}</tbody>
          </table>
        </details>
      </>)}
    </section>
  );
}
