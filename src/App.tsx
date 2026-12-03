import { useEffect, useState } from "react";
import { Team } from "./pages/Team";
import { AppProvider, useApp } from "./state/store";
import { ToastProvider, useToast } from "./lib/ui";
import { Upload } from "./pages/Upload";
import { Flow } from "./pages/Flow";
import { Check } from "./pages/Check";
import { Download } from "./pages/Download";
import { Guide } from "./pages/Guide";
import { Settings } from "./pages/Settings";

const TABS = [
  { id: "upload", label: "① 통장 내역 올리기" },
  { id: "flow", label: "② 거래 정리" },
  { id: "check", label: "③ 제출 전 확인" },
  { id: "download", label: "④ 결산안 받기" },
  { id: "settings", label: "학기 설정" },
  { id: "team", label: "👥 팀 공간" },
  { id: "guide", label: "사용법" },
] as const;
type TabId = (typeof TABS)[number]["id"];

// 로그인 없이 혼자 쓰기(브라우저 저장)가 기본이고, '팀 공간'에서 로그인하면 여러 명이 함께 쓴다
export function App() {
  return (
    <AppProvider>
      <ToastProvider>
        <Shell />
      </ToastProvider>
    </AppProvider>
  );
}

function Shell() {
  const { d, ds, canUndo, undo, team, people, syncing, notice, clearNotice } = useApp();
  const toast = useToast();
  useEffect(() => { if (notice) { toast({ msg: notice }); clearNotice(); } }, [notice, toast, clearNotice]);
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
        {team ? <span className="pill team" title={`역할: ${team.role}`}>👥 {team.name}</span> : <span className="pill">혼자 쓰기</span>}
        {ds && !team && <span className="muted small hide-sm">{ds.label}</span>}
        <span className="spacer" />
        {team && syncing && <span className="muted small">저장 중…</span>}
        {team && people.length > 0 && (
          <span className="people" title={people.map((p) => `${p.email}${p.where ? ` — ${p.where}` : ""}`).join("\n")}>
            {people.slice(0, 4).map((p) => <span key={p.email} className="avatar">{p.email[0].toUpperCase()}</span>)}
            <span className="small muted hide-sm"> {people.length}명 함께</span>
          </span>
        )}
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
        {tab === "settings" && <Settings />}
        {tab === "team" && <Team go={go} />}
        {tab === "guide" && <Guide />}
      </main>
      <footer className="muted small">{team ? "팀 공간: 통장 파일과 정리 기록이 초대된 부원끼리만 보이는 서버(Supabase)에 저장됩니다. 계산은 각자 브라우저가 합니다." : "혼자 쓰기: 파일을 서버로 보내지 않고 이 브라우저 안에서만 계산·저장합니다."} 예시 데이터의 이름은 모두 익명입니다.</footer>
    </div>
  );
}
