// 팀 공간: 로그인 → 공간(한 학기 결산) 고르기·만들기 → 부원 초대·수정 기록
import { useEffect, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { addMember, auditLog, listWorkspaces, members, removeMember, type AuditRow, type Member, type Workspace } from "../lib/team";
import { exampleAssignments, exampleDataset, useApp } from "../state/store";
import { useToast, won } from "../lib/ui";

function useSession() {
  const [s, setS] = useState<Session | null>(null);
  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setS(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, x) => setS(x));
    return () => data.subscription.unsubscribe();
  }, []);
  return s;
}

function SignIn() {
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const redirect = window.location.origin + window.location.pathname;
  async function withPw(e: FormEvent, signup = false) {
    e.preventDefault();
    const r = signup ? await supabase!.auth.signUp({ email, password: pw, options: { emailRedirectTo: redirect } }) : await supabase!.auth.signInWithPassword({ email, password: pw });
    if (r.error) setMsg(r.error.message.includes("Invalid") ? "이메일이나 비밀번호가 맞지 않습니다." : r.error.message);
    else if (signup && !r.data.session) setMsg("확인 메일을 보냈습니다. 메일의 링크를 누르면 로그인됩니다.");
  }
  async function magic() {
    if (!email) { setMsg("이메일을 적어 주세요."); return; }
    const r = await supabase!.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect } });
    setMsg(r.error ? r.error.message : "로그인 링크를 메일로 보냈습니다. 메일의 링크를 누르세요.");
  }
  return (
    <div className="signin">
      <button className="google" onClick={() => supabase!.auth.signInWithOAuth({ provider: "google", options: { redirectTo: redirect } })}>구글 계정으로 로그인</button>
      <div className="or">또는 이메일</div>
      <form onSubmit={(e) => withPw(e)}>
        <input type="email" placeholder="이메일" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        <input type="password" placeholder="비밀번호" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
        <div className="row">
          <button className="primary" type="submit" disabled={!pw}>로그인</button>
          <button type="button" onClick={(e) => withPw(e, true)} disabled={!pw || pw.length < 6}>가입</button>
          <button type="button" onClick={magic}>비밀번호 없이 메일 링크로</button>
        </div>
      </form>
      {msg && <p className="notice small">{msg}</p>}
    </div>
  );
}

const ROLE_HELP: Record<string, string> = { 국장: "부원 초대·결산 관리", 부원: "거래 정리", 회장단: "보기만" };

