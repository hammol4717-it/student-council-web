// 팀 공간 관리: 부원 초대·빼기, 수정 기록. (로그인·공간 고르기는 첫 화면에서)
import { useEffect, useState } from "react";
import { Trash2, UserPlus } from "lucide-react";
import { addMember, auditLog, deleteWorkspace, members, removeMember, type AuditRow, type Member } from "../lib/team";
import { useApp } from "../state/store";
import { Avatar, useToast, won } from "../lib/ui";

const ROLE_HELP: Record<string, string> = { 국장: "부원 초대·학기 설정", 부원: "거래 정리", 회장단: "보기만" };

export function Team({ onDeleted }: { onDeleted: () => void }) {
  const app = useApp();
  const toast = useToast();
  const [mem, setMem] = useState<Member[]>([]);
  const [log, setLog] = useState<AuditRow[]>([]);
  const [inv, setInv] = useState({ email: "", role: "부원" });
  const [busy, setBusy] = useState(false);
  const t = app.team;

  useEffect(() => {
    if (!t) return;
    members(t.id).then(setMem).catch(() => {});
    auditLog(t.id, 60).then(setLog).catch(() => {});
  }, [t, app.asg]);
  if (!t) return null;

  async function run(f: () => Promise<void>, ok?: string) {
    setBusy(true);
    try { await f(); if (ok) toast({ msg: ok }); } catch (e) { toast({ msg: (e as Error).message }); } finally { setBusy(false); }
  }
  return (
    <section className="team">
      <div className="card">
        <div className="card-head"><h3>부원 <span className="count">{mem.length}</span></h3><span className="muted small">초대된 이메일로 로그인한 사람만 이 공간을 봅니다</span></div>
        <ul className="members">
          {mem.map((m) => {
            const on = app.people.some((p) => p.email === m.email);
            return (
              <li key={m.email}>
                <Avatar email={m.email} size={34} />
                <div className="m-who"><b>{m.email}{m.email === t.me && <span className="muted"> (나)</span>}</b><span className="muted small">{ROLE_HELP[m.role]}</span></div>
                <span className={`role role-${m.role}`}>{m.role}</span>
                <span className={`dot ${on ? "on" : ""}`}>{on ? "접속 중" : ""}</span>
                {t.role === "국장" && m.email !== t.me
                  ? <button className="link danger" disabled={busy} onClick={() => run(async () => { await removeMember(t.id, m.email); setMem(await members(t.id)); })}>빼기</button>
                  : <span />}
              </li>
            );
          })}
        </ul>
        {t.role === "국장" && (
          <form className="invite" onSubmit={(e) => { e.preventDefault(); run(async () => { await addMember(t.id, inv.email, inv.role); setMem(await members(t.id)); setInv({ email: "", role: "부원" }); }, "초대했습니다. 그 이메일로 로그인하면 이 공간이 보입니다."); }}>
            <input type="email" placeholder="초대할 이메일" value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} required />
            <select value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value })}>
              <option>부원</option><option>회장단</option><option>국장</option>
            </select>
            <button className="primary" disabled={busy}><UserPlus size={16} /> 초대</button>
          </form>
        )}
      </div>

      <div className="card">
        <div className="card-head"><h3>수정 기록 <span className="count">{log.length}</span></h3><span className="muted small">최근 60건. 같은 거래를 두 사람이 동시에 고치면 먼저 저장한 값이 남습니다</span></div>
        {!log.length ? <p className="empty">아직 기록이 없습니다.</p> : (
          <div className="tablewrap"><table className="grid small">
            <thead><tr><th>언제</th><th>누가</th><th>거래</th><th>무엇을</th></tr></thead>
            <tbody>{log.map((l) => {
              const [acc, dt, amt] = l.key.split("|");
              const b = l.before, a = l.after;
              const what = !a ? "지움" : !b ? `${a.행사 || "행사 없음"}${a.항목 ? ` · ${a.항목}` : ""}${a.비고 ? ` · ${a.비고}` : ""}` :
                (["행사", "항목", "처리", "상계그룹", "비고"] as const).filter((c) => b[c] !== a[c]).map((c) => `${c} ${b[c] || "—"} → ${a[c] || "—"}`).join(", ");
              return <tr key={l.id}><td className="nowrap">{new Date(l.at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</td>
                <td>{l.by}</td><td className="nowrap">{acc === "(코드별 비고)" ? `${dt} 코드 ${amt}` : acc === "시험" ? <span className="muted">서버 자동 시험 줄</span> : `${acc} ${dt?.slice(5, 16)} ${won(Number(amt))}`}</td><td>{what}</td></tr>;
            })}</tbody>
          </table></div>
        )}
      </div>

      {t.role === "국장" && (
        <div className="card danger-zone">
          <div className="card-head"><h3>공간 지우기</h3><span className="muted small">통장 파일·정리 기록·영수증 사진·수정 기록이 모두 지워지고 되돌릴 수 없습니다. 확정한 결산안 파일은 먼저 받아 두세요.</span></div>
          <button className="danger" disabled={busy} onClick={() => {
            const typed = prompt(`지우려면 공간 이름 '${t.name}'을 그대로 적으세요.`);
            if (typed === null) return;
            if (typed.trim() !== t.name) { toast({ msg: "공간 이름이 맞지 않아 지우지 않았습니다." }); return; }
            run(async () => { await deleteWorkspace(t.id); onDeleted(); }, `'${t.name}' 공간을 지웠습니다.`);
          }}><Trash2 size={16} /> 이 공간 지우기</button>
        </div>
      )}
    </section>
  );
}
