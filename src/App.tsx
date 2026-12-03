import { useEffect, useState, type ReactNode } from "react";
import { LayoutDashboard, BookOpen, ChevronsUpDown, FileDown, ListChecks, LogOut, Settings as SettingsIcon, ShieldCheck, Undo2, Upload as UploadIcon, Users } from "lucide-react";
import { Team } from "./pages/Team";
import { AppProvider, useApp } from "./state/store";
import { Avatar, Logo, ToastProvider, useToast } from "./lib/ui";
import { supabase } from "./lib/supabase";
import { lastSpace, rememberSpace, useSession } from "./lib/auth";
import { Landing } from "./pages/Landing";
import { Home } from "./pages/Home";
import { Upload } from "./pages/Upload";
import { Flow, type FlowStep } from "./pages/Flow";
import { Overview } from "./pages/Overview";
import { Check } from "./pages/Check";
import { Download } from "./pages/Download";
import { Guide } from "./pages/Guide";
import { Settings } from "./pages/Settings";

type TabId = "overview" | "upload" | "flow" | "check" | "download" | "settings" | "team" | "guide";
const PAGES: Record<TabId, { label: string; title: string; desc: string; icon: ReactNode; step?: number }> = {
  overview: { label: "한눈에", title: "한눈에 보기", desc: "이번 학기 결산이 어디까지 왔는지, 다음에 무엇을 하면 되는지.", icon: <LayoutDashboard size={17} /> },
  upload: { step: 1, label: "통장 내역", title: "통장 내역", desc: "카카오뱅크 거래내역을 올리고 제대로 읽혔는지 확인합니다.", icon: <UploadIcon size={17} /> },
  flow: { step: 2, label: "거래 정리", title: "거래 정리", desc: "묶음 → 영수증 → 한 건씩 순서로, 거래마다 어느 행사 돈인지 정합니다.", icon: <ListChecks size={17} /> },
  check: { step: 3, label: "제출 전 확인", title: "제출 전 확인", desc: "구분 못 한 거래, 빠진 돈, 잔액이 맞는지 점검합니다.", icon: <ShieldCheck size={17} /> },
  download: { step: 4, label: "결산안 받기", title: "결산안 받기", desc: "결산안을 미리 보고 비고를 고친 뒤 한글 파일(.hwpx)로 받습니다.", icon: <FileDown size={17} /> },
  settings: { label: "학기 설정", title: "학기 설정", desc: "통장, 행사·예산, 코드표, 결산안 제목을 고칩니다.", icon: <SettingsIcon size={17} /> },
  team: { label: "부원·기록", title: "부원과 수정 기록", desc: "부원을 초대하고, 누가 언제 무엇을 정했는지 봅니다.", icon: <Users size={17} /> },
  guide: { label: "사용법", title: "사용법", desc: "처음 쓰는 재무부원을 위한 순서와 말 풀이.", icon: <BookOpen size={17} /> },
};

export function App() {
  return (
    <AppProvider>
      <ToastProvider>
        <Root />
      </ToastProvider>
    </AppProvider>
  );
}