export function Team({ go }: { go: (t: string) => void }) {
  const session = useSession();
  const app = useApp();
  const toast = useToast();
  const [list, setList] = useState<Workspace[] | null>(null);
  const [name, setName] = useState("");
  const [mem, setMem] = useState<Member[]>([]);
  const [log, setLog] = useState<AuditRow[]>([]);
  const [inv, setInv] = useState({ email: "", role: "부원" });
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (session) listWorkspaces().then(setList).catch((e) => toast({ msg: e.message })); else setList(null); }, [session, app.team?.id, toast]);
  useEffect(() => {
    if (!app.team) return;
    members(app.team.id).then(setMem).catch(() => {});
    auditLog(app.team.id, 60).then(setLog).catch(() => {});
  }, [app.team, app.asg]);

  if (!supabase) return <section><h2>팀 공간</h2><p className="muted">이 사이트는 아직 서버에 연결되지 않았습니다.</p></section>;

  async function run(f: () => Promise<void>, ok?: string) {
    setBusy(true);
    try { await f(); if (ok) toast({ msg: ok }); } catch (e) { toast({ msg: (e as Error).message }); } finally { setBusy(false); }
  }
  const t = app.team;
  return (
    <section className="team">
      <h2>팀 공간 <span className="muted small">재무부원 여러 명이 같은 학기를 함께 정리합니다</span></h2>
      <p className="muted small">한 사람이 묶음을 정하면 다른 사람 화면에 바로 나타나고, 누가 언제 무엇을 고쳤는지 남습니다. 같은 거래를 두 사람이 동시에 고치면 먼저 저장한 사람의 값이 남고 나중 사람에게 알려 줍니다. 공간에 초대된 이메일로 로그인한 사람만 그 공간을 봅니다.</p>
      {!session ? <SignIn /> : (
        <>
          <p>로그인: <b>{session.user.email}</b> <button className="link" onClick={() => { app.leaveTeam(); supabase!.auth.signOut(); }}>로그아웃</button></p>
          {t ? (
            <div className="teamcur">
              <h3>지금 공간: {t.name} <span className="pill">{t.role}</span></h3>
              <div className="row">
                <button className="primary" onClick={() => go("flow")}>② 거래 정리로</button>
                <button onClick={() => app.leaveTeam()}>공간에서 나가기 (혼자 쓰기로)</button>
              </div>
              <h4>부원</h4>
              <table className="grid small"><tbody>
                {mem.map((m) => (
                  <tr key={m.email}><td>{m.email}</td><td>{m.role} <span className="muted">— {ROLE_HELP[m.role]}</span></td>
                    <td>{app.people.some((p) => p.email === m.email) ? <span className="ok">● 접속 중</span> : ""}</td>
                    <td>{t.role === "국장" && m.email !== t.me && <button className="link danger" onClick={() => run(async () => { await removeMember(t.id, m.email); setMem(await members(t.id)); })}>빼기</button>}</td></tr>
                ))}
              </tbody></table>
              {t.role === "국장" && (
                <form className="row" onSubmit={(e) => { e.preventDefault(); run(async () => { await addMember(t.id, inv.email, inv.role); setMem(await members(t.id)); setInv({ email: "", role: "부원" }); }, "초대했습니다. 그 이메일로 로그인하면 이 공간이 보입니다."); }}>
                  <input type="email" placeholder="초대할 이메일" value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} required style={{ maxWidth: 260 }} />
                  <select value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value })} style={{ maxWidth: 120 }}>
                    <option>부원</option><option>회장단</option><option>국장</option>
                  </select>
                  <button disabled={busy}>초대</button>
                </form>
              )}
              <h4>수정 기록 <span className="muted small">최근 {log.length}건</span></h4>
              <div className="tablewrap"><table className="grid small">
                <thead><tr><th>언제</th><th>누가</th><th>거래</th><th>무엇을</th></tr></thead>
                <tbody>{log.map((l) => {
                  const [acc, dt, amt] = l.key.split("|");
                  const b = l.before, a = l.after;
                  const what = !a ? "지움" : !b ? `${a.행사 || "행사 없음"}${a.항목 ? ` · ${a.항목}` : ""}${a.비고 ? ` · ${a.비고}` : ""}` :
                    (["행사", "항목", "처리", "상계그룹", "비고"] as const).filter((c) => b[c] !== a[c]).map((c) => `${c} ${b[c] || "—"} → ${a[c] || "—"}`).join(", ");
                  return <tr key={l.id}><td className="nowrap">{new Date(l.at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</td>
                    <td>{l.by}</td><td className="nowrap">{acc === "(코드별 비고)" ? `${dt} 코드 ${amt}` : `${acc} ${dt?.slice(5, 16)} ${won(Number(amt))}`}</td><td>{what}</td></tr>;
                })}</tbody>
              </table></div>
            </div>
          ) : (
            <>
              <h3>내 공간</h3>
              {list === null ? <p className="muted">불러오는 중…</p> : !list.length ? <p className="muted">아직 공간이 없습니다. 아래에서 새로 만들거나, 국장에게 초대를 요청하세요.</p> : (
                <div className="units">{list.map((w) => (
                  <button key={w.id} className="ucard" disabled={busy} onClick={() => run(() => app.openTeam(w.id))}>
                    <strong>{w.name}</strong><span className="small muted">{w.role} · {new Date(w.created_at).toLocaleDateString("ko-KR")} 만듦</span>
                  </button>))}</div>
              )}
              <h3>새 공간 만들기</h3>
              <p className="muted small">만든 사람이 국장이 됩니다. 지금 화면의 데이터(통장 파일·정리 기록)를 그대로 올리거나, 2026 예시로 시작할 수 있습니다.</p>
              <div className="row">
                <input placeholder="공간 이름 (예: 2027 상반기)" value={name} onChange={(e) => setName(e.target.value)} style={{ maxWidth: 260 }} />
                <button disabled={busy || !name.trim() || !app.ds} onClick={() => run(() => app.createTeam(name.trim()), "공간을 만들었습니다.")}>지금 데이터로 만들기</button>
                <button disabled={busy || !name.trim()} onClick={() => run(() => app.createTeam(name.trim(), exampleDataset(), []), "2026 예시로 공간을 만들었습니다.")}>2026 예시로 만들기 (처음부터)</button>
                <button disabled={busy || !name.trim()} onClick={() => run(() => app.createTeam(name.trim(), exampleDataset(), exampleAssignments()), "정리가 끝난 2026 예시로 공간을 만들었습니다.")}>정리 끝난 예시로 만들기</button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
