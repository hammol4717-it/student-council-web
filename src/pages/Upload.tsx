import { useRef, useState } from "react";
import { exampleAssignments, exampleDataset, fileToDataset, useApp } from "../state/store";
import { decodeKr, gridToCsv } from "../engine/csv";
import { readXlsxRaw } from "../engine/xlsx";
import { assignmentsCsv } from "../engine/assign";
import { summariseAccounts } from "../engine/read";
import { download, useToast, won } from "../lib/ui";
import { EXAMPLE } from "../example";

const readText = async (f: File) => decodeKr(new Uint8Array(await f.arrayBuffer()));

export function Upload({ go }: { go: (tab: string) => void }) {
  const { ds, d, error, start, reset, asg, importAssignments } = useApp();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const asgRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function onFiles(list: FileList | null) {
    if (!list?.length) return;
    const fs = [...list].filter((f) => /\.(csv|xlsx)$/i.test(f.name));
    if (!fs.length) { toast({ msg: "카카오뱅크 거래내역 파일(.xlsx 또는 .csv)을 골라 주세요." }); return; }
    setBusy(true);
    const files: { name: string; text: string }[] = [];
    for (const f of fs) {
      try {
        files.push({ name: f.name, text: /\.xlsx$/i.test(f.name) ? gridToCsv(await readXlsxRaw(new Uint8Array(await f.arrayBuffer()))) : await readText(f) });
      } catch (e) { toast({ msg: `${f.name}: ${(e as Error).message}` }); }
    }
    setBusy(false);
    if (!files.length) return;
    start(fileToDataset(files, EXAMPLE.config));
    go("flow");
  }

  async function onAsg(list: FileList | null) {
    const f = list?.[0];
    if (!f) return;
    importAssignments(await readText(f));
    toast({ msg: `정리 기록 '${f.name}'을 가져왔습니다.` });
  }

  if (!ds || (!d && !error)) {
    return (
      <section className="start">
        <h2>통장 내역 올리기</h2>
        <p className="muted">카카오뱅크에서 내려받은 거래내역을 올리면, 거래를 정리해 학교 양식의 한글 결산안까지 만듭니다. 파일은 이 브라우저 안에서만 읽고 서버로 보내지 않습니다.</p>
        <div className="cards3">
          <button className="card big" onClick={() => { start(exampleDataset()); go("flow"); }}>
            <strong>2026 예시로 처음부터 정리해 보기</strong>
            <span>학생회비·비학생회비 통장 432건. 아무것도 정하지 않은 새 학기 상태에서 묶음 → 한 건씩 순서로 정리합니다.</span>
          </button>
          <button className="card big" onClick={() => { start(exampleDataset(), exampleAssignments()); go("download"); }}>
            <strong>정리가 끝난 2026 예시 보기</strong>
            <span>2026 실제 결산을 그대로 재현한 상태. 결산안 9부를 바로 미리 보고 한글 파일로 받습니다.</span>
          </button>
          <button className="card big" onClick={() => fileRef.current?.click()} disabled={busy}>
            <strong>내 통장 파일 올리기</strong>
            <span>카카오뱅크 앱에서 받은 엑셀(.xlsx) 그대로, 또는 CSV. 두 통장이면 두 파일을 같이 고릅니다. 시연판은 2026 기준표(행사·예산)를 씁니다.</span>
          </button>
        </div>
        <input ref={fileRef} type="file" accept=".csv,.xlsx" multiple hidden onChange={(e) => onFiles(e.target.files)} />
        <p className="muted small">이름은 모두 '학생01'처럼 바꾼 익명 예시입니다. 2026 예시는 실제 결산안과 55칸을 대조해 모두 일치합니다.</p>
      </section>
    );
  }

  return (
    <section>
      <h2>통장 내역 올리기</h2>
      {error && <p className="error">읽지 못했습니다: {error}</p>}
      {d && (
        <>
          <p>
            <strong>{ds.label}</strong> — 거래 {d.cls.length}건을 읽었습니다.{" "}
            <button className="link" onClick={() => go("flow")}>② 거래 정리로 →</button>
          </p>
          <table className="grid">
            <thead><tr><th>통장</th><th>파일</th><th>조회기간</th><th>거래</th><th>입금 합계</th><th>출금 합계</th><th>마지막 잔액</th><th>잔액 이어짐</th></tr></thead>
            <tbody>
              {summariseAccounts(d.bank.tx).map((a) => (
                <tr key={a.통장}>
                  <td>{a.통장}</td><td>{d.bank.meta[a.통장]?.file}</td><td>{d.bank.meta[a.통장]?.period}</td>
                  <td className="num">{a.거래수}</td><td className="num">{won(a.입금합계)}</td><td className="num">{won(a.출금합계)}</td>
                  <td className="num">{won(a.마지막잔액)}</td><td>{a.잔액연속 === "정상" ? "✔ 정상" : `✖ ${a.잔액연속}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {d.bank.failed.map((f) => <p key={f.파일} className="error">✖ {f.파일}: {f.이유}</p>)}
        </>
      )}
      <h3>정리 기록</h3>
      <p className="muted">정리한 내용은 이 브라우저에 자동 저장됩니다. 파일로 받아 두면 다른 컴퓨터나 R 버전(student-council-finance)에서 그대로 이어 갈 수 있습니다.</p>
      <div className="row">
        <button onClick={() => download("정리기록_assignments.csv", assignmentsCsv(asg), "text/csv")}>정리 기록 받기 (CSV)</button>
        <button onClick={() => asgRef.current?.click()}>정리 기록 가져오기</button>
        <button className="danger" onClick={() => { if (confirm("올린 파일과 정리 기록을 이 브라우저에서 지우고 처음으로 갈까요?")) reset(); }}>처음으로 (지우기)</button>
      </div>
      <input ref={asgRef} type="file" accept=".csv" hidden onChange={(e) => onAsg(e.target.files)} />
    </section>
  );
}
