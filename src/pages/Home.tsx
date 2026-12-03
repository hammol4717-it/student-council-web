// 로그인 뒤 첫 화면: 내 결산 공간 고르기·새로 만들기, 또는 개인 연습(이 브라우저에만 저장)
import { useEffect, useRef, useState } from "react";
import { ArrowRight, FlaskConical, FolderPlus, LogOut, Users } from "lucide-react";
import { supabase } from "../lib/supabase";
import { rememberSpace } from "../lib/auth";
import { listWorkspaces, type Workspace } from "../lib/team";
import { exampleAssignments, exampleDataset, fileToDataset, useApp } from "../state/store";
import { Logo, useToast } from "../lib/ui";
import { PRESETS, type PresetId } from "../presets";
import { readBankFile } from "./Upload";

const ROLE_HELP: Record<string, string> = { 국장: "부원 초대·학기 설정", 부원: "거래 정리", 회장단: "보기만" };
type StartKind = "files" | "example" | "example-done";

export function Home({ email, onOpen, onSolo }: { email: string; onOpen: (id: string) => Promise<void>; onSolo: () => void }) {
  const app = useApp();
  const toast = useToast();
  const [list, setList] = useState<Workspace[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<StartKind>("files");
  const [preset, setPreset] = useState<PresetId>("2027");
  const [files, setFiles] = useState<File[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { listWorkspaces().then(setList).catch((e) => { setList([]); toast({ msg: e.message }); }); }, [toast]);

  async function open(id: string) {
    setBusy(id);
    try { await onOpen(id); } catch (e) { toast({ msg: (e as Error).message }); } finally { setBusy(null); }
  }
  async function create() {
    setBusy("new");
    try {
      if (kind === "files") {
        if (!files.length) throw new Error("통장 파일(.xlsx 또는 .csv)을 골라 주세요.");
        const read = [];
        for (const f of files) read.push(await readBankFile(f));
        rememberSpace(await app.createTeam(name.trim(), fileToDataset(read, PRESETS[preset].files), []));
      } else rememberSpace(await app.createTeam(name.trim(), exampleDataset(), kind === "example-done" ? exampleAssignments() : []));
    } catch (e) { toast({ msg: (e as Error).message }); } finally { setBusy(null); }
  }

  return (
    <div className="home">
      <header className="home-top">
        <div className="brand"><Logo /> 학생회 재무 결산</div>
        <span className="spacer" />
        <span className="muted small hide-sm">{email}</span>
        <button className="ghost" onClick={() => supabase!.auth.signOut()}><LogOut size={16} /> 로그아웃</button>
      </header>
      <main className="home-main">
        <div className="page-head">
          <h1>결산 공간</h1>
          <p className="muted">한 학기 결산 하나가 공간 하나입니다. 공간에 초대된 부원끼리 같은 거래 정리를 함께 봅니다.</p>
        </div>

        <h3 className="sec">내 공간</h3>
        <div className="space-grid">
          {list === null && [0, 1].map((i) => <div key={i} className="space-card skeleton" />)}
          {list?.map((w) => (
            <button key={w.id} className="space-card" disabled={!!busy} onClick={() => open(w.id)}>
              <span className="sc-icon"><Users size={18} /></span>
              <span className="sc-name">{w.name}</span>
              <span className="sc-meta"><span className={`role role-${w.role}`}>{w.role}</span> {ROLE_HELP[w.role ?? ""] ?? ""}</span>
              <span className="sc-foot">{new Date(w.created_at).toLocaleDateString("ko-KR")} 만듦 <span className="go">{busy === w.id ? "여는 중…" : <>열기 <ArrowRight size={14} /></>}</span></span>
            </button>
          ))}
          {list?.length === 0 && <div className="empty">아직 공간이 없습니다. 아래에서 새로 만들거나, 국장에게 이 이메일({email})로 초대를 요청하세요.</div>}
        </div>

        <div className="home-cols">
          <div className="card">
            <div className="card-title"><FolderPlus size={18} /> 새 공간 만들기</div>
            <p className="muted small">만든 사람이 국장이 되어 부원을 초대합니다.</p>
            <label className="field">공간 이름<input placeholder="예: 2027 상반기" value={name} onChange={(e) => setName(e.target.value)} /></label>
            <div className="field">시작할 데이터
              <div className="choice">
                {([["files", "내 통장 파일", "카카오뱅크 엑셀(.xlsx) 그대로"], ["example", "2026 예시 (처음부터)", "익명 예시로 연습"], ["example-done", "2026 예시 (정리 끝)", "결산안 바로 보기"]] as const).map(([k, t, s]) => (
                  <button key={k} type="button" className={kind === k ? "on" : ""} onClick={() => setKind(k)}><b>{t}</b><span>{s}</span></button>
                ))}
              </div>
            </div>
            {kind === "files" && (
              <div className="field-row">
                <label className="field">기준표
                  <select value={preset} onChange={(e) => setPreset(e.target.value as PresetId)}>
                    {(Object.keys(PRESETS) as PresetId[]).map((k) => <option key={k} value={k}>{PRESETS[k].label}</option>)}
                  </select>
                </label>
                <div className="field">통장 파일
                  <button type="button" onClick={() => fileRef.current?.click()}>{files.length ? `${files.length}개 고름` : "파일 고르기"}</button>
                </div>
                <input ref={fileRef} type="file" accept=".csv,.xlsx" multiple hidden onChange={(e) => setFiles([...(e.target.files ?? [])])} />
              </div>
            )}
            {kind === "files" && files.length > 0 && <p className="small muted">{files.map((f) => f.name).join(", ")}</p>}
            <button className="primary" disabled={!!busy || !name.trim()} onClick={create}>{busy === "new" ? "만드는 중…" : "공간 만들기"}</button>
          </div>

          <div className="card solo">
            <div className="card-title"><FlaskConical size={18} /> 개인 연습</div>
            <p className="muted small">서버에 올리지 않고 이 브라우저 안에서만 계산·저장합니다. 2026 예시로 연습하거나, 공유하기 전에 내 파일을 먼저 확인해 볼 때.</p>
            <button onClick={onSolo}>개인 연습 열기 <ArrowRight size={14} /></button>
          </div>
        </div>
      </main>
    </div>
  );
}
