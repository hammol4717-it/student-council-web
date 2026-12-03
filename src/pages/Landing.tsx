// 첫 화면 = 로그인. 로그인해야 결산 공간이 열린다 (예시 데이터도 로그인 뒤에만 보인다).
import { useEffect, useState, type FormEvent } from "react";
import { Camera, FileText, Layers, ShieldCheck } from "lucide-react";
import { enabledProviders, supabase } from "../lib/supabase";
import { Logo } from "../lib/ui";

const DEMO = [
  { email: "demo.member@scf-demo.dev", role: "부원" },
  { email: "demo.professor@scf-demo.dev", role: "국장" },
];

export function Landing() {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [google, setGoogle] = useState(false);   // 서버에서 구글 로그인을 켰을 때만 버튼을 보인다
  useEffect(() => { void enabledProviders().then((x) => setGoogle(!!x.google)); }, []);
  const redirect = window.location.origin + window.location.pathname;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const r = mode === "signup"
      ? await supabase!.auth.signUp({ email, password: pw, options: { emailRedirectTo: redirect } })
      : await supabase!.auth.signInWithPassword({ email, password: pw });
    setBusy(false);
    if (r.error) setMsg({ text: r.error.message.includes("Invalid") ? "이메일이나 비밀번호가 맞지 않습니다." : r.error.message, bad: true });
    else if (mode === "signup" && !r.data.session) setMsg({ text: "확인 메일을 보냈습니다. 메일의 링크를 누르면 로그인됩니다." });
  }
  async function magic() {
    if (!email) { setMsg({ text: "이메일을 먼저 적어 주세요.", bad: true }); return; }
    const r = await supabase!.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect } });
    setMsg(r.error ? { text: r.error.message, bad: true } : { text: "로그인 링크를 메일로 보냈습니다." });
  }

  return (
    <div className="landing">
      <section className="hero">
        <div className="brand"><Logo /> 학생회 재무 결산</div>
        <div className="hero-body">
          <h1>통장 내역을 올리면<br /><span className="grad">한글 결산안</span>까지.</h1>
          <p className="lead">카카오뱅크 거래내역을 행사별로 정리해 학교 양식(별지 제2호) 결산안을 만듭니다. 재무부원 여러 명이 함께, 영수증은 휴대폰으로.</p>
          <ul className="features">
            <li><span className="fi"><Layers size={18} /></span><div><b>묶음으로 한 번에</b><span>같은 금액 입금·같은 가게 결제를 묶어 정합니다. 2026년 432건 중 하나씩 볼 거래는 51건.</span></div></li>
            <li><span className="fi"><Camera size={18} /></span><div><b>영수증 사진으로 연결</b><span>찍으면 브라우저가 글자를 읽어 금액·날짜가 맞는 카드 결제를 찾습니다.</span></div></li>
            <li><span className="fi"><FileText size={18} /></span><div><b>학교 양식 그대로</b><span>세부 결산내역까지 채운 한글(.hwpx) 결산안을 받습니다.</span></div></li>
          </ul>
          <p className="trust"><ShieldCheck size={15} /> 2026 실제 결산안 55칸과 일치 · R 버전과 같은 계산을 자동 테스트로 확인</p>
        </div>
      </section>

      <section className="auth">
        <div className="auth-card">
          <h2>{mode === "login" ? "로그인" : "가입하기"}</h2>
          <p className="muted small">{mode === "signup" ? "국장이 초대한 이메일 그대로 가입하세요. 가입하면 초대된 결산 공간이 바로 보입니다." : "초대받은 재무부원만 결산 공간을 볼 수 있습니다."}</p>
          {google && <>
            <button className="btn-google" onClick={() => supabase!.auth.signInWithOAuth({ provider: "google", options: { redirectTo: redirect } })}>
              <GoogleIcon /> 구글 계정으로 계속하기
            </button>
            <div className="divider"><span>또는 이메일</span></div>
          </>}
          <form onSubmit={submit} className="auth-form">
            <label>이메일<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required placeholder="name@example.com" /></label>
            <label>비밀번호<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={6} /></label>
            <button className="primary block" type="submit" disabled={busy || !email || pw.length < 6}>{busy ? "잠시만요…" : mode === "login" ? "로그인" : "가입하기"}</button>
          </form>
          {msg && <p className={`formmsg ${msg.bad ? "bad" : ""}`}>{msg.text}</p>}
          <div className="auth-links small">
            {mode === "login"
              ? <><button className="link" onClick={() => setMode("signup")}>처음이면 가입하기</button><button className="link" onClick={magic}>비밀번호 없이 메일 링크로</button></>
              : <button className="link" onClick={() => setMode("login")}>이미 계정이 있으면 로그인</button>}
          </div>
          <details className="demo">
            <summary>체험·채점용 계정</summary>
            <p className="small muted">익명 예시만 들어 있는 '2026 예시 (체험용)' 공간만 보이는 공개 계정입니다. 비밀번호는 <code>council2026!</code></p>
            <div className="demo-btns">
              {DEMO.map((x) => (
                <button key={x.email} onClick={() => { setMode("login"); setEmail(x.email); setPw("council2026!"); }}>
                  <b>{x.role}</b><span>{x.email}</span>
                </button>
              ))}
            </div>
          </details>
        </div>
        <p className="foot small muted">통장 파일은 초대된 부원끼리만 보이는 서버에 저장되고, 계산은 각자 브라우저에서 합니다.</p>
      </section>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
