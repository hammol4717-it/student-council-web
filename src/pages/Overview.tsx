// 공간에 들어오면 처음 보는 화면: 지금 상태 숫자 4개 + 다음에 할 일 체크리스트 + 최근 수정 기록(팀 공간)
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, Circle, CircleAlert } from "lucide-react";
import { useApp } from "../state/store";
import { accountClosure, seasonCheck } from "../engine/verify";
import { auditLog, type AuditRow } from "../lib/team";
import { Avatar } from "../lib/ui";
import { WorkloadPanel } from "./Upload";

type Go = (t: string) => void;

export function Overview({ go }: { go: Go }) {
  const { d, ds, asg, team, receipts } = useApp();
  const [log, setLog] = useState<AuditRow[]>([]);
  useEffect(() => { if (team) auditLog(team.id, 30).then((r) => setLog(r.filter((l) => !l.key.startsWith("시험|")).slice(0, 6))).catch(() => {}); }, [team, asg]);   // 서버 자동 시험 줄은 전체 기록에서만
  const s = useMemo(() => {
    if (!d) return null;
    const season = seasonCheck(d.bank, d.cfg, asg, d.cls, d.settle);
    const closure = accountClosure(d.cls, d.settle);
    const total = d.cls.length, un = d.cls.filter((c) => c.행사출처 === "미지정").length;
    return { season, closure, total, un, bad: season.filter((x) => x.수준 === "문제").length, warn: season.filter((x) => x.수준 === "주의").length };
  }, [d, asg]);

  if (!ds || !d || !s) {
    return (
      <section className="overview">
        <div className="card hero-empty">
          <h3>아직 통장 내역이 없습니다</h3>
          <p className="muted">카카오뱅크 거래내역을 올리면 거래를 정리해 학교 양식의 한글 결산안까지 만듭니다.</p>
          <button className="primary" onClick={() => go("upload")}>통장 내역 올리기 <ArrowRight size={16} /></button>
        </div>
      </section>
    );
  }
  const nb = d.openBundles.length, nr = d.todoKeys.length;
  const units = Object.values(d.settle.units);
  const closed = s.closure.filter((c) => c.결과 === "닫힘").length;
  const pct = s.total ? Math.round(((s.total - s.un) / s.total) * 100) : 0;
  const ok = !nb && !nr && !s.bad;

  const steps: { title: string; sub: string; state: "done" | "now" | "todo" | "bad"; go: string; cta: string }[] = [
    { title: "통장 내역 올리기", sub: `${Object.keys(d.bank.meta).length}개 통장 · 거래 ${s.total}건${d.bank.failed.length ? ` · 못 읽은 파일 ${d.bank.failed.length}개` : ""}`, state: d.bank.failed.length ? "bad" : "done", go: "upload", cta: "보기" },
    { title: "묶음 확인", sub: nb ? `묶음 ${nb}개 남음 (같은 금액 입금·같은 가게 결제 등)` : `묶음 ${d.bundles.length}개 모두 정함`, state: nb ? "now" : "done", go: "flow:bundle", cta: nb ? "계속하기" : "보기" },
    { title: "영수증 연결", sub: receipts.length ? `영수증 ${receipts.length}장 올림` : "휴대폰으로 찍으면 맞는 카드 결제를 찾아 줍니다 (선택)", state: receipts.length ? "done" : "todo", go: "flow:receipt", cta: receipts.length ? "보기" : "찍기" },
    { title: "한 건씩 정하기", sub: nr ? `남은 거래 ${nr}건 — 추천 행사를 숫자키로 고르면 빠릅니다` : "남은 거래 없음", state: nr ? (nb ? "todo" : "now") : "done", go: "flow:rest", cta: nr ? "계속하기" : "보기" },
    { title: "제출 전 확인", sub: s.bad ? `고칠 것 ${s.bad}가지${s.warn ? ` · 살펴볼 것 ${s.warn}가지` : ""}` : s.warn ? `살펴볼 것 ${s.warn}가지` : "고칠 것 없음", state: s.bad ? (nb || nr ? "todo" : "bad") : "done", go: "check", cta: "점검 보기" },
    { title: "결산안 받기", sub: `결산안 ${units.length}부 · 통장 ${closed}/${s.closure.length}개 닫힘`, state: ok ? "now" : "todo", go: "download", cta: ok ? "받기" : "미리 보기" },
  ];
  const IC = { done: <Check size={15} />, now: <ArrowRight size={15} />, todo: <Circle size={9} />, bad: <CircleAlert size={15} /> };

  return (
    <section className="overview">
      <div className="kpis">
        <div className="kpi"><span className="k-label">행사가 정해진 거래</span><span className="k-val">{pct}<small>%</small></span><span className="k-sub">{s.total - s.un} / {s.total}건</span><span className="k-bar"><span style={{ width: `${pct}%` }} /></span></div>
        <div className="kpi"><span className="k-label">남은 일</span><span className="k-val">{nb + nr}</span><span className="k-sub">묶음 {nb}개 · 한 건씩 {nr}건</span></div>
        <div className="kpi"><span className="k-label">고칠 것</span><span className={`k-val ${s.bad ? "k-bad" : "k-ok"}`}>{s.bad}</span><span className="k-sub">{s.bad ? "제출 전 확인에서 보기" : "제출해도 됩니다"}</span></div>
        <div className="kpi"><span className="k-label">결산안</span><span className="k-val">{units.length}<small>부</small></span><span className="k-sub">통장 {closed}/{s.closure.length}개 닫힘 (빠진 돈 {closed === s.closure.length ? "없음" : "있음"})</span></div>
      </div>

      <div className="ov-cols">
        <div className="card">
          <div className="card-head"><h3>다음에 할 일</h3><span className="muted small">위에서부터 차례로</span></div>
          <ol className="checklist">
            {steps.map((x, i) => (
              <li key={i} className={`cl-${x.state}`}>
                <span className="cl-ic">{IC[x.state]}</span>
                <div className="cl-body"><b>{x.title}</b><span>{x.sub}</span></div>
                <button className={x.state === "now" ? "primary" : ""} onClick={() => go(x.go)}>{x.cta}</button>
              </li>
            ))}
          </ol>
        </div>
        <div className="card">
          <div className="card-head"><h3>{team ? "최근 수정" : "이 공간"}</h3></div>
          {team ? (
            !log.length ? <p className="empty">아직 기록이 없습니다.</p> : (
              <ul className="feed">
                {log.map((l) => {
                  const a = l.after;
                  const [acc] = l.key.split("|");
                  return (
                    <li key={l.id}>
                      <Avatar email={l.by} size={26} />
                      <div><b>{l.by.split("@")[0]}</b> <span className="muted">{acc === "시험" ? "서버 자동 시험" : !a ? "거래 지정을 지움" : `${a.행사 || "행사 없음"}${a.항목 ? ` · ${a.항목}` : ""}`}</span>
                        <div className="small muted">{new Date(l.at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</div></div>
                    </li>
                  );
                })}
                <li><button className="link" onClick={() => go("team")}>모든 기록 보기 →</button></li>
              </ul>
            )
          ) : (
            <p className="muted small">개인 연습입니다. 파일과 정리 기록은 이 브라우저에만 저장됩니다. 부원과 함께 하려면 왼쪽 위 공간 이름을 눌러 팀 공간을 만드세요.</p>
          )}
        </div>
      </div>
      <WorkloadPanel />
    </section>
  );
}
