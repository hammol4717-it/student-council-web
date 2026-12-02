import { useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";

// 초대받은 사람만 들어온다 (회원가입 없음). 구글 로그인은 초대받은 이메일의 구글 계정만.
export function Login({ onPreview }: { onPreview: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function withPassword(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setMsg(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) setMsg("로그인하지 못했습니다. 이메일·비밀번호를 확인하거나, 국장에게 초대를 요청하세요.");
  }

  async function withGoogle() {
    if (!supabase) return;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });
    if (error) setMsg("구글 로그인을 시작하지 못했습니다.");
  }

  return (
    <main className="login">
      <h1>학생회 재무 결산</h1>
      <p className="muted">재정사무국장이 초대한 재무부원만 들어올 수 있습니다.</p>
      {!supabase && (
        <p className="notice">
          아직 서버(Supabase)가 연결되지 않았습니다. 연결하면 로그인이 열립니다. 지금은 미리 보기만 됩니다.
        </p>
      )}
      <button className="google" onClick={withGoogle} disabled={!supabase}>
        구글 계정으로 로그인
      </button>
      <div className="or">또는</div>
      <form onSubmit={withPassword}>
        <label>
          이메일
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        </label>
        <label>
          비밀번호
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        <button type="submit" disabled={!supabase || busy}>
          {busy ? "확인 중…" : "로그인"}
        </button>
      </form>
      {msg && <p className="error">{msg}</p>}
      {!supabase && (
        <button className="link" onClick={onPreview}>
          연결 전 화면 미리 보기 →
        </button>
      )}
    </main>
  );
}