// 로그인 → 공간 고르기(또는 개인 연습) → 작업 화면. 서버에 연결되지 않은 사이트(개발용)는 바로 개인 연습.
function Root() {
  const session = useSession();
  const app = useApp();
  const [solo, setSolo] = useState(!supabase);
  const [restoring, setRestoring] = useState(!!supabase);
  const email = session?.user.email ?? "";
  const uid = session === undefined ? undefined : session?.user.id ?? null;

  useEffect(() => {
    if (uid === undefined) return;
    if (uid === null) { app.leaveTeam(); setSolo(!supabase); setRestoring(false); return; }
    const last = lastSpace();
    if (last === "solo") { setSolo(true); setRestoring(false); }
    else if (last) app.openTeam(last).catch(() => rememberSpace(null)).finally(() => setRestoring(false));
    else setRestoring(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  if (supabase && (uid === undefined || (uid && restoring))) return <div className="splash"><Logo size={40} /></div>;
  if (supabase && !uid) return <Landing />;
  if (solo || app.team) return <Shell email={email} onHome={() => { app.leaveTeam(); setSolo(!supabase); rememberSpace(null); }} />;
  return <Home email={email} onOpen={async (id) => { await app.openTeam(id); rememberSpace(id); }} onSolo={() => { setSolo(true); rememberSpace("solo"); }} />;
}

function Shell({ email, onHome }: { email: string; onHome: () => void }) {
  const { d, ds, canUndo, undo, team, people, syncing, notice, clearNotice } = useApp();
  const toast = useToast();
  useEffect(() => { if (notice) { toast({ msg: notice }); clearNotice(); } }, [notice, toast, clearNotice]);
  const [tab, setTab] = useState<TabId>(() => (ds ? "overview" : "upload"));
  const [flowStep, setFlowStep] = useState<{ s: FlowStep; n: number }>({ s: "bundle", n: 0 });
  const go = (t: string) => {
    const [page, sub] = t.split(":");
    if (sub) setFlowStep((f) => ({ s: sub as FlowStep, n: f.n + 1 }));
    setTab(page as TabId); window.scrollTo(0, 0);
  };
  const total = d?.cls.length ?? 0;
  const un = d?.cls.filter((c) => c.행사출처 === "미지정").length ?? 0;
  const nb = d?.openBundles.length ?? 0, nr = d?.todoKeys.length ?? 0;
  const badge: Partial<Record<TabId, string>> = d ? {
    upload: `${total}건`,
    flow: nb || nr ? `${nb + nr}` : "✓",
    download: `${Object.keys(d.settle.units).length}부`,
  } : {};
  const tabs = (Object.keys(PAGES) as TabId[]).filter((t) => t !== "team" || team);
  const p = PAGES[tab];
  const pct = total ? Math.round(((total - un) / total) * 100) : 0;
  return (
    <div className="shell">
      <aside className="side">
        <div className="brand"><Logo /> <span>학생회 재무 결산</span></div>
        {supabase && (
          <button className="space-switch" onClick={onHome} title="다른 공간으로">
            <span className="sw-name">{team ? team.name : "개인 연습"}</span>
            <span className="sw-sub">{team ? `${team.role} · 팀 공간` : "이 브라우저에만 저장"}</span>
            <ChevronsUpDown size={15} className="sw-ic" />
          </button>
        )}
        <nav className="side-nav">
          <button className={tab === "overview" ? "on" : ""} onClick={() => go("overview")}>{PAGES.overview.icon}{PAGES.overview.label}</button>
          <div className="nav-label">결산 순서</div>
          {tabs.filter((t) => PAGES[t].step).map((t) => (
            <button key={t} className={t === tab ? "on" : ""} onClick={() => go(t)}>
              <span className="nav-num">{PAGES[t].step}</span>{PAGES[t].label}{badge[t] && <span className="nav-badge">{badge[t]}</span>}
            </button>
          ))}
          <div className="nav-label">관리</div>
          {tabs.filter((t) => !PAGES[t].step && t !== "overview").map((t) => (
            <button key={t} className={t === tab ? "on" : ""} onClick={() => go(t)}>{PAGES[t].icon}{PAGES[t].label}</button>
          ))}
        </nav>
        {supabase && email && (
          <div className="side-foot">
            <Avatar email={email} size={30} />
            <span className="sf-mail" title={email}>{email}</span>
            <button className="icon" title="로그아웃" onClick={() => supabase!.auth.signOut()}><LogOut size={16} /></button>
          </div>
        )}
      </aside>

      <div className="content">
        <header className="topbar">
          <div className="tb-title">
            <h1>{p.step && <span className="tb-step">{p.step}단계</span>}{p.title}</h1>
            <p>{p.desc}</p>
          </div>
          <span className="spacer" />
          {team && syncing && <span className="saving">저장 중…</span>}
          {team && people.length > 0 && (
            <span className="people" title={people.map((x) => `${x.email}${x.where ? ` — ${x.where}` : ""}`).join("\n")}>
              {people.slice(0, 4).map((x) => <Avatar key={x.email} email={x.email} size={28} />)}
              <span className="small muted hide-sm">{people.length}명 접속</span>
            </span>
          )}
          <button className="undo" disabled={!canUndo} onClick={() => { const n = undo(); if (n) toast({ msg: `되돌렸습니다 (${n}).` }); }} title="마지막으로 정한 것을 취소 (최근 30번)"><Undo2 size={16} /> 되돌리기</button>
        </header>
        {d && (tab === "upload" || tab === "flow" || tab === "check" || tab === "download") && (
          <div className="progress">
            <div className="pg-text">
              <b>{!nb && !nr ? "할 일 없음 — 제출 전 확인으로" : `남은 일 · ${[nb ? `묶음 ${nb}개` : "", nr ? `한 건씩 ${nr}건` : ""].filter(Boolean).join(" → ")}`}</b>
              <span className="muted">행사가 정해진 거래 {total - un} / {total} ({pct}%)</span>
            </div>
            <span className="bar"><span style={{ width: `${pct}%` }} /></span>
          </div>
        )}
        <main>
          {tab === "upload" && <Upload go={go} />}
          {tab === "overview" && <Overview go={go} />}
          {tab === "flow" && <Flow key={flowStep.n} initial={flowStep.s} />}
          {tab === "check" && <Check go={go} />}
          {tab === "download" && <Download />}
          {tab === "settings" && <Settings />}
          {tab === "team" && <Team onDeleted={onHome} />}
          {tab === "guide" && <Guide />}
        </main>
        <footer className="muted small">{team ? "팀 공간: 통장 파일과 정리 기록은 초대된 부원끼리만 보이는 서버에 저장되고, 계산은 각자 브라우저가 합니다." : "개인 연습: 파일을 서버로 보내지 않고 이 브라우저 안에서만 계산·저장합니다."} 예시 데이터의 이름은 모두 익명입니다.</footer>
      </div>
    </div>
  );
}
