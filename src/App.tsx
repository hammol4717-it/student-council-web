// 첫 화면 = 로그인. 로그인 전에는 로그인 화면만 내려받고, 계산 엔진·2026 예시 데이터·작업 화면은 로그인한 뒤에 불러온다.
import { lazy, Suspense } from "react";
import { useSession } from "./lib/auth";
import { supabase } from "./lib/supabase";
import { Logo, ToastProvider } from "./lib/ui";
import { Landing } from "./pages/Landing";

const Workspace = lazy(() => import("./Workspace"));
const Splash = () => <div className="splash"><Logo size={40} /></div>;

export function App() {
  return (
    <ToastProvider>
      <Gate />
    </ToastProvider>
  );
}

function Gate() {
  const session = useSession();
  if (!supabase) return <div className="splash"><p className="muted">서버 연결 설정이 없습니다. <code>.env.local</code>에 Supabase 주소와 공개 키를 넣으세요.</p></div>;
  if (session === undefined) return <Splash />;
  if (!session) return <Landing />;
  return (
    <Suspense fallback={<Splash />}>
      <Workspace key={session.user.id} email={session.user.email ?? ""} />
    </Suspense>
  );
}
