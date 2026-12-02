import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./lib/supabase";
import { Login } from "./pages/Login";
import { AppProvider, useApp } from "./state/store";
import { ToastProvider, useToast } from "./lib/ui";
import { Upload } from "./pages/Upload";
import { Flow } from "./pages/Flow";
import { Check } from "./pages/Check";
import { Download } from "./pages/Download";
import { Guide } from "./pages/Guide";

const TABS = [
  { id: "upload", label: "① 통장 내역 올리기" },
  { id: "flow", label: "② 거래 정리" },
  { id: "check", label: "③ 제출 전 확인" },
  { id: "download", label: "④ 결산안 받기" },
  { id: "guide", label: "사용법" },
] as const;
type TabId = (typeof TABS)[number]["id"];

// 서버(Supabase)를 연결하면 로그인부터, 연결 전(시연판)에는 바로 앱으로
export function App() {
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  if (supabase && !session) return <Login onPreview={() => {}} />;
  return (
    <AppProvider>
      <ToastProvider>
        <Shell />
      </ToastProvider>
    </AppProvider>
  );
}

function Shell() {
  const { d, ds, canUndo, undo } = useApp();
  const toast = useToast();
  const [tab, setTab] = useState<TabId>(() => (ds ? "flow" : "upload"));
  const go = (t: string) => setTab(t as TabId);
  const total = d?.cls.length ?? 0;
  const un = d?.cls.filter((c) => c.행사출처 === "미지정").length ?? 0;
  const nb = d?.openBundles.length ?? 0, nr = d?.todoKeys.length ?? 0;
  const todo = !d ? "" : !nb && !nr ? "할 일 없음 ✔ — ③ 제출 전 확인으로" : `할 일: ${[nb ? `묶음 ${nb}개` : "", nr ? `한 건씩 ${nr}건` : ""].filter(Boolean).join(" → ")}`;
  return (
    <div className="app">
      <header>
        <strong>학생회 재무 결산</strong>
        <span className="pill">시연판</span>
        {ds && <span className="muted small hide-sm">{ds.label}</span>}
        <span className="spacer" />
        <button className="undo" disabled={!canUndo} onClick={() => { const n = undo(); if (n) toast({ msg: `되돌렸습니다 (${n}).` }); }} title="마지막으로 정한 것을 취소 (최근 30번)">↶ 되돌리기</button>
      </header>
      <nav>
        {TABS.map((t) => (
          <button key={t.id} className={t.id === tab ? "on" : ""} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </nav>
      {d && (
        <div className="progress">
          <span className="pnow">{todo}</span>
          <span className="psub">· 행사가 정해진 거래 {total - un} / {total}</span>
          <span className="bar"><span style={{ width: `${total ? ((total - un) / total) * 100 : 0}%` }} /></span>
        </div>
      )}
      <main>
        {tab === "upload" && <Upload go={go} />}
        {tab === "flow" && <Flow />}
        {tab === "check" && <Check go={go} />}
        {tab === "download" && <Download />}
        {tab === "guide" && <Guide />}
      </main>
      <footer className="muted small">이 시연판은 파일을 서버로 보내지 않고 이 브라우저 안에서만 계산합니다. 예시 데이터의 이름은 모두 익명입니다.</footer>
    </div>
  );
}
